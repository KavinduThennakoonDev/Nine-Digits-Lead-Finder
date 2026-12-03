import type { WithId } from "mongodb";
import { HttpError } from "@/lib/http-error";
import { env } from "@/lib/env";
import { toE164 } from "@/lib/phone";
import { scoreLead } from "@/lib/scoring/score";
import { cleanEmail, socialFromUrl, whatsappFromUrl } from "./extract";
import { checkEmail } from "./mx";
import { normalizeWebsite, isSocialHost, hostOf } from "@/lib/url";
import type { BusinessDoc } from "@/types/business";
import type { ManualContact } from "./api-schemas";

/**
 * Builds the $set for a contact a team member found by hand (e.g. via the
 * "Find socials" search). Validates and normalises the value.
 */
export async function manualContactPatch(doc: WithId<BusinessDoc>, input: ManualContact, now = new Date()): Promise<Partial<BusinessDoc>> {
  const cc = doc.countryCode ?? env().DEFAULT_COUNTRY_CODE;
  const next: BusinessDoc = { ...doc, emails: [...(doc.emails ?? [])], phones: [...(doc.phones ?? [])], socials: { ...(doc.socials ?? {}) } };
  const changed: Array<keyof BusinessDoc> = [];

  if (input.kind === "email") {
    const email = cleanEmail(input.value);
    if (!email) throw new HttpError(400, "That doesn't look like a valid email address");
    if (!next.emails.some((e) => e.value === email)) {
      next.emails.push({ value: email, status: await checkEmail(email).catch(() => "unknown" as const), source: "manual" });
      changed.push("emails");
    }
  } else if (input.kind === "phone") {
    const phone = toE164(input.value, cc);
    if (!phone) throw new HttpError(400, `That isn't a valid phone number for ${cc}. Include the country code, e.g. +94…`);
    if (!next.phones.includes(phone)) {
      next.phones.push(phone);
      changed.push("phones");
    }
  } else if (input.kind === "social") {
    const raw = /^https?:\/\//i.test(input.value) ? input.value : `https://${input.value}`;
    const wa = whatsappFromUrl(raw, cc);
    const social = wa ? { key: "whatsapp" as const, url: wa } : socialFromUrl(raw);
    if (!social) throw new HttpError(400, "Paste a full profile link (Facebook, Instagram, LinkedIn, TikTok, YouTube, X or wa.me)");
    next.socials[social.key] = social.url;
    changed.push("socials");
  } else {
    const site = normalizeWebsite(input.value);
    if (!site || isSocialHost(hostOf(site))) throw new HttpError(400, "Enter the business's own website (social links go under Social)");
    next.website = site;
    next.websiteSignals = {}; // re-analyse on next enrichment
    next.enrichedAt = null;
    changed.push("website", "websiteSignals", "enrichedAt");
  }

  const { score, label } = scoreLead(next, now);
  const set: Partial<BusinessDoc> = { leadScore: score, leadLabel: label, updatedAt: now };
  for (const k of changed) (set as Record<string, unknown>)[k] = next[k];
  return set;
}
