import { z } from "zod";
import { lenientArray, text } from "./schema";
import { getCategory } from "@/lib/categories";
import { haversineKm } from "@/lib/geo";
import { fetchWithTimeout } from "@/lib/http";
import { normalizePhones } from "@/lib/phone";
import { normalizeWebsite } from "@/lib/url";
import type { NormalizedBusiness } from "@/types/business";
import { textQueries } from "./text-queries";
import { ProviderError, providerHttpError, type ProviderCallbacks, type ProviderSearchInput } from "./types";

/**
 * Google Places API (New): Text Search.
 * https://developers.google.com/maps/documentation/places/web-service/text-search
 *
 * Billing: the phone/website/rating fields put every request (each page) on the
 * "Text Search Enterprise" SKU, so cost = number of HTTP requests.
 */
export const GOOGLE_TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
export const GOOGLE_MAX_PAGES = 3; // 20 per page, 60 results max per query
const PAGE_SIZE = 20;
const MAX_BIAS_RADIUS_M = 50_000;

export const GOOGLE_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.websiteUri",
  "places.googleMapsUri",
  "places.rating",
  "places.userRatingCount",
  "places.businessStatus",
  "nextPageToken",
].join(",");

const PlaceSchema = z.object({
  id: z.string(),
  displayName: z.object({ text: text }).optional(),
  formattedAddress: z.string().optional(),
  location: z.object({ latitude: z.number(), longitude: z.number() }).optional(),
  nationalPhoneNumber: z.string().optional(),
  internationalPhoneNumber: z.string().optional(),
  websiteUri: z.string().optional(),
  googleMapsUri: z.string().optional(),
  rating: z.number().optional(),
  userRatingCount: z.number().optional(),
  businessStatus: z.string().optional(),
});
const ResponseSchema = z.object({
  places: lenientArray(PlaceSchema),
  nextPageToken: z.string().optional(),
});
export type GooglePlace = z.infer<typeof PlaceSchema>;

export type GoogleDeps = { fetch?: typeof fetch; apiKey: string };

export function googlePlaceToBusiness(
  p: GooglePlace,
  ctx: { categoryKey: string | null; countryCode: string | null; city: string | null; country: string | null },
): NormalizedBusiness | null {
  const name = p.displayName?.text?.trim();
  if (!name || !p.location) return null;
  if (p.businessStatus && p.businessStatus !== "OPERATIONAL") return null;
  const cat = ctx.categoryKey ? getCategory(ctx.categoryKey) : undefined;
  return {
    name,
    category: cat?.label ?? "Business",
    categoryKey: cat?.key ?? "other",
    location: { type: "Point", coordinates: [p.location.longitude, p.location.latitude] },
    address: p.formattedAddress ?? null,
    city: ctx.city,
    country: ctx.country,
    countryCode: ctx.countryCode,
    phones: normalizePhones([p.internationalPhoneNumber, p.nationalPhoneNumber], ctx.countryCode),
    emails: [],
    website: normalizeWebsite(p.websiteUri),
    socials: {},
    openingHours: null,
    rating: typeof p.rating === "number" ? Math.min(5, Math.max(0, p.rating)) : null,
    reviewCount: typeof p.userRatingCount === "number" ? Math.max(0, Math.round(p.userRatingCount)) : null,
    googleMapsUri: p.googleMapsUri ?? null,
    sources: [{ provider: "google", providerId: p.id }],
  };
}

export async function searchGoogle(input: ProviderSearchInput, cb: ProviderCallbacks, deps: GoogleDeps): Promise<NormalizedBusiness[]> {
  const queries = textQueries(input, "google");
  const seen = new Map<string, NormalizedBusiness>();
  let budget = input.budget ?? Infinity;
  if (budget < 1) throw new ProviderError("Google monthly request limit reached (see Settings)");

  for (const [qi, q] of queries.entries()) {
    if (queries.length > 1) cb.onProgress?.(`query ${qi + 1}/${queries.length}`);
    let pageToken: string | undefined;
    for (let page = 0; page < GOOGLE_MAX_PAGES; page++) {
      if (budget < 1) {
        cb.onProgress?.("request limit reached, stopping");
        return [...seen.values()];
      }
      const body: Record<string, unknown> = {
        textQuery: q.text,
        pageSize: PAGE_SIZE,
        locationBias: {
          circle: {
            center: { latitude: input.lat, longitude: input.lon },
            radius: Math.min(input.radiusKm * 1000, MAX_BIAS_RADIUS_M),
          },
        },
        languageCode: "en",
        ...(input.countryCode ? { regionCode: input.countryCode.toLowerCase() } : {}),
        ...(pageToken ? { pageToken } : {}),
      };
      budget--;
      cb.onRequest?.();
      const res = await fetchWithTimeout(
        GOOGLE_TEXT_SEARCH_URL,
        {
          method: "POST",
          signal: cb.signal,
          timeoutMs: 15_000,
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": deps.apiKey,
            "X-Goog-FieldMask": GOOGLE_FIELD_MASK,
          },
          body: JSON.stringify(body),
        },
        deps.fetch,
      );
      if (!res.ok) throw await providerHttpError("Google Places", res);
      const data = ResponseSchema.parse(await res.json());

      const batch: NormalizedBusiness[] = [];
      for (const p of data.places.items) {
        if (seen.has(p.id)) continue;
        const b = googlePlaceToBusiness(p, { categoryKey: q.categoryKey, countryCode: input.countryCode, city: input.city, country: input.country });
        if (!b) continue;
        const [lon, lat] = b.location.coordinates;
        // locationBias is only a preference; drop results outside the radius.
        if (haversineKm({ lat, lon }, { lat: input.lat, lon: input.lon }) > input.radiusKm) continue;
        seen.set(p.id, b);
        batch.push(b);
      }
      if (batch.length) cb.onBatch?.(batch);

      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
  }
  return [...seen.values()];
}
