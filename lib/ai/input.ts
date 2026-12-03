import { CATEGORY_TITLES, MODULE_TITLES, type AuditLanguage, type AuditModuleId, type AuditScores, type Grade, type ModuleResult, type Severity } from "@/types/audit";
import { SEVERITY_ORDER } from "@/lib/audit/modules/helpers";

/**
 * The compact, privacy-safe view of an audit that the AI (and the rule-based
 * fallback) writes the summary from: numbers, findings and review text only.
 * No contact details or reviewer names are included.
 */
export type AuditSummaryInput = {
  business: { name: string; category: string; city: string | null };
  website: string | null;
  grade: Grade | null;
  overall: number | null;
  categories: Array<{ name: string; score: number | null }>;
  findings: Array<{ module: string; severity: Severity; title: string; why: string; fix: string; pages: number }>;
  notChecked: string[];
  google: { rating: number | null; reviewCount: number | null; found: boolean | null };
  /** up to 5 Google reviews ("most relevant") plus staff-pasted reviews, text only */
  reviews: Array<{ rating: number | null; text: string; source: "google" | "pasted" }>;
  competitors: Array<{ name: string; rating: number | null; reviewCount: number | null; hasWebsite: boolean; mobileSpeed: number | null }>;
  language: AuditLanguage;
};

export const MAX_FINDINGS = 15;
const MAX_PASTED_CHARS = 6000;
/** first line of a pasted CSV export (same rule as countPastedReviews) */
const PASTED_HEADER = /^(review|text|rating|date|author)\b/i;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function buildSummaryInput(a: {
  business: { name: string; category: string; city: string | null };
  website: string | null;
  modules: Partial<Record<AuditModuleId, ModuleResult>>;
  scores: AuditScores | null;
  grade: Grade | null;
  pastedReviews: string | null;
  language: AuditLanguage;
}): AuditSummaryInput {
  const mods = Object.values(a.modules).filter((m): m is ModuleResult => Boolean(m));
  const findings = mods
    .filter((m) => m.id !== "competitors")
    .flatMap((m) => m.findings.filter((f) => f.severity !== "info").map((f) => ({ module: MODULE_TITLES[m.id], f })))
    .sort((x, y) => SEVERITY_ORDER[x.f.severity] - SEVERITY_ORDER[y.f.severity])
    .slice(0, MAX_FINDINGS)
    .map(({ module, f }) => ({ module, severity: f.severity, title: f.title, why: clip(f.whyItMatters, 300), fix: clip(f.howToFix, 300), pages: f.affectedUrls.length }));

  const g = a.modules.googleProfile;
  const graw = (g?.raw ?? {}) as { found?: boolean; rating?: number | null; reviewCount?: number | null; reviews?: Array<{ rating: number | null; text: string }> };
  const reviews: AuditSummaryInput["reviews"] = (graw.reviews ?? []).slice(0, 5).map((r) => ({ rating: r.rating, text: clip(r.text, 600), source: "google" as const }));
  if (a.pastedReviews?.trim()) {
    let left = MAX_PASTED_CHARS;
    const lines = a.pastedReviews.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines[0] && PASTED_HEADER.test(lines[0])) lines.shift();
    for (const line of lines) {
      if (left <= 0) break;
      const text = clip(line, Math.min(600, left));
      left -= text.length;
      reviews.push({ rating: null, text, source: "pasted" });
    }
  }

  const craw = (a.modules.competitors?.raw ?? {}) as { competitors?: Array<{ name: string; rating: number | null; reviewCount: number | null; website: string | null; psiMobile: number | null }> };
  return {
    business: a.business,
    website: a.website,
    grade: a.grade,
    overall: a.scores?.overall ?? null,
    categories: a.scores ? (Object.entries(a.scores.categories) as Array<[keyof typeof CATEGORY_TITLES, number | null]>).map(([k, v]) => ({ name: CATEGORY_TITLES[k], score: v })) : [],
    findings,
    notChecked: mods.filter((m) => m.status === "skipped").map((m) => m.title),
    google: { rating: graw.rating ?? null, reviewCount: graw.reviewCount ?? null, found: g && g.status !== "skipped" ? graw.found !== false : null },
    reviews,
    competitors: (craw.competitors ?? []).map((c) => ({ name: c.name, rating: c.rating, reviewCount: c.reviewCount, hasWebsite: Boolean(c.website), mobileSpeed: c.psiMobile })),
    language: a.language,
  };
}
