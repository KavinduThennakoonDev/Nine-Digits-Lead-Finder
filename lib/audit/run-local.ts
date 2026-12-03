import { AUDIT_LIMITS, type safeFetch } from "@/lib/security/safe-fetch";
import { crawlStep, startCrawl, type CrawlState } from "@/lib/crawler/crawl";
import { checkLinksStep, startLinkCheck } from "@/lib/crawler/link-check";
import { normalizePageUrl } from "@/lib/crawler/urls";
import type { AuditModuleId, ModuleResult, ScoreCategory } from "@/types/audit";
import { auditFlags, computeScores } from "./score";
import { htmlPages } from "./modules/helpers";
import type { AuditContext, AuditModule, PageRecord } from "./context";
import { extractPageFacts } from "./page-facts";
import { probeTechnical } from "./probes/technical";
import { probeTls } from "./probes/tls";
import { onPageSeo } from "./modules/on-page-seo";
import { technicalSeo } from "./modules/technical-seo";
import { brokenLinks } from "./modules/broken-links";
import { security } from "./modules/security";
import { performance } from "./modules/performance";
import { mobile } from "./modules/mobile";
import { accessibility } from "./modules/accessibility";
import { googleProfile } from "./modules/google-profile";
import { reviewSites } from "./modules/review-sites";
import { presence } from "./modules/presence";
import { domainTrust } from "./modules/domain-trust";
import { competitors } from "./modules/competitors";
import { PSI_STRATEGIES, runPsi, type PsiStrategy } from "./psi";
import type { AuditAssetKind } from "@/types/audit";

/** The crawl state without its (large) frontier lists. */
export function summarizeCrawl(state: CrawlState): Omit<CrawlState, "queue" | "seen"> {
  const out: Partial<CrawlState> = { ...state };
  delete out.queue;
  delete out.seen;
  return out as Omit<CrawlState, "queue" | "seen">;
}

/** All modules, in report order. */
export const SITE_MODULES: AuditModule[] = [performance, mobile, onPageSeo, technicalSeo, brokenLinks, security, accessibility, googleProfile, reviewSites, presence, domainTrust, competitors];

/**
 * Gathers crawl, link, TLS and technical data for one URL in a single process
 * and runs the site modules. Used by `npm run audit:site` and tests; the job
 * queue (phase 6) runs the same pieces one step per serverless call.
 */
export async function gatherSiteContext(
  startUrl: string,
  opts: { userAgent: string; countryCode?: string | null; maxPages?: number; maxLinkChecks?: number; fetchPage?: typeof safeFetch; tls?: boolean; perHostIntervalMs?: number; onProgress?: (msg: string) => void },
): Promise<AuditContext> {
  const log = opts.onProgress ?? (() => {});
  let state = startCrawl(startUrl);
  const pages: PageRecord[] = [];
  while (!state.done) {
    const step = await crawlStep(state, {
      maxPages: opts.maxPages ?? 25,
      budgetMs: 20_000,
      userAgent: opts.userAgent,
      extract: (page) => extractPageFacts(page, opts.countryCode ?? null),
      fetchPage: opts.fetchPage,
      limits: AUDIT_LIMITS,
      perHostIntervalMs: opts.perHostIntervalMs,
    });
    // Keep response headers only for the homepage (that's all the checks use).
    pages.push(...step.pages.map((p) => (pages.length === 0 && p === step.pages[0] ? p : { ...p, headers: {} })));
    state = step.state;
    log(`crawled ${pages.length} page(s)`);
  }
  const crawlSummary = summarizeCrawl(state);
  const ctx: AuditContext = { now: new Date(), startUrl, crawl: { state: crawlSummary, pages }, links: null, tls: null, technical: null, psi: null, business: null, google: null, domain: null, competitors: null, pastedReviews: null };
  if (state.error || !state.origin) return ctx;

  const crawled = new Map<string, number>();
  for (const p of pages) {
    crawled.set(normalizePageUrl(p.url) ?? p.url, p.status);
    crawled.set(normalizePageUrl(p.finalUrl) ?? p.finalUrl, p.status);
  }
  let links = startLinkCheck(
    pages.filter((p) => p.facts).map((p) => ({ url: p.finalUrl, links: p.facts!.links })),
    crawled,
    state.hosts,
    opts.maxLinkChecks,
  );
  while (!links.done) {
    links = await checkLinksStep(links, { userAgent: opts.userAgent, budgetMs: 20_000, fetchPage: opts.fetchPage, perHostIntervalMs: opts.perHostIntervalMs });
    log(`checked ${links.results.length} link(s)`);
  }
  ctx.links = links;

  const home = pages[0];
  ctx.technical = await probeTechnical(state, home ? { finalUrl: home.finalUrl, headers: home.headers, redirects: home.redirects } : null, {
    userAgent: opts.userAgent,
    fetchPage: opts.fetchPage,
  });
  log("technical checks done");
  if (opts.tls !== false) {
    ctx.tls = await probeTls(new URL(state.origin).hostname);
    log("certificate checked");
  }
  return ctx;
}

export function runModules(ctx: AuditContext, modules: AuditModule[] = SITE_MODULES): ModuleResult[] {
  return modules.map((m) => m.analyze(ctx));
}

/** Runs PageSpeed Insights for both strategies in parallel. Errors become `errors`, never throws. */
export async function gatherPsi(
  url: string,
  opts: { apiKey: string; fetch?: typeof fetch },
): Promise<{ psi: NonNullable<AuditContext["psi"]>; screenshots: Partial<Record<AuditAssetKind, string>> }> {
  const psi: NonNullable<AuditContext["psi"]> = { mobile: null, desktop: null, errors: {}, screenshots: [] };
  const screenshots: Partial<Record<AuditAssetKind, string>> = {};
  await Promise.all(
    PSI_STRATEGIES.map(async (strategy: PsiStrategy) => {
      try {
        const r = await runPsi(url, strategy, { apiKey: opts.apiKey, fetch: opts.fetch });
        psi[strategy] = r.summary;
        if (r.screenshot) {
          screenshots[`screenshot-${strategy}`] = r.screenshot;
          psi.screenshots.push(`screenshot-${strategy}`);
        }
      } catch (err) {
        psi.errors[strategy] = (err as Error).message;
      }
    }),
  );
  return { psi, screenshots };
}

/** No website, or it doesn't load: website categories then score 0 (see computeScores). */
export function websiteMissing(ctx: AuditContext): boolean {
  return !ctx.startUrl || !htmlPages(ctx).length;
}

/** Scores, grade and lead-scoring flags for a finished set of module results. */
export function scoreAudit(ctx: AuditContext, results: ModuleResult[], weights?: Partial<Record<ScoreCategory, number>>) {
  const byId = Object.fromEntries(results.map((r) => [r.id, r])) as Partial<Record<AuditModuleId, ModuleResult>>;
  const missing = websiteMissing(ctx);
  return { modules: byId, ...computeScores(byId, { weights, websiteMissing: missing }), flags: auditFlags(byId, missing) };
}
