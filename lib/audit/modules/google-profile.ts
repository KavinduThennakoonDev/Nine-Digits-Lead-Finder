import { skippedModule } from "@/types/audit";
import { normalizePhones } from "@/lib/phone";
import { normalizeName } from "@/lib/search/merge";
import { hostOf } from "@/lib/url";
import type { AuditContext, AuditModule } from "../context";
import { finding, htmlPages, result, type WeightedFinding } from "./helpers";

export const MIN_RATING = 4.0;
export const FEW_REVIEWS = 20;
export const FEW_PHOTOS = 5;

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2);

/** Name, address and phone on the website vs. the Google listing. */
export function napCheck(ctx: AuditContext): { name: boolean | null; address: boolean | null; phone: boolean | null } {
  const d = ctx.google?.details;
  const pages = htmlPages(ctx);
  if (!d || !pages.length) return { name: null, address: null, phone: null };
  const cc = ctx.business?.countryCode ?? null;

  const sitePhones = new Set(pages.flatMap((p) => [...p.facts.contacts.phones, ...normalizePhones(p.facts.phonesText, cc)]));
  const listingPhone = d.phone ? normalizePhones([d.phone], cc)[0] : null;
  const phone = listingPhone ? sitePhones.has(listingPhone) : null;

  const siteText = pages.map((p) => [p.facts.title, ...p.facts.h1, p.facts.textEdges].join(" ")).join(" ").toLowerCase();
  const nameWords = normalizeName(d.name).split(" ").filter((w) => w.length > 2);
  const name = nameWords.length ? nameWords.filter((w) => siteText.includes(w)).length / nameWords.length >= 0.6 : null;

  const street = d.address?.split(",").slice(0, 2).join(" ") ?? "";
  const streetWords = words(street).filter((w) => !/^\d+$/.test(w));
  const address = streetWords.length ? streetWords.filter((w) => siteText.includes(w)).length / streetWords.length >= 0.6 : null;
  return { name, address, phone };
}

export const googleProfile: AuditModule = {
  id: "googleProfile",
  analyze(ctx) {
    const g = ctx.google;
    if (!g || g.status === "skipped") return skippedModule("googleProfile", g?.error ?? "The Google listing wasn't checked.");
    if (g.status === "error") return skippedModule("googleProfile", `Google Places error: ${g.error}`);
    const out: WeightedFinding[] = [];

    if (g.status === "not_found" || !g.details) {
      out.push(
        finding({
          id: "gbp-missing",
          severity: "critical",
          title: "No Google Business Profile found",
          whyItMatters: "When people search for your type of business nearby, Google shows the map listings first. Without a profile you're invisible there, and customers can't see your hours, reviews or directions.",
          howToFix: "Create and verify a free Google Business Profile (business.google.com) with your address, phone, hours, photos and website.",
        }),
      );
      // Nothing to score: no listing at all is the worst outcome for local search.
      return result("googleProfile", out, { found: false }, 0);
    }

    const d = g.details;
    const maps = d.mapsUri ? [d.mapsUri] : [];
    if (d.status && d.status !== "OPERATIONAL") {
      out.push(
        finding({
          id: "gbp-closed",
          severity: "critical",
          title: d.status === "CLOSED_PERMANENTLY" ? "Google shows the business as permanently closed" : "Google shows the business as temporarily closed",
          whyItMatters: "Customers who find you on Google think you're closed and go elsewhere.",
          howToFix: "If you're open, update the status in Google Business Profile straight away.",
          affectedUrls: maps,
        }),
      );
    }
    if (d.rating !== null && d.rating < MIN_RATING) {
      out.push(
        finding({
          id: "gbp-low-rating",
          severity: d.rating < 3.5 ? "high" : "medium",
          title: `Google rating is ${d.rating.toFixed(1)}★ (below ${MIN_RATING.toFixed(1)})`,
          whyItMatters: "Most people only consider businesses rated 4 stars or more. A lower rating sends them to competitors before they even visit your website.",
          howToFix: "Reply politely to every negative review, fix the issues they mention, and ask happy customers to leave a review (a QR code at the counter or a WhatsApp link after each sale works well).",
          affectedUrls: maps,
        }),
      );
    }
    const reviews = d.reviewCount ?? 0;
    if (reviews < FEW_REVIEWS) {
      out.push(
        finding({
          id: "gbp-few-reviews",
          severity: reviews < 5 ? "high" : "medium",
          title: reviews === 0 ? "No Google reviews yet" : `Only ${reviews} Google review${reviews === 1 ? "" : "s"}`,
          whyItMatters: "Businesses with more (recent) reviews rank higher on Google Maps and look more trustworthy to new customers.",
          howToFix: "Ask every satisfied customer for a review. Share your review link by WhatsApp and SMS, and print it as a QR code.",
          affectedUrls: maps,
        }),
      );
    }
    if (!d.website) {
      out.push(
        finding({
          id: "gbp-no-website",
          severity: "high",
          title: "The Google listing has no website link",
          whyItMatters: "People who find you on Google Maps can't click through to learn more, see prices or book, so many just choose a competitor that has one.",
          howToFix: ctx.startUrl ? `Add ${ctx.startUrl} to your Google Business Profile.` : "Get a simple website and add it to your Google Business Profile.",
          affectedUrls: maps,
        }),
      );
    } else if (ctx.startUrl && hostOf(d.website)?.replace(/^www\./, "") !== hostOf(ctx.startUrl)?.replace(/^www\./, "")) {
      out.push(
        finding({
          id: "gbp-website-mismatch",
          severity: "medium",
          title: "The Google listing links to a different website",
          whyItMatters: "Customers clicking through from Google land somewhere other than your main site, which may be old, a social page or a competitor's.",
          howToFix: `Update the website on your Google Business Profile to ${ctx.startUrl}.`,
          affectedUrls: maps,
          evidence: `Listing: ${d.website}`,
        }),
      );
    }
    if (!d.phone) {
      out.push(
        finding({
          id: "gbp-no-phone",
          severity: "medium",
          title: "No phone number on the Google listing",
          whyItMatters: "On mobile, “Call” is the most-used button on a Google listing. Without a number, customers can't call you straight from search.",
          howToFix: "Add your main phone number to Google Business Profile.",
          affectedUrls: maps,
        }),
      );
    }
    if (!d.hours.length) {
      out.push(
        finding({
          id: "gbp-no-hours",
          severity: "medium",
          title: "Opening hours missing on Google",
          whyItMatters: "People check whether you're open before visiting. Without hours, they may assume you're closed.",
          howToFix: "Add regular hours, and special hours for holidays such as Poya days.",
          affectedUrls: maps,
        }),
      );
    }
    if (d.photoCount < FEW_PHOTOS) {
      out.push(
        finding({
          id: "gbp-few-photos",
          severity: "low",
          title: d.photoCount === 0 ? "No photos on the Google listing" : `Only ${d.photoCount} photo${d.photoCount === 1 ? "" : "s"} on the Google listing`,
          whyItMatters: "Listings with photos get many more requests for directions and website clicks.",
          howToFix: "Upload at least 10 good photos: outside (so people recognise it), inside, your team and your products.",
          affectedUrls: maps,
        }),
      );
    }

    // NAP consistency (name, address, phone) between website and listing
    const nap = napCheck(ctx);
    const mismatched = [nap.phone === false && "phone number", nap.address === false && "address", nap.name === false && "business name"].filter(Boolean) as string[];
    if (mismatched.length) {
      out.push(
        finding({
          id: "nap-mismatch",
          severity: nap.phone === false ? "medium" : "low",
          title: `The website doesn't show the same ${mismatched.join(" and ")} as Google`,
          whyItMatters: "Google trusts businesses whose name, address and phone are identical everywhere. Differences confuse customers and can lower your Maps ranking.",
          howToFix: "Show exactly the same name, address and phone number on your website (e.g. in the footer and on the contact page) as on your Google listing.",
          evidence: [d.name, d.address, d.phone].filter(Boolean).join(" · "),
        }),
      );
    }

    const ratings = d.reviews.map((r) => r.rating).filter((r): r is number => r !== null);
    return result("googleProfile", out, {
      found: true,
      how: g.how,
      placeId: d.placeId,
      name: d.name,
      address: d.address,
      phone: d.phone,
      website: d.website,
      mapsUri: d.mapsUri,
      rating: d.rating,
      reviewCount: d.reviewCount,
      photoCount: d.photoCount,
      hours: d.hours,
      status: d.status,
      nap,
      // A few "most relevant" reviews (the API returns at most 5); for the AI review insights.
      reviews: d.reviews,
      sampleAverage: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
    });
  },
};
