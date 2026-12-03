import { ObjectId } from "mongodb";
import { collections } from "@/lib/db/collections";
import { env } from "@/lib/env";
import { remainingBudget } from "@/lib/quotas";
import { recordUsage } from "@/lib/usage";
import { searchGoogle } from "@/lib/providers/google";
import { mergeBusinesses } from "@/lib/search/merge";
import { upsertBusinesses } from "@/lib/search/persist";
import type { CategoryKey } from "@/lib/categories";
import type { AuditBusiness } from "./business";
import { COMPETITOR_RADIUS_KM, type CompetitorCandidate } from "./probes/competitors";

/** Businesses of the same category already saved within 5 km (no API cost). */
export async function findNearbyInDb(b: AuditBusiness): Promise<CompetitorCandidate[]> {
  if (b.lat === null || b.lon === null) return [];
  const c = await collections();
  const docs = await c.businesses
    .find(
      {
        categoryKey: b.categoryKey,
        ...(b.id && ObjectId.isValid(b.id) ? { _id: { $ne: new ObjectId(b.id) } } : {}),
        location: { $nearSphere: { $geometry: { type: "Point", coordinates: [b.lon, b.lat] }, $maxDistance: COMPETITOR_RADIUS_KM * 1000 } },
      },
      { projection: { name: 1, location: 1, rating: 1, reviewCount: 1, website: 1 } },
    )
    .limit(40)
    .toArray();
  return docs.map((d) => ({
    id: d._id.toHexString(),
    name: d.name,
    lon: d.location.coordinates[0],
    lat: d.location.coordinates[1],
    rating: d.rating ?? null,
    reviewCount: d.reviewCount ?? null,
    website: d.website ?? null,
  }));
}

/**
 * One Google Text Search (1 request, counted against the monthly cap) for the
 * category around the business, saved like a normal search result so the next
 * audit nearby finds them in the database.
 */
export async function searchMoreWithGoogle(b: AuditBusiness): Promise<CompetitorCandidate[]> {
  const key = env().GOOGLE_PLACES_API_KEY;
  if (!key || b.lat === null || b.lon === null || b.categoryKey === "other") return [];
  const budget = await remainingBudget("google");
  if (budget !== undefined && budget < 1) return [];
  const found = await searchGoogle(
    { lat: b.lat, lon: b.lon, radiusKm: COMPETITOR_RADIUS_KM, categories: [b.categoryKey as CategoryKey], keyword: "", countryCode: b.countryCode, city: b.city, country: null, budget: 1 },
    { onRequest: () => void recordUsage("google", 1) },
    { apiKey: key },
  );
  const saved = await upsertBusinesses(mergeBusinesses(found));
  return saved.map((d) => ({ id: d.id, name: d.name, lon: d.location.coordinates[0], lat: d.location.coordinates[1], rating: d.rating, reviewCount: d.reviewCount, website: d.website }));
}
