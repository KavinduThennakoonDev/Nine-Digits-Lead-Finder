import { findGooglePlaces, getGooglePlaceDetails, type FoundPlace, type GooglePlaceDetails } from "@/lib/providers/google";
import { haversineKm } from "@/lib/geo";
import { normalizeName } from "@/lib/search/merge";
import type { AuditBusiness } from "../business";

export type GoogleProfileProbe = {
  status: "found" | "not_found" | "skipped" | "error";
  /** how the listing was identified */
  how: "source" | "search" | null;
  details: GooglePlaceDetails | null;
  error: string | null;
  /** Google requests made: [Text Search, Place Details] */
  requests: { search: number; details: number };
};

/** Same business? Shared name words, and close by when both have coordinates. */
export function isSamePlace(b: Pick<AuditBusiness, "name" | "lat" | "lon">, p: Pick<FoundPlace, "name" | "lat" | "lon">): boolean {
  const a = new Set(normalizeName(b.name).split(" ").filter((w) => w.length > 1));
  const c = new Set(normalizeName(p.name).split(" ").filter((w) => w.length > 1));
  if (!a.size || !c.size) return false;
  const shared = [...a].filter((w) => c.has(w)).length;
  const nameOk = shared / Math.min(a.size, c.size) >= 0.6;
  if (!nameOk) return false;
  if (b.lat !== null && b.lon !== null && p.lat !== null && p.lon !== null) return haversineKm({ lat: b.lat, lon: b.lon }, { lat: p.lat, lon: p.lon }) <= 1.5;
  return true;
}

/**
 * Finds the business's Google listing (its place id from search, else one cheap
 * Text Search) and reads Place Details. `budget` = Google requests allowed.
 */
export async function probeGoogleProfile(
  b: AuditBusiness,
  opts: { apiKey: string | undefined; budget?: number; fetch?: typeof fetch; signal?: AbortSignal },
): Promise<GoogleProfileProbe> {
  const out: GoogleProfileProbe = { status: "skipped", how: null, details: null, error: null, requests: { search: 0, details: 0 } };
  if (!opts.apiKey) return { ...out, error: "Google Places isn't configured (GOOGLE_PLACES_API_KEY)." };
  let budget = opts.budget ?? 2;
  let placeId = b.googlePlaceId;
  try {
    if (placeId) out.how = "source";
    else {
      if (budget < 2) return { ...out, error: "Google monthly request limit reached (see Settings)." };
      const query = [b.name, b.city ?? b.address].filter(Boolean).join(" ");
      budget--;
      out.requests.search++;
      const found = await findGooglePlaces(query, {
        apiKey: opts.apiKey,
        fetch: opts.fetch,
        signal: opts.signal,
        regionCode: b.countryCode,
        near: b.lat !== null && b.lon !== null ? { lat: b.lat, lon: b.lon, radiusM: 3000 } : undefined,
        max: 5,
      });
      const match = found.find((p) => isSamePlace(b, p));
      if (!match) return { ...out, status: "not_found" };
      placeId = match.placeId;
      out.how = "search";
    }
    if (budget < 1) return { ...out, error: "Google monthly request limit reached (see Settings)." };
    out.requests.details++;
    out.details = await getGooglePlaceDetails(placeId, { apiKey: opts.apiKey, fetch: opts.fetch, signal: opts.signal });
    return { ...out, status: "found" };
  } catch (err) {
    return { ...out, status: "error", error: (err as Error).message };
  }
}
