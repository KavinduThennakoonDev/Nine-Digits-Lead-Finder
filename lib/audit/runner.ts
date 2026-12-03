import pLimit from "p-limit";
import type { ObjectId, WithId } from "mongodb";
import { collections } from "@/lib/db/collections";
import { claimJob } from "@/lib/jobs/queue";
import { env, userAgent } from "@/lib/env";
import { CRAWLER_TOKEN } from "@/lib/crawler/robots";
import { crawlStep, startCrawl, type CrawlState } from "@/lib/crawler/crawl";
import { checkLinksStep, startLinkCheck, type LinkCheckState } from "@/lib/crawler/link-check";
import { normalizePageUrl } from "@/lib/crawler/urls";
import { AUDIT_LIMITS } from "@/lib/security/safe-fetch";
import { remainingBudget } from "@/lib/quotas";
import { recordUsage } from "@/lib/usage";
import { scoreLead } from "@/lib/scoring/score";
import { buildSummaryInput, configuredProviders, generateAuditSummary, AI_BUDGET_MS } from "@/lib/ai";
import type { AppSettings, AuditDoc, AuditJobDoc, AuditStepId } from "@/types/audit";
import type { AuditContext, PageRecord } from "./context";
import { auditBusinessFrom, type AuditBusiness } from "./business";
import { extractPageFacts } from "./page-facts";
import { probeTechnical, type TechnicalProbe } from "./probes/technical";
import { probeTls, type TlsProbe } from "./probes/tls";
import { probeDomain, type DomainProbe } from "./probes/domain";
import { probeGoogleProfile, type GoogleProfileProbe } from "./probes/google-profile";
import { probeCompetitors, type CompetitorProbe } from "./probes/competitors";
import { findNearbyInDb, searchMoreWithGoogle } from "./competitor-sources";
import { PsiError, runPsi, type PsiStrategy } from "./psi";
import { compressScreenshot, saveAsset } from "./assets";
import { runModules, scoreAudit, summarizeCrawl } from "./run-local";
import { getSettings } from "./settings";
import { CriticalStepError, runSteps, type StepHandler } from "./steps";

/** Step-to-step state stored on the job (plain BSON). */
export type AuditCursor = {
  business?: AuditBusiness | null;
  startUrl?: string | null;
  crawl?: CrawlState;
  pages?: PageRecord[];
  links?: LinkCheckState;
  tls?: TlsProbe | null;
  technical?: TechnicalProbe | null;
  domain?: DomainProbe | null;
  psi?: NonNullable<AuditContext["psi"]>;
  google?: GoogleProfileProbe | null;
  competitors?: CompetitorProbe | null;
};

type Ctx = {
  audit: WithId<AuditDoc>;
  cursor: AuditCursor;
  settings: AppSettings;
  deadline: number;
  /** fields to $set on the audit at the next save */
  patch: Partial<AuditDoc>;
};

export const CALL_BUDGET_MS = 55_000;
const LOCK_MS = 75_000; // longer than one call, so no other worker takes a job mid-call
const JOB_CONCURRENCY = 3;

export function auditUserAgent(): string {
  return userAgent().replace(/^NineDigitsLeadFinder/, CRAWLER_TOKEN).replace(/\)$/, "; website audit)").replace(/\/1\.0$/, "/1.0 (website audit)");
}

const left = (ctx: Ctx) => ctx.deadline - Date.now();
const hasSite = (ctx: Ctx) => Boolean(ctx.cursor.startUrl && ctx.cursor.crawl && !ctx.cursor.crawl.error && ctx.cursor.crawl.origin && ctx.cursor.pages?.length);

const handlers: Record<AuditStepId, StepHandler<Ctx>> = {
  async resolve(ctx) {
    const c = await collections();
    const a = ctx.audit;
    let business: AuditBusiness | null = null;
    if (a.businessId) {
      const doc = await c.businesses.findOne({ _id: a.businessId });
      if (!doc) throw new Error("The business was deleted");
      business = auditBusinessFrom(doc);
    } else if (a.input.name) {
      business = {
        id: null,
        name: a.input.name,
        categoryKey: a.subject.categoryKey,
        category: a.subject.category,
        address: null,
        city: a.input.city,
        countryCode: env().DEFAULT_COUNTRY_CODE ?? null,
        lat: null,
        lon: null,
        phones: [],
        emails: [],
        website: a.input.url,
        socials: {},
        rating: null,
        reviewCount: null,
        googlePlaceId: null,
      };
    }
    ctx.cursor.business = business;
    ctx.cursor.startUrl = a.input.url;
    ctx.patch.status = "running";
    return { status: "done" };
  },

  async crawl(ctx) {
    if (!ctx.cursor.startUrl) return { status: "skipped", note: "No website" };
    const state = ctx.cursor.crawl ?? startCrawl(ctx.cursor.startUrl);
    const pages = ctx.cursor.pages ?? [];
    const step = await crawlStep(state, {
      maxPages: ctx.audit.options.maxPages,
      budgetMs: Math.max(5_000, Math.min(25_000, left(ctx) - 8_000)),
      userAgent: auditUserAgent(),
      extract: (page) => extractPageFacts(page, ctx.cursor.business?.countryCode ?? env().DEFAULT_COUNTRY_CODE ?? null),
      limits: AUDIT_LIMITS,
    });
    // Only the homepage keeps its response headers (that's all the checks use).
    for (const p of step.pages) pages.push(pages.length === 0 ? p : { ...p, headers: {} });
    ctx.cursor.crawl = step.state;
    ctx.cursor.pages = pages;
    if (!step.state.done) return { status: "more" };
    const home = pages[0];
    if (home) ctx.patch.finalUrl = home.finalUrl;
    void recordUsage("audit_crawl", pages.length);
    return { status: "done", note: step.state.error };
  },

  async links(ctx) {
    if (!hasSite(ctx)) return { status: "skipped" };
    const crawl = ctx.cursor.crawl!;
    let state = ctx.cursor.links;
    if (!state) {
      const crawled = new Map<string, number>();
      for (const p of ctx.cursor.pages!) {
        crawled.set(normalizePageUrl(p.url) ?? p.url, p.status);
        crawled.set(normalizePageUrl(p.finalUrl) ?? p.finalUrl, p.status);
      }
      state = startLinkCheck(
        ctx.cursor.pages!.filter((p) => p.facts).map((p) => ({ url: p.finalUrl, links: p.facts!.links })),
        crawled,
        crawl.hosts,
        ctx.settings.audit.maxLinkChecks,
      );
    }
    state = await checkLinksStep(state, { userAgent: auditUserAgent(), budgetMs: Math.max(5_000, Math.min(25_000, left(ctx) - 8_000)) });
    ctx.cursor.links = state;
    return { status: state.done ? "done" : "more" };
  },

  async security(ctx) {
    if (!hasSite(ctx)) return { status: "skipped" };
    const crawl = ctx.cursor.crawl!;
    const home = ctx.cursor.pages![0];
    const [technical, tls] = await Promise.all([
      probeTechnical(crawl, home ? { finalUrl: home.finalUrl, headers: home.headers, redirects: home.redirects } : null, { userAgent: auditUserAgent() }),
      probeTls(new URL(crawl.origin!).hostname),
    ]);
    ctx.cursor.technical = technical;
    ctx.cursor.tls = tls;
    return { status: "done" };
  },

  async domain(ctx) {
    const url = ctx.cursor.crawl?.origin ?? ctx.cursor.startUrl;
    if (!url) return { status: "skipped" };
    ctx.cursor.domain = await probeDomain(new URL(url).hostname);
    return { status: "done" };
  },

  psiMobile: (ctx, attempt) => psiStep(ctx, "mobile", attempt),
  psiDesktop: (ctx, attempt) => psiStep(ctx, "desktop", attempt),

  async google(ctx) {
    const b = ctx.cursor.business;
    if (!b?.name && !b?.googlePlaceId) return { status: "skipped", note: "No business name to look up" };
    const budget = await remainingBudget("google");
    const g = await probeGoogleProfile(b, { apiKey: env().GOOGLE_PLACES_API_KEY, budget: budget ?? 2 });
    if (g.requests.search) void recordUsage("google", g.requests.search);
    if (g.requests.details) void recordUsage("places_details", g.requests.details);
    ctx.cursor.google = g;
    const d = g.details;
    if (d) ctx.cursor.business = { ...b, lat: b.lat ?? d.lat, lon: b.lon ?? d.lon, rating: d.rating ?? b.rating, reviewCount: d.reviewCount ?? b.reviewCount, address: b.address ?? d.address, googlePlaceId: d.placeId };
    return { status: g.status === "skipped" ? "skipped" : "done", note: g.error };
  },

  async competitors(ctx) {
    const b = ctx.cursor.business;
    if (!b) return { status: "skipped", note: "Competitors need a business, not just a URL" };
    const key = env().PAGESPEED_API_KEY;
    ctx.cursor.competitors = await probeCompetitors(b, {
      findNearby: () => findNearbyInDb(b),
      searchMore: () => searchMoreWithGoogle(b),
      psiKey: key,
      psiTimeoutMs: Math.max(10_000, Math.min(45_000, left(ctx) - 5_000)),
    });
    const ran = ctx.cursor.competitors.competitors.filter((x) => x.psiMobile !== null || (x.psiError && x.website && key)).length;
    if (ran) void recordUsage("pagespeed", ran);
    return { status: "done" };
  },

  async analyse(ctx) {
    const now = new Date();
    const cur = ctx.cursor;
    const actx: AuditContext = {
      now,
      startUrl: cur.startUrl ?? null,
      crawl: cur.crawl ? { state: summarizeCrawl(cur.crawl), pages: cur.pages ?? [] } : null,
      links: cur.links ?? null,
      tls: cur.tls ?? null,
      technical: cur.technical ?? null,
      psi: cur.psi ?? null,
      business: cur.business ?? null,
      google: cur.google ?? null,
      domain: cur.domain ?? null,
      competitors: cur.competitors ?? null,
      pastedReviews: ctx.audit.pastedReviews,
    };
    const results = runModules(actx);
    const scored = scoreAudit(actx, results, ctx.settings.weights);
    Object.assign(ctx.patch, {
      modules: scored.modules,
      scores: { overall: scored.overall, categories: scored.categories },
      grade: scored.grade,
      flags: scored.flags,
    } satisfies Partial<AuditDoc>);

    if (ctx.audit.businessId) {
      const c = await collections();
      const doc = await c.businesses.findOne({ _id: ctx.audit.businessId });
      if (doc) {
        const next = { ...doc, auditGrade: scored.grade, auditScore: scored.overall, auditFlags: scored.flags };
        const { score, label } = scoreLead(next, now);
        await c.businesses.updateOne(
          { _id: doc._id },
          { $set: { latestAuditId: ctx.audit._id, auditGrade: scored.grade, auditScore: scored.overall, auditFlags: scored.flags, auditedAt: now, leadScore: score, leadLabel: label, updatedAt: now } },
        );
      }
    }
    return { status: "done" };
  },

  async summary(ctx) {
    const a = { ...ctx.audit, ...ctx.patch };
    const { summary, meta } = await generateAuditSummary(
      buildSummaryInput({
        business: { name: a.subject.name, category: a.subject.category, city: a.subject.city },
        website: a.finalUrl ?? a.input.url,
        modules: a.modules,
        scores: a.scores,
        grade: a.grade,
        pastedReviews: a.pastedReviews,
        language: a.options.language,
      }),
      {
        providers: configuredProviders(env()),
        budgetMs: Math.max(10_000, Math.min(AI_BUDGET_MS, left(ctx) - 3_000)),
        onUsage: (p, calls, tokens) => void recordUsage(p, calls, tokens),
      },
    );
    Object.assign(ctx.patch, { ai: summary, aiProvider: meta.provider, aiMeta: meta } satisfies Partial<AuditDoc>);
    return { status: "done", note: meta.provider === "rules" && meta.attempts.length ? meta.attempts.map((x) => x.error).join(" · ").slice(0, 300) : null };
  },
};

async function psiStep(ctx: Ctx, strategy: PsiStrategy, attempt: number) {
  const key = env().PAGESPEED_API_KEY;
  if (!key) return { status: "skipped" as const, note: "PageSpeed isn't configured (PAGESPEED_API_KEY)" };
  if (!hasSite(ctx)) return { status: "skipped" as const };
  const psi = (ctx.cursor.psi ??= { mobile: null, desktop: null, errors: {}, screenshots: [] });
  const url = ctx.cursor.pages![0].finalUrl;
  try {
    const r = await runPsi(url, strategy, { apiKey: key, timeoutMs: Math.max(15_000, Math.min(50_000, left(ctx) - 3_000)) });
    void recordUsage("pagespeed", 1);
    psi[strategy] = r.summary;
    delete psi.errors[strategy];
    if (r.screenshot) {
      const img = await compressScreenshot(r.screenshot);
      if (img) {
        await saveAsset(ctx.audit._id, `screenshot-${strategy}`, img);
        if (!psi.screenshots.includes(`screenshot-${strategy}`)) psi.screenshots.push(`screenshot-${strategy}`);
        ctx.patch.hasScreenshots = true;
      }
    }
    return { status: "done" as const };
  } catch (err) {
    // A slow or flaky test gets one more try in a fresh call; otherwise the report says why it's missing.
    if (err instanceof PsiError && err.retryable && attempt < 2) throw err;
    psi.errors[strategy] = (err as Error).message;
    return { status: "done" as const, note: (err as Error).message };
  }
}

/** Runs one claimed job for up to one call's budget. */
async function runJob(job: WithId<AuditJobDoc>, settings: AppSettings, deadline: number): Promise<void> {
  const c = await collections();
  const audit = await c.audits.findOne({ _id: job.auditId });
  if (!audit) {
    await c.auditJobs.updateOne({ _id: job._id }, { $set: { status: "failed", lastError: "Audit not found", lockedUntil: null, updatedAt: new Date() } });
    return;
  }
  const ctx: Ctx = { audit, cursor: (job.cursor ?? {}) as AuditCursor, settings, deadline, patch: {} };
  const save = async () => {
    const now = new Date();
    const patch = { ...ctx.patch, updatedAt: now };
    Object.assign(ctx.audit, ctx.patch);
    ctx.patch = {};
    await Promise.all([
      c.audits.updateOne({ _id: audit._id }, { $set: patch }),
      c.auditJobs.updateOne({ _id: job._id }, { $set: { steps: job.steps, cursor: ctx.cursor, lockedUntil: new Date(now.getTime() + LOCK_MS), updatedAt: now } }),
    ]);
  };

  try {
    const r = await runSteps(job.steps, handlers, ctx, { deadline, persist: save });
    if (r === "finished") {
      const now = new Date();
      ctx.patch = { ...ctx.patch, status: "done", completedAt: now };
      await save();
      // the job keeps steps for history; the bulky cursor is dropped
      await c.auditJobs.updateOne({ _id: job._id }, { $set: { status: "done", cursor: {}, lockedUntil: null, updatedAt: now } });
      void recordUsage("audit", 1);
    } else {
      await save();
      await c.auditJobs.updateOne({ _id: job._id }, { $set: { status: "pending", lockedUntil: null } });
    }
  } catch (err) {
    const message = err instanceof CriticalStepError ? `${err.step}: ${err.message}` : (err as Error).message;
    const now = new Date();
    await c.audits.updateOne({ _id: audit._id }, { $set: { ...ctx.patch, status: "failed", error: message.slice(0, 300), updatedAt: now } });
    await c.auditJobs.updateOne({ _id: job._id }, { $set: { status: "failed", steps: job.steps, cursor: {}, lastError: message.slice(0, 300), lockedUntil: null, updatedAt: now } });
  }
}

/**
 * Claims up to `maxJobs` audit jobs (preferring `preferIds`) and works on each
 * until the call's time budget is spent. Returns how many jobs were worked on
 * and whether any are still waiting.
 */
export async function processAuditBatch(opts: { preferIds?: ObjectId[]; maxJobs?: number; budgetMs?: number } = {}): Promise<{ processed: number; remaining: number }> {
  const deadline = Date.now() + (opts.budgetMs ?? CALL_BUDGET_MS);
  const c = await collections();
  const settings = await getSettings();
  const limit = pLimit(JOB_CONCURRENCY);
  let processed = 0;
  await Promise.all(
    Array.from({ length: opts.maxJobs ?? JOB_CONCURRENCY }, () =>
      limit(async () => {
        if (deadline - Date.now() < 20_000) return;
        const job = await claimJob(c.auditJobs, { lockMs: LOCK_MS, prefer: opts.preferIds?.length ? { auditId: { $in: opts.preferIds } } : undefined });
        if (!job) return;
        processed++;
        await runJob(job, settings, deadline);
      }),
    ),
  );
  const remaining = await c.auditJobs.countDocuments({ status: { $in: ["pending", "running"] } });
  return { processed, remaining };
}
