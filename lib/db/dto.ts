import type { WithId } from "mongodb";
import type { BusinessDoc, BusinessDTO, NormalizedBusiness, WebsiteSignals } from "@/types/business";
import { scoreLead } from "@/lib/scoring/score";

function signalsDTO(s: WebsiteSignals | undefined): BusinessDTO["websiteSignals"] {
  const { checkedAt, ...rest } = s ?? {};
  return { ...rest, ...(checkedAt ? { checkedAt: new Date(checkedAt).toISOString() } : {}) };
}

export function toBusinessDTO(doc: WithId<BusinessDoc>): BusinessDTO {
  const { _id, createdAt, updatedAt, enrichedAt, websiteSignals, latestAuditId, auditGrade, auditScore, auditFlags, auditedAt, reportOpenedAt, ...rest } = doc;
  return {
    ...rest,
    phones: rest.phones ?? [],
    emails: rest.emails ?? [],
    socials: rest.socials ?? {},
    sources: rest.sources ?? [],
    address: rest.address ?? null,
    city: rest.city ?? null,
    country: rest.country ?? null,
    countryCode: rest.countryCode ?? null,
    website: rest.website ?? null,
    openingHours: rest.openingHours ?? null,
    rating: rest.rating ?? null,
    reviewCount: rest.reviewCount ?? null,
    googleMapsUri: rest.googleMapsUri ?? null,
    leadScore: rest.leadScore ?? 0,
    leadLabel: rest.leadLabel ?? "cold",
    id: _id.toHexString(),
    websiteSignals: signalsDTO(websiteSignals),
    enrichedAt: enrichedAt ? enrichedAt.toISOString() : null,
    latestAuditId: latestAuditId ? latestAuditId.toHexString() : null,
    auditGrade: auditGrade ?? null,
    auditScore: auditScore ?? null,
    auditFlags: auditFlags ?? [],
    auditedAt: auditedAt ? auditedAt.toISOString() : null,
    reportOpenedAt: reportOpenedAt ? reportOpenedAt.toISOString() : null,
    createdAt: (createdAt ?? new Date()).toISOString(),
    updatedAt: (updatedAt ?? new Date()).toISOString(),
  };
}

/** For when no database is configured: score on the fly, id from the provider. */
export function transientDTO(b: NormalizedBusiness, now = new Date()): BusinessDTO {
  const { score, label } = scoreLead({ ...b, websiteSignals: {} }, now);
  const iso = now.toISOString();
  return {
    ...b,
    id: `${b.sources[0].provider}:${b.sources[0].providerId}`,
    websiteSignals: {},
    leadScore: score,
    leadLabel: label,
    enrichedAt: null,
    latestAuditId: null,
    auditGrade: null,
    auditScore: null,
    auditFlags: [],
    auditedAt: null,
    reportOpenedAt: null,
    createdAt: iso,
    updatedAt: iso,
  };
}
