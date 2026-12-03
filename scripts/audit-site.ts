/**
 * Runs the website checks built so far against one URL and prints the results.
 * No database or login needed. Respects robots.txt and 1 request/second per host.
 *
 *   npm run audit:site -- shop.lk
 *   npm run audit:site -- https://shop.lk --pages 10 --json
 *   npm run audit:site -- shop.lk --shots ./shots     (save the PageSpeed screenshots)
 *
 * PageSpeed checks run when PAGESPEED_API_KEY is set in .env.local (add --no-psi to skip).
 *
 * Business checks (Google listing, competitors) need a name:
 *   npm run audit:site -- shop.lk --name "Lotus Bakehouse" --city Kandy --category bakery --competitors
 *   npm run audit:site -- shop.lk --place-id ChIJ...          (skip the listing search)
 * Google lookups count against GOOGLE_MONTHLY_REQUESTS (1–2 requests, +1 search for competitors).
 *
 * AI summary (Gemini, then Groq, then rules):  --ai   [--lang si]   [--ai-provider groq|rules]
 */
import { normalizeAuditUrl } from "@/lib/audit/url";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gatherPsi, gatherSiteContext, runModules } from "@/lib/audit/run-local";
import { compressScreenshot } from "@/lib/audit/assets";
import { crawlerUserAgent } from "@/lib/enrich/queue";
import { probeGoogleProfile } from "@/lib/audit/probes/google-profile";
import { probeDomain } from "@/lib/audit/probes/domain";
import { probeCompetitors } from "@/lib/audit/probes/competitors";
import { findNearbyInDb, searchMoreWithGoogle } from "@/lib/audit/competitor-sources";
import { getCategory } from "@/lib/categories";
import { recordUsage } from "@/lib/usage";
import { getMongoClient, isDbConfigured } from "@/lib/mongodb";
import type { AuditBusiness } from "@/lib/audit/business";
import { scoreAudit } from "@/lib/audit/run-local";
import { FLAG_TEXT } from "@/lib/audit/score";
import { buildSummaryInput, configuredProviders, generateAuditSummary } from "@/lib/ai";
import { CATEGORY_TITLES, type ScoreCategory } from "@/types/audit";

const args = process.argv.slice(2);
const pending: Array<Promise<unknown>> = [];
const track = (p: Promise<unknown>) => void pending.push(p);
const target = args.find((a) => !a.startsWith("--"));
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  if (!target) throw new Error("Usage: npm run audit:site -- <url> [--pages 25] [--links 300] [--json]");
  const { url } = normalizeAuditUrl(target);
  const started = Date.now();
  const ctx = await gatherSiteContext(url, {
    countryCode: (flag("country") ?? process.env.DEFAULT_COUNTRY_CODE ?? "LK").toUpperCase(),
    userAgent: crawlerUserAgent().replace("business contact lookup", "website audit"),
    maxPages: Number(flag("pages") ?? 25),
    maxLinkChecks: Number(flag("links") ?? 300),
    onProgress: (m) => process.stderr.write(`  · ${m}\n`),
  });
  const key = process.env.PAGESPEED_API_KEY?.trim();
  if (key && !args.includes("--no-psi")) {
    process.stderr.write("  · running Google PageSpeed (mobile + desktop, ~30 s)…\n");
    const { psi, screenshots } = await gatherPsi(url, { apiKey: key });
    ctx.psi = psi;
    const dir = flag("shots");
    if (dir) {
      mkdirSync(dir, { recursive: true });
      for (const [kind, dataUrl] of Object.entries(screenshots)) {
        const img = await compressScreenshot(dataUrl!);
        if (!img) continue;
        const file = join(dir, `${kind}.${img.mime.split("/")[1]}`);
        writeFileSync(file, Buffer.from(img.data, "base64"));
        process.stderr.write(`  · saved ${file} (${Math.round(img.bytes / 1024)} KB)\n`);
      }
    }
  }
  ctx.domain = await probeDomain(new URL(ctx.crawl?.state.origin ?? url).hostname);
  process.stderr.write("  · domain & email records checked\n");

  const name = flag("name");
  if (name || flag("place-id")) {
    const cat = getCategory(flag("category") ?? "") ?? null;
    const b: AuditBusiness = {
      id: null,
      name: name ?? "",
      categoryKey: cat?.key ?? "other",
      category: cat?.label ?? "Business",
      address: null,
      city: flag("city") ?? null,
      countryCode: (flag("country") ?? process.env.DEFAULT_COUNTRY_CODE ?? "LK").toUpperCase(),
      lat: null,
      lon: null,
      phones: [],
      emails: [],
      website: url,
      socials: {},
      rating: null,
      reviewCount: null,
      googlePlaceId: flag("place-id") ?? null,
    };
    ctx.google = await probeGoogleProfile(b, {
      apiKey: process.env.GOOGLE_PLACES_API_KEY?.trim(),
    });
    track(recordUsage("google", ctx.google.requests.search));
    track(recordUsage("places_details", ctx.google.requests.details));
    process.stderr.write(`  · Google listing: ${ctx.google.status}${ctx.google.error ? ` (${ctx.google.error})` : ""}\n`);
    const d = ctx.google.details;
    if (d)
      Object.assign(b, {
        name: b.name || d.name,
        address: d.address,
        lat: d.lat,
        lon: d.lon,
        rating: d.rating,
        reviewCount: d.reviewCount,
        googlePlaceId: d.placeId,
      });
    ctx.business = b;
    if (args.includes("--competitors")) {
      if (!cat) process.stderr.write("  ! --competitors needs --category (e.g. bakery, restaurant)\n");
      else {
        ctx.competitors = await probeCompetitors(b, {
          findNearby: () => (isDbConfigured() ? findNearbyInDb(b) : Promise.resolve([])),
          searchMore: () => searchMoreWithGoogle(b),
          psiKey: key,
        });
        process.stderr.write(`  · competitors: ${ctx.competitors.competitors.length} (${ctx.competitors.source})\n`);
      }
    }
  }
  const results = runModules(ctx);
  const scored = scoreAudit(ctx, results);
  let ai: Awaited<ReturnType<typeof generateAuditSummary>> | null = null;
  if (args.includes("--ai")) {
    const only = flag("ai-provider");
    const providers = configuredProviders({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim(),
      GEMINI_MODEL: process.env.GEMINI_MODEL,
      GROQ_API_KEY: process.env.GROQ_API_KEY?.trim(),
      GROQ_MODEL: process.env.GROQ_MODEL,
    }).filter((p) => !only || p.id === only);
    ai = await generateAuditSummary(
      buildSummaryInput({
        business: {
          name: ctx.business?.name || new URL(url).hostname.replace(/^www\./, ""),
          category: ctx.business?.category ?? "Business",
          city: ctx.business?.city ?? null,
        },
        website: ctx.startUrl,
        modules: scored.modules,
        scores: scored,
        grade: scored.grade,
        pastedReviews: null,
        language: flag("lang") === "si" ? "si" : "en",
      }),
      {
        providers,
        onUsage: (p, calls, tokens) => track(recordUsage(p, calls, tokens)),
      },
    );
    process.stderr.write(`  · AI summary by ${ai.meta.provider}${ai.meta.model ? ` (${ai.meta.model}, ${ai.meta.inputTokens}+${ai.meta.outputTokens} tokens)` : ""}\n`);
    for (const t of ai.meta.attempts) process.stderr.write(`    skipped ${t.provider}: ${t.error}\n`);
  }
  if (args.includes("--json")) {
    const { modules: _modules, ...score } = scored;
    void _modules;
    console.log(JSON.stringify({ score, results, ai }, null, 2));
    return;
  }
  console.log(`\n${url}  (${((Date.now() - started) / 1000).toFixed(1)} s, ${ctx.crawl?.pages.length ?? 0} pages)`);
  if (ctx.crawl?.state.error) console.log(`  ! ${ctx.crawl.state.error}`);
  for (const r of results) {
    console.log(`\n■ ${r.title}: ${r.score ?? "–"} (${r.status})${r.skippedReason ? ` — ${r.skippedReason}` : ""}`);
    for (const f of r.findings) {
      console.log(`  [${f.severity}] ${f.title}`);
      if (f.evidence) console.log(`      ${f.evidence.split("\n").slice(0, 3).join("\n      ")}`);
    }
  }
  console.log(`\n━━ Overall: ${scored.overall ?? "–"}/100  grade ${scored.grade ?? "–"}  (${Math.round(scored.coverage * 100)}% of weight checked)`);
  for (const [k, v] of Object.entries(scored.categories) as Array<[ScoreCategory, number | null]>) console.log(`   ${CATEGORY_TITLES[k].padEnd(26)} ${v ?? "not checked"}`);
  if (scored.flags.length) console.log(`   Lead flags: ${scored.flags.map((f) => FLAG_TEXT[f]).join(" · ")}`);
  if (ai) {
    const s = ai.summary;
    console.log(`\n━━ Summary (${ai.meta.provider})\n${s.headline}\n\n${s.summary}\n`);
    s.topPriorities.forEach((p, i) => console.log(`${i + 1}. ${p.title}\n   Why: ${p.why}\n   Fix: ${p.fix}`));
    if (s.reviewInsights) console.log(`\nReviews: ${s.reviewInsights}`);
    console.log(`\nWhatsApp: ${s.whatsappIntro} <report link>`);
  }
}

main()
  .then(async () => {
    // flush usage records, then close the database connection so the script exits
    await Promise.allSettled(pending);
    if (pending.length && isDbConfigured()) await (await getMongoClient()).close();
  })
  .catch((err) => {
    console.error("✗", err instanceof Error ? err.message : err);
    process.exit(1);
  });
