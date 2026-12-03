import type { EmailEntry, LeadLabel, Socials, WebsiteSignals } from "@/types/business";
import { getCategory } from "@/lib/categories";

export type ScoreInput = {
  categoryKey: string;
  phones: string[];
  emails: EmailEntry[];
  website: string | null;
  socials: Socials;
  websiteSignals: WebsiteSignals;
  rating: number | null;
  reviewCount: number | null;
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

export function scoreLead(b: ScoreInput, now = new Date()): ScoreResult {
  const hasPhone = b.phones.length > 0 || Boolean(b.socials.whatsapp);
  const hasEmail = b.emails.length > 0;
  const hasSocial = Object.entries(b.socials).some(([k, v]) => k !== "whatsapp" && Boolean(v));
  const weaknesses = b.website ? websiteWeaknesses(b.websiteSignals, now) : [];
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
    reasons.push("Social-only presence, no website");
  } else if (weaknesses.some((w) => w !== "No Facebook Pixel")) {
    // A missing pixel alone (analytics present) still counts as a decent site.
    label = "warm";
    reasons.push("Website has weaknesses we can fix");
  } else {
    label = "marketing";
    reasons.push(b.websiteSignals.checkedAt ? "Decent website — pitch ads, SEO and social media" : "Has a website (not analysed yet)");
  }

  let score = BASE[label];

  if (label === "warm") score += Math.min(weaknesses.length, 4) * 3;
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
