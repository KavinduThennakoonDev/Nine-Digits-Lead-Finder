import { z } from "zod";
import { lenientArray, text } from "./schema";
import { getCategory } from "@/lib/categories";
import { haversineKm } from "@/lib/geo";
import { fetchWithTimeout } from "@/lib/http";
import { normalizePhones } from "@/lib/phone";
import { isPlausibleEmail, normalizeWebsite, socialUrl } from "@/lib/url";
import type { NormalizedBusiness } from "@/types/business";
import { textQueries } from "./text-queries";
import { ProviderError, providerHttpError, type ProviderCallbacks, type ProviderSearchInput } from "./types";

/**
 * Foursquare Places API (new, places-api.foursquare.com).
 * https://docs.foursquare.com/fsq-developers-places/reference/place-search
 *
 * tel / email / website / social_media are "Pro" fields. rating, hours and
 * stats are "Premium" (billed higher), so they're only requested when the
 * user switches on "Rich details".
 */
export const FSQ_SEARCH_URL = "https://places-api.foursquare.com/places/search";
export const FSQ_API_VERSION = "2025-06-17";
const LIMIT = 50; // API max
const MAX_PAGES = 2; // follows a `Link: rel="next"` header if the API sends one
const MAX_RADIUS_M = 100_000;

export const FSQ_PRO_FIELDS = ["fsq_place_id", "name", "latitude", "longitude", "location", "categories", "tel", "email", "website", "social_media", "date_closed"];
export const FSQ_PREMIUM_FIELDS = ["rating", "stats", "hours"];

const PlaceSchema = z.object({
  fsq_place_id: z.string(),
  name: text.optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  location: z
    .object({
      address: text.optional(),
      locality: text.optional(),
      country: z.string().optional(),
      formatted_address: text.optional(),
    })
    .partial()
    .optional(),
  tel: text.optional(),
  email: z.string().optional(),
  website: text.optional(),
  social_media: z
    .object({ facebook_id: z.union([z.string(), z.number()]).optional(), instagram: z.string().optional(), twitter: z.string().optional() })
    .optional(),
  date_closed: z.string().nullable().optional(),
  rating: z.number().optional(),
  stats: z.object({ total_ratings: z.number().optional() }).partial().optional(),
  hours: z.object({ display: z.string().optional() }).partial().optional(),
});
const ResponseSchema = z.object({ results: lenientArray(PlaceSchema) });
export type FsqPlace = z.infer<typeof PlaceSchema>;

export type FoursquareDeps = { fetch?: typeof fetch; apiKey: string };

export function fsqPlaceToBusiness(
  p: FsqPlace,
  ctx: { categoryKey: string | null; countryCode: string | null; city: string | null; country: string | null },
): NormalizedBusiness | null {
  const name = p.name?.trim();
  if (!name || p.latitude === undefined || p.longitude === undefined) return null;
  if (p.date_closed) return null;
  const cat = ctx.categoryKey ? getCategory(ctx.categoryKey) : undefined;
  const email = p.email?.trim().toLowerCase();
  const fb = p.social_media?.facebook_id;
  const facebook = fb !== undefined && fb !== "" ? `https://www.facebook.com/${fb}` : null;
  const instagram = socialUrl("instagram", p.social_media?.instagram);
  const x = p.social_media?.twitter ? `https://x.com/${p.social_media.twitter.replace(/^@/, "")}` : null;
  return {
    name,
    category: cat?.label ?? "Business",
    categoryKey: cat?.key ?? "other",
    location: { type: "Point", coordinates: [p.longitude, p.latitude] },
    address: p.location?.formatted_address ?? p.location?.address ?? null,
    city: p.location?.locality ?? ctx.city,
    country: p.location?.country && p.location.country.length > 2 ? p.location.country : ctx.country,
    countryCode: p.location?.country?.length === 2 ? p.location.country.toUpperCase() : ctx.countryCode,
    phones: normalizePhones([p.tel], ctx.countryCode),
    emails: email && isPlausibleEmail(email) ? [{ value: email, status: "unknown", source: "foursquare" }] : [],
    website: normalizeWebsite(p.website),
    socials: { ...(facebook ? { facebook } : {}), ...(instagram ? { instagram } : {}), ...(x ? { x } : {}) },
    openingHours: p.hours?.display ?? null,
    // Foursquare ratings are 0–10.
    rating: typeof p.rating === "number" ? Math.round((p.rating / 2) * 10) / 10 : null,
    reviewCount: typeof p.stats?.total_ratings === "number" ? p.stats.total_ratings : null,
    googleMapsUri: null,
    sources: [{ provider: "foursquare", providerId: p.fsq_place_id }],
  };
}

function nextLink(res: Response): string | null {
  const link = res.headers.get("link");
  const m = link?.match(/<([^>]+)>\s*;\s*rel="?next"?/i);
  if (!m) return null;
  try {
    const u = new URL(m[1], FSQ_SEARCH_URL);
    return u.origin === new URL(FSQ_SEARCH_URL).origin ? u.toString() : null;
  } catch {
    return null;
  }
}

export async function searchFoursquare(input: ProviderSearchInput, cb: ProviderCallbacks, deps: FoursquareDeps): Promise<NormalizedBusiness[]> {
  const queries = textQueries(input, "fsq");
  const fields = [...FSQ_PRO_FIELDS, ...(input.richDetails ? FSQ_PREMIUM_FIELDS : [])].join(",");
  const seen = new Map<string, NormalizedBusiness>();
  let budget = input.budget ?? Infinity;
  if (budget < 1) throw new ProviderError("Foursquare monthly request limit reached (see Settings)");

  for (const [qi, q] of queries.entries()) {
    if (queries.length > 1) cb.onProgress?.(`query ${qi + 1}/${queries.length}`);
    const params = new URLSearchParams({
      ll: `${input.lat},${input.lon}`,
      radius: String(Math.min(Math.round(input.radiusKm * 1000), MAX_RADIUS_M)),
      query: q.text,
      limit: String(LIMIT),
      fields,
      tel_format: "E164",
    });
    let url: string | null = `${FSQ_SEARCH_URL}?${params}`;
    for (let page = 0; page < MAX_PAGES && url; page++) {
      if (budget < 1) {
        cb.onProgress?.("request limit reached, stopping");
        return [...seen.values()];
      }
      budget--;
      cb.onRequest?.();
      const res: Response = await fetchWithTimeout(
        url,
        {
          signal: cb.signal,
          timeoutMs: 15_000,
          headers: { Accept: "application/json", Authorization: `Bearer ${deps.apiKey}`, "X-Places-Api-Version": FSQ_API_VERSION },
        },
        deps.fetch,
      );
      if (!res.ok) throw await providerHttpError("Foursquare", res);
      const data = ResponseSchema.parse(await res.json());
      const batch: NormalizedBusiness[] = [];
      for (const p of data.results.items) {
        if (seen.has(p.fsq_place_id)) continue;
        const b = fsqPlaceToBusiness(p, { categoryKey: q.categoryKey, countryCode: input.countryCode, city: input.city, country: input.country });
        if (!b) continue;
        const [lon, lat] = b.location.coordinates;
        if (haversineKm({ lat, lon }, { lat: input.lat, lon: input.lon }) > input.radiusKm) continue;
        seen.set(p.fsq_place_id, b);
        batch.push(b);
      }
      if (batch.length) cb.onBatch?.(batch);
      url = data.results.total >= LIMIT ? nextLink(res) : null;
    }
  }
  return [...seen.values()];
}
