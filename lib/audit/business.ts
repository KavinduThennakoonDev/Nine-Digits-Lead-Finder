import type { WithId } from "mongodb";
import type { BusinessDoc, Socials } from "@/types/business";

/** The business being audited, as the modules see it (from `businesses`, or typed in on /audit). */
export type AuditBusiness = {
  id: string | null;
  name: string;
  categoryKey: string;
  category: string;
  address: string | null;
  city: string | null;
  countryCode: string | null;
  lat: number | null;
  lon: number | null;
  phones: string[];
  emails: string[];
  website: string | null;
  socials: Socials;
  rating: number | null;
  reviewCount: number | null;
  googlePlaceId: string | null;
};

export function auditBusinessFrom(doc: WithId<BusinessDoc>): AuditBusiness {
  const [lon, lat] = doc.location?.coordinates ?? [null, null];
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    categoryKey: doc.categoryKey,
    category: doc.category,
    address: doc.address ?? null,
    city: doc.city ?? null,
    countryCode: doc.countryCode ?? null,
    lat,
    lon,
    phones: doc.phones ?? [],
    emails: (doc.emails ?? []).map((e) => e.value),
    website: doc.website ?? null,
    socials: doc.socials ?? {},
    rating: doc.rating ?? null,
    reviewCount: doc.reviewCount ?? null,
    googlePlaceId: doc.sources?.find((s) => s.provider === "google")?.providerId ?? null,
  };
}
