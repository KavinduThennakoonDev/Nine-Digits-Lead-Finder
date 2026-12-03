import type { BusinessDTO } from "@/types/business";
import { auditWeaknesses, websiteWeaknesses } from "./score";

/** Auto-generated talking points for the sales pitch, from lead signals. */
export function pitchNotes(b: BusinessDTO, now = new Date()): string[] {
  const notes: string[] = [];
  const signals = { ...b.websiteSignals, checkedAt: b.websiteSignals.checkedAt ? new Date(b.websiteSignals.checkedAt) : undefined };
  const weak = b.website ? websiteWeaknesses(signals, now) : [];
  const hasSocial = Boolean(b.socials.facebook || b.socials.instagram || b.socials.tiktok);

  if (!b.website && (b.phones.length || b.socials.whatsapp)) {
    notes.push("No website: lead with a website + Google Business Profile package. Show a quick mock-up of their homepage.");
  }
  if (!b.website && hasSocial) notes.push("Active on social media but no site: offer a site that turns followers into bookings and calls.");
  if (b.website && !b.websiteSignals.checkedAt) notes.push("Website not analysed yet. Run Enrich to check SSL, mobile, tracking and emails.");
  for (const w of weak) {
    if (w.startsWith("Website is down")) notes.push("Their website doesn't load. They're losing customers right now; offer a rebuild.");
    else if (w.startsWith("No SSL")) notes.push("Browsers mark the site as “Not secure”. Setting up SSL is a quick, concrete win.");
    else if (w.startsWith("Not mobile")) notes.push("The site isn't mobile-friendly, and most local searches are on phones. Offer a responsive redesign.");
    else if (w.startsWith("No analytics")) notes.push("No analytics or ad pixel: they can't measure or retarget visitors. Offer tracking setup + ads.");
    else if (w.startsWith("No Facebook Pixel")) notes.push("Has analytics but no Facebook Pixel: offer retargeting campaigns on Facebook/Instagram.");
    else if (w.startsWith("Outdated")) notes.push(`Footer shows ${w.replace("Outdated site ", "")}, so the site looks unmaintained. Offer a refresh.`);
  }
  if (b.website && b.auditGrade) {
    const audit = auditWeaknesses(b.auditFlags, weak);
    if (b.auditGrade === "D" || b.auditGrade === "F") notes.push(`Website audit grade ${b.auditGrade}${b.auditScore !== null ? ` (${b.auditScore}/100)` : ""}: send them the report link as the opener.`);
    if (audit.length) notes.push(`Audit found: ${audit.join(", ").toLowerCase()}.`);
  }
  if (b.leadLabel === "marketing" && b.websiteSignals.checkedAt && !weak.length) {
    notes.push("Solid website: pitch growth instead (SEO, Google/Meta ads, social content, landing pages).");
  }
  if (b.rating !== null && b.reviewCount !== null && b.rating >= 4.2 && b.reviewCount >= 50) {
    notes.push(`Busy, well-reviewed business (${b.rating}★ from ${b.reviewCount} reviews): budget is likely. Lead with results from similar clients.`);
  }
  if (b.leadLabel === "cold") notes.push("No contact details found. Use “Find socials”, or visit in person.");
  return notes;
}
