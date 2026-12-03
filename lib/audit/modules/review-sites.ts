import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, htmlPages, result, type WeightedFinding } from "./helpers";

/**
 * Review and social profiles linked from the website (never scraped: the
 * platforms don't allow it). Staff can paste review text or upload a CSV for
 * the AI summary to analyse instead.
 */
export const REVIEW_PLATFORMS: Array<{ id: string; label: string; review: boolean; re: RegExp }> = [
  { id: "google", label: "Google reviews", review: true, re: /(^|\.)(google\.[a-z.]+\/maps|maps\.google\.|g\.page|maps\.app\.goo\.gl|goo\.gl\/maps|search\.google\.com\/local)/i },
  { id: "facebook", label: "Facebook", review: true, re: /(^|\/\/|\.)(facebook\.com|fb\.com|fb\.me)\//i },
  { id: "tripadvisor", label: "Tripadvisor", review: true, re: /tripadvisor\.[a-z.]+\//i },
  { id: "booking", label: "Booking.com", review: true, re: /booking\.com\//i },
  { id: "agoda", label: "Agoda", review: true, re: /agoda\.com\//i },
  { id: "airbnb", label: "Airbnb", review: true, re: /airbnb\.[a-z.]+\//i },
  { id: "trustpilot", label: "Trustpilot", review: true, re: /trustpilot\.com\//i },
  { id: "yelp", label: "Yelp", review: true, re: /yelp\.[a-z.]+\//i },
  { id: "instagram", label: "Instagram", review: false, re: /instagram\.com\//i },
  { id: "tiktok", label: "TikTok", review: false, re: /tiktok\.com\//i },
  { id: "youtube", label: "YouTube", review: false, re: /(youtube\.com|youtu\.be)\//i },
  { id: "linkedin", label: "LinkedIn", review: false, re: /linkedin\.com\//i },
  { id: "x", label: "X (Twitter)", review: false, re: /(\/\/|\.)(twitter\.com|x\.com)\//i },
];

const HOSPITALITY = new Set(["hotel", "restaurant", "cafe", "bar", "travel", "spa", "events"]);

/** Rough count of reviews in pasted text / CSV (one per non-empty line, ignoring a header). */
export function countPastedReviews(text: string | null): number {
  if (!text) return 0;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return Math.max(0, lines.length - (lines[0] && /^(review|text|rating|date|author)\b/i.test(lines[0]) ? 1 : 0));
}

export const reviewSites: AuditModule = {
  id: "reviewSites",
  analyze(ctx) {
    const links = [...new Set([...htmlPages(ctx).flatMap((p) => p.facts.links), ...Object.values(ctx.business?.socials ?? {}).filter((v): v is string => Boolean(v) && /^https?:/.test(v))])];
    const pasted = countPastedReviews(ctx.pastedReviews);
    if (!ctx.startUrl && !links.length && !pasted) return skippedModule("reviewSites", "No website or known profiles to check, and no reviews were pasted.");

    const found = REVIEW_PLATFORMS.map((p) => ({ ...p, url: links.find((l) => p.re.test(l)) ?? null })).filter((p) => p.url);
    const reviewProfiles = found.filter((p) => p.review);
    const out: WeightedFinding[] = [];

    if (ctx.startUrl && !reviewProfiles.length) {
      out.push(
        finding({
          id: "no-review-links",
          severity: "low",
          title: "The website doesn't link to any reviews",
          whyItMatters: "New customers look for proof that others were happy. Linking to your Google or Facebook reviews (or showing a few on the site) builds trust quickly.",
          howToFix: "Add a “Reviews” section with your best Google reviews and a link to read or leave more.",
        }),
      );
    }
    if (ctx.business && HOSPITALITY.has(ctx.business.categoryKey) && !found.some((p) => ["tripadvisor", "booking", "agoda", "airbnb"].includes(p.id))) {
      out.push(
        finding({
          id: "no-travel-profiles",
          severity: "info",
          title: "No Tripadvisor or booking-site profile linked",
          whyItMatters: "Tourists choose restaurants, hotels and activities on Tripadvisor and booking sites. Being listed there (and linking to it) brings visitors.",
          howToFix: "Claim your Tripadvisor listing and link to it from the website.",
        }),
      );
    }
    if (pasted) {
      out.push(
        finding({
          id: "pasted-reviews",
          severity: "info",
          title: `${pasted} review${pasted === 1 ? "" : "s"} added by staff for analysis`,
          whyItMatters: "Reviews from other sites are analysed in the AI summary (themes, praise and complaints).",
          howToFix: "See the review insights in the summary.",
        }),
      );
    }
    return result("reviewSites", out, {
      profiles: found.map((p) => ({ id: p.id, label: p.label, url: p.url, review: p.review })),
      pastedReviews: pasted,
    });
  },
};
