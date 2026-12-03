import { DEFAULT_WEIGHTS, SCORE_CATEGORIES, type AuditFlag, type AuditModuleId, type AuditScores, type Grade, type ModuleResult, type ScoreCategory } from "@/types/audit";

/**
 * Which modules feed each score category, with their share. The first module is
 * the category's main one: without it the category isn't scored (so e.g. a
 * missing Google check doesn't let "linked review sites" stand in for reviews).
 * The competitor snapshot is context for the report and isn't scored.
 */
export const CATEGORY_MODULES: Record<ScoreCategory, Array<[AuditModuleId, number]>> = {
  performance: [["performance", 1]],
  seo: [
    ["onPageSeo", 0.5],
    ["technicalSeo", 0.35],
    ["brokenLinks", 0.15],
  ],
  mobile: [["mobile", 1]],
  security: [
    ["security", 0.7],
    ["domainTrust", 0.3],
  ],
  accessibility: [["accessibility", 1]],
  reviews: [
    ["googleProfile", 0.8],
    ["reviewSites", 0.2],
  ],
  presence: [["presence", 1]],
};

/** Categories that only exist with a working website: they count as 0 when there isn't one. */
export const WEBSITE_CATEGORIES: ScoreCategory[] = ["performance", "seo", "mobile", "security", "accessibility"];

export function gradeFor(score: number | null): Grade | null {
  if (score === null) return null;
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 65) return "C";
  if (score >= 50) return "D";
  return "F";
}

type Results = Partial<Record<AuditModuleId, ModuleResult>>;

/**
 * Category scores and the weighted overall score. Categories that couldn't be
 * checked (no API key, Google not requested…) are left out and the remaining
 * weights are rescaled. `websiteMissing` (no website, or it doesn't load) makes
 * the website categories 0 instead of "not checked", because that is the
 * biggest problem a business can have online.
 */
export function computeScores(results: Results, opts: { weights?: Partial<Record<ScoreCategory, number>>; websiteMissing?: boolean } = {}): AuditScores & { grade: Grade | null; coverage: number } {
  const weights = { ...DEFAULT_WEIGHTS, ...opts.weights };
  const categories = {} as Record<ScoreCategory, number | null>;
  for (const cat of SCORE_CATEGORIES) {
    if (opts.websiteMissing && WEBSITE_CATEGORIES.includes(cat)) {
      categories[cat] = 0;
      continue;
    }
    const parts = CATEGORY_MODULES[cat];
    const main = results[parts[0][0]];
    if (!main || main.score === null) {
      categories[cat] = null;
      continue;
    }
    let sum = 0;
    let w = 0;
    for (const [id, share] of parts) {
      const s = results[id]?.score;
      if (s === null || s === undefined) continue;
      sum += s * share;
      w += share;
    }
    categories[cat] = Math.round(sum / w);
  }

  let total = 0;
  let covered = 0;
  let all = 0;
  for (const cat of SCORE_CATEGORIES) {
    const w = Math.max(0, weights[cat] ?? 0);
    all += w;
    const s = categories[cat];
    if (s === null || w === 0) continue;
    total += s * w;
    covered += w;
  }
  const overall = covered ? Math.round(total / covered) : null;
  return { overall, categories, grade: gradeFor(overall), coverage: all ? Math.round((covered / all) * 100) / 100 : 0 };
}

const has = (r: ModuleResult | undefined, id: string) => Boolean(r?.findings.some((f) => f.id === id));

/**
 * Short, stable facts about the audit that the lead scoring uses (stored on
 * the business, so labels can be recomputed without loading the audit).
 */
export function auditFlags(results: Results, websiteMissing = false): AuditFlag[] {
  const out: AuditFlag[] = [];
  const add = (f: AuditFlag, yes: boolean) => yes && out.push(f);
  if (websiteMissing) {
    add("site_down", Boolean(results.presence?.findings.some((f) => f.id === "website-down")));
  } else {
    const sec = results.security;
    add("no_ssl", ["ssl-missing", "ssl-expired", "ssl-untrusted", "ssl-hostname-mismatch", "ssl-unreachable"].some((id) => has(sec, id)));
    add("mobile_fail", results.mobile?.status === "fail" || has(results.mobile, "no-mobile-viewport"));
    add("slow", results.performance?.status === "fail");
    const pctMissing = (results.onPageSeo?.raw as { missingMetaDescriptionPct?: number } | undefined)?.missingMetaDescriptionPct ?? 0;
    add("meta_missing_most", pctMissing >= 50);
    add("seo_fail", results.onPageSeo?.status === "fail" || results.technicalSeo?.status === "fail");
    add("broken_links", results.brokenLinks?.status === "fail");
    add("no_analytics", has(results.presence, "no-analytics"));
  }
  add("no_gbp", has(results.googleProfile, "gbp-missing"));
  add("low_rating", has(results.googleProfile, "gbp-low-rating"));
  add("few_reviews", has(results.googleProfile, "gbp-few-reviews"));
  add("email_auth_missing", has(results.domainTrust, "spf-missing") || has(results.domainTrust, "dmarc-missing"));
  return out;
}

/** Plain-language versions of the flags, for lead reasons and pitch notes. */
export const FLAG_TEXT: Record<AuditFlag, string> = {
  site_down: "Website doesn't load",
  no_ssl: "No working SSL certificate",
  mobile_fail: "Fails on mobile",
  slow: "Very slow website",
  meta_missing_most: "Meta descriptions missing on most pages",
  seo_fail: "Weak SEO basics",
  broken_links: "Many broken links",
  no_analytics: "No visitor tracking",
  no_gbp: "No Google Business Profile",
  low_rating: "Google rating under 4★",
  few_reviews: "Few Google reviews",
  email_auth_missing: "Email authentication (SPF/DMARC) missing",
};
