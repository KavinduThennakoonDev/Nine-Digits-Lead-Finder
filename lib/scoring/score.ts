import type { EmailEntry, LeadLabel, Socials, WebsiteSignals } from "@/types/business";
import type { AuditFlag, Grade } from "@/types/audit";
import { getCategory } from "@/lib/categories";
import { FLAG_TEXT } from "@/lib/audit/score";

export type ScoreInput = {
  categoryKey: string;
  phones: string[];
  emails: EmailEntry[];
  website: string | null;
  socials: Socials;
  websiteSignals: WebsiteSignals;
  rating: number | null;
  reviewCount: number | null;
  /** from the latest website audit, when there is one */
  auditGrade?: Grade | null;
  auditScore?: number | null;
  auditFlags?: AuditFlag[];
};

export type ScoreResult = {
  score: number;
  label: LeadLabel;
  /** Human-readable reasons, reused for pitch notes. */
  reasons: string[];
  weaknesses: string[];
};

const BASE: Record<LeadLabel, number> = { hot: 68, warm: 50, marketing: 35, cold: 5 };

/** Weak points of an (enriched) website. Empty if not enriched yet. */
export function websiteWeaknesses(s: WebsiteSignals, now = new Date()): string[] {
  if (!s.checkedAt) return [];
  if (s.reachable === false) return ["Website is down or unreachable"];
  const out: string[] = [];
  if (s.hasSsl === false) out.push("No SSL (not https)");
  if (s.mobileViewport === false) out.push("Not mobile-friendly");
  if (!s.hasFacebookPixel && !s.hasGoogleAnalytics && !s.hasGtm) out.push("No analytics or ad pixel");
  else if (!s.hasFacebookPixel) out.push("No Facebook Pixel");
  if (s.copyrightYear && s.copyrightYear < now.getFullYear() - 2) {
    out.push(`Outdated site (© ${s.copyrightYear})`);
  }
  return out;
}

/** Audit flags that are sales opportunities, skipped when enrichment already reported the same thing. */
const AUDIT_WEAKNESS: Array<[AuditFlag, string | null]> = [
  ["site_down", "Website is down"],
  ["no_ssl", "No SSL"],
  ["mobile_fail", "Not mobile-friendly"],
  ["slow", null],
  ["meta_missing_most", null],
  ["seo_fail", null],
  ["broken_links", null],
  ["no_analytics", "No analytics"],
  ["no_gbp", null],
];

/** Weak points found by the website audit, in plain language (without repeating enrichment's). */
export function auditWeaknesses(flags: AuditFlag[] | undefined, already: string[] = []): string[] {
  if (!flags?.length) return [];
  return AUDIT_WEAKNESS.filter(([f, dup]) => flags.includes(f) && !(dup && already.some((w) => w.startsWith(dup)))).map(([f]) => FLAG_TEXT[f]);
}

/** A low audit grade means more to fix, so a better prospect for a website owner. */
const GRADE_BONUS: Partial<Record<Grade, number>> = { F: 8, D: 5, C: 2 };

export function scoreLead(b: ScoreInput, now = new Date()): ScoreResult {
  const hasPhone = b.phones.length > 0 || Boolean(b.socials.whatsapp);
  const hasEmail = b.emails.length > 0;
  const hasSocial = Object.entries(b.socials).some(([k, v]) => k !== "whatsapp" && Boolean(v));
  const enrichWeak = b.website ? websiteWeaknesses(b.websiteSignals, now) : [];
  const audited = Boolean(b.website && b.auditGrade);
  const weaknesses = audited ? [...enrichWeak, ...auditWeaknesses(b.auditFlags, enrichWeak)] : enrichWeak;
  const poorAudit = audited && (b.auditGrade === "D" || b.auditGrade === "F");
  const reasons: string[] = [];

  let label: LeadLabel;
  if (!b.website && !hasPhone && !hasEmail && !hasSocial) {
    label = "cold";
    reasons.push("No contact details found");
  } else if (!b.website && hasPhone) {
    label = "hot";
    reasons.push("No website but reachable by phone — ideal for a website + marketing package");
  } else if (!b.website) {
    label = "warm";
    reasons.push(hasSocial ? "Social-only presence, no website" : "Email only: no website, phone or social media");
  } else if (poorAudit || weaknesses.some((w) => w !== "No Facebook Pixel")) {
    // A missing pixel alone (analytics present) still counts as a decent site.
    label = "warm";
    reasons.push(poorAudit ? `Audit grade ${b.auditGrade}${b.auditScore != null ? ` (${b.auditScore}/100)` : ""}: lots we can fix` : "Website has weaknesses we can fix");
  } else {
    label = "marketing";
    reasons.push(
      audited
        ? `Audit grade ${b.auditGrade}: solid website — pitch ads, SEO and social media`
        : b.websiteSignals.checkedAt
          ? "Decent website — pitch ads, SEO and social media"
          : "Has a website (not analysed yet)",
    );
  }

  let score = BASE[label];

  if (label === "warm") score += Math.min(weaknesses.length, 4) * 3;
  if (audited && b.auditGrade) score += GRADE_BONUS[b.auditGrade] ?? 0;
  if (label === "hot" && b.socials.whatsapp) score += 4;

  if (hasEmail) {
    const valid = b.emails.some((e) => e.status === "valid_mx");
    score += valid ? 10 : 6;
    reasons.push(valid ? "Verified email domain" : "Email found");
  }
  if (hasPhone && label !== "hot") score += 4;

  if (b.rating !== null && b.reviewCount !== null && b.rating >= 4.2 && b.reviewCount >= 50) {
    score += b.reviewCount >= 200 ? 12 : 8;
    reasons.push(`Busy business (${b.rating}★, ${b.reviewCount} reviews)`);
  }

  if (getCategory(b.categoryKey)?.pastWin) {
    score += 6;
    reasons.push("Category matches our past wins");
  }

  if (label === "cold") score = Math.min(score, 20);

  return { score: Math.max(0, Math.min(100, Math.round(score))), label, reasons, weaknesses };
}
