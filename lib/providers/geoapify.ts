import { z } from "zod";
import { lenientArray, text } from "./schema";
import { getCategory, type CategoryKey } from "@/lib/categories";
import { haversineKm } from "@/lib/geo";
import { fetchWithTimeout } from "@/lib/http";
import { normalizePhones } from "@/lib/phone";
import { isPlausibleEmail, normalizeWebsite } from "@/lib/url";
import type { NormalizedBusiness } from "@/types/business";
import { elementToBusiness } from "./overpass";
import { ProviderError, providerHttpError, type ProviderCallbacks, type ProviderSearchInput } from "./types";

/**
 * Geoapify Places API. https://apidocs.geoapify.com/docs/places/
 * Cost: 1 credit per 20 places returned (free plan: 3,000 credits/day).
 * Data is OpenStreetMap-based: attribution to Geoapify + OSM is required.
 */
export const GEOAPIFY_PLACES_URL = "https://api.geoapify.com/v2/places";
const PAGE_LIMIT = 500; // API max per request
const MAX_RESULTS = 1500;

/**
 * Category codes copied from the Geoapify category reference. Where the docs
 * have no matching code (car dealers, construction companies, generic tuition)
 * the closest documented codes are used and the gap is noted.
 */
export const GEOAPIFY_CATEGORIES: Record<CategoryKey, string[]> = {
  restaurant: ["catering.restaurant", "catering.fast_food"],
  cafe: ["catering.cafe"],
  bakery: ["commercial.food_and_drink.bakery"],
  bar: ["catering.bar", "catering.pub"],
  hotel: ["accommodation.hotel", "accommodation.guest_house", "accommodation.hostel"],
  gym: ["sport.fitness.gym", "sport.fitness.fitness_centre"],
  salon: ["service.beauty.hairdresser"],
  spa: ["service.beauty.spa", "service.beauty.massage", "leisure.spa", "commercial.health_and_beauty.cosmetics"],
  real_estate: ["office.estate_agent", "service.estate_agent"],
  accounting: ["office.accountant", "office.tax_advisor"],
  law: ["office.lawyer"],
  insurance: ["office.insurance"],
  dentist: ["healthcare.dentist"],
  clinic: ["healthcare.clinic_or_praxis"],
  pharmacy: ["healthcare.pharmacy", "commercial.health_and_beauty.pharmacy"],
  vet: ["pet.veterinary"],
  tuition: ["education.language_school", "education.driving_school", "education.music_school"], // no generic tuition code
  school: ["education.school", "education.college"],
  car: ["service.vehicle.repair.car"], // no documented car-dealer code
  clothing: ["commercial.clothing"],
  furniture: ["commercial.furniture_and_interior"],
  electronics: ["commercial.elektronics"], // sic: Geoapify's spelling
  jewellery: ["commercial.jewelry"],
  travel: ["service.travel_agency", "office.travel_agent"],
  events: ["activity.events_venue", "tourism.sights.conference_centre"],
  construction: ["office.architect"], // no construction-company code
  photographer: ["service.photographer"],
  florist: ["commercial.florist"],
  it: ["office.it"],
  supermarket: ["commercial.supermarket", "commercial.convenience"],
  hardware: ["commercial.houseware_and_hardware.hardware_and_tools", "commercial.houseware_and_hardware.doityourself", "commercial.houseware_and_hardware.building_materials"],
  optician: ["commercial.health_and_beauty.optician"],
  bookshop: ["commercial.books", "commercial.stationery"],
  gift: ["commercial.gift_and_souvenir"],
  pet_shop: ["pet.shop", "commercial.pet"],
  car_rental: ["rental.car"],
  printing: [], // no printing or copy-shop code
  interior: [], // only commercial.furniture_and_interior, which is the furniture category
  laundry: ["service.cleaning.laundry", "service.cleaning.dry_cleaning"],
  tailor: ["service.tailor"],
  ayurveda: ["commercial.health_and_beauty.herbalist"], // no ayurveda or alternative-medicine code
  wedding: ["commercial.wedding"],
  bike: ["commercial.outdoor_and_sport.bicycle"], // no motorbike-shop code
};

/** Broad parents used for keyword-only searches (Geoapify requires categories). */
const KEYWORD_CATEGORIES = ["catering", "commercial", "service", "office", "healthcare", "education", "accommodation", "sport", "activity"];

const FeatureSchema = z.object({
  properties: z
    .object({
      place_id: z.string(),
      name: text.optional(),
      lat: z.number(),
      lon: z.number(),
      formatted: text.optional(),
      address_line1: text.optional(),
      address_line2: text.optional(),
      city: text.optional(),
      country: z.string().optional(),
      country_code: z.string().optional(),
      categories: z.array(z.string()).default([]),
      website: text.optional(),
      opening_hours: text.optional(),
      contact: z.object({ phone: text.optional(), email: z.string().optional() }).partial().optional(),
      datasource: z.object({ raw: z.record(z.string(), z.unknown()).optional() }).partial().optional(),
    })
    .passthrough(),
});
const ResponseSchema = z.object({ features: lenientArray(FeatureSchema) });
export type GeoapifyFeature = z.infer<typeof FeatureSchema>;

export type GeoapifyDeps = { fetch?: typeof fetch; apiKey: string };

export function creditsFor(results: number): number {
  return Math.max(1, Math.ceil(results / 20));
}

function categoryFromCodes(codes: string[], preferred: CategoryKey[]): CategoryKey | null {
  const keys = [...preferred, ...(Object.keys(GEOAPIFY_CATEGORIES) as CategoryKey[])];
  for (const k of keys) {
    if (GEOAPIFY_CATEGORIES[k].some((c) => codes.some((code) => code === c || code.startsWith(`${c}.`)))) return k;
  }
  return null;
}

export function geoapifyFeatureToBusiness(
  f: GeoapifyFeature,
  ctx: { categories: CategoryKey[]; countryCode: string | null; city: string | null; country: string | null },
): NormalizedBusiness | null {
  const p = f.properties;
  const name = p.name?.trim();
  if (!name) return null;
  const countryCode = p.country_code?.length === 2 ? p.country_code.toUpperCase() : ctx.countryCode;

  // Geoapify passes through the original OSM tags in datasource.raw: reuse the OSM parser for them.
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.datasource?.raw ?? {})) {
    if (typeof v === "string" || typeof v === "number") tags[k] = String(v);
  }
  tags.name = name;
  const base = elementToBusiness({ type: "node", id: 0, lat: p.lat, lon: p.lon, tags }, { ...ctx, countryCode });
  if (!base) return null;

  const key = categoryFromCodes(p.categories, ctx.categories) ?? (base.categoryKey !== "other" ? (base.categoryKey as CategoryKey) : null);
  const email = p.contact?.email?.trim().toLowerCase();
  const emails = [...base.emails];
  if (email && isPlausibleEmail(email) && !emails.some((e) => e.value === email)) emails.push({ value: email, status: "unknown", source: "geoapify" });

  return {
    ...base,
    category: key ? getCategory(key)!.label : base.category,
    categoryKey: key ?? base.categoryKey,
    address: p.formatted ?? ([p.address_line1, p.address_line2].filter(Boolean).join(", ") || base.address),
    city: p.city ?? base.city,
    country: p.country ?? base.country,
    countryCode,
    phones: [...new Set([...base.phones, ...normalizePhones([p.contact?.phone], countryCode)])],
    emails,
    website: base.website ?? normalizeWebsite(p.website),
    openingHours: base.openingHours ?? p.opening_hours ?? null,
    sources: [{ provider: "geoapify", providerId: p.place_id }],
  };
}

export async function searchGeoapify(input: ProviderSearchInput, cb: ProviderCallbacks, deps: GeoapifyDeps): Promise<NormalizedBusiness[]> {
  const kw = input.keyword.trim();
  // Same semantics as the Overpass adapter: categories, plus (union) places whose name matches the keyword.
  const jobs: Array<{ codes: string[]; name?: string }> = [];
  // Some categories have no Geoapify code; an empty `categories` parameter is an API error.
  const codes = [...new Set(input.categories.flatMap((k) => GEOAPIFY_CATEGORIES[k] ?? []))];
  if (codes.length) jobs.push({ codes });
  if (kw) jobs.push({ codes: KEYWORD_CATEGORIES, name: kw });
  let credits = input.budget ?? Infinity;
  if (credits < 1) throw new ProviderError("Geoapify daily credit limit reached (see Settings)");

  const seen = new Map<string, NormalizedBusiness>();
  for (const job of jobs) {
    for (let offset = 0; offset < MAX_RESULTS; offset += PAGE_LIMIT) {
      const limit = Math.min(PAGE_LIMIT, Number.isFinite(credits) ? Math.floor(credits) * 20 : PAGE_LIMIT);
      if (limit < 1) {
        cb.onProgress?.("credit limit reached, stopping");
        return [...seen.values()];
      }
      if (offset > 0) cb.onProgress?.(`page ${offset / PAGE_LIMIT + 1}`);
      const params = new URLSearchParams({
        categories: job.codes.join(","),
        filter: `circle:${input.lon},${input.lat},${Math.round(input.radiusKm * 1000)}`,
        bias: `proximity:${input.lon},${input.lat}`,
        conditions: "named",
        limit: String(limit),
        offset: String(offset),
        lang: "en",
        ...(job.name ? { name: job.name } : {}),
      });
      const res = await fetchWithTimeout(`${GEOAPIFY_PLACES_URL}?${params}&apiKey=${encodeURIComponent(deps.apiKey)}`, { signal: cb.signal, timeoutMs: 20_000 }, deps.fetch);
      if (!res.ok) {
        cb.onRequest?.(1);
        throw await providerHttpError("Geoapify", res);
      }
      const data = ResponseSchema.parse(await res.json());
      const used = creditsFor(data.features.total);
      credits -= used;
      cb.onRequest?.(used);

      const batch: NormalizedBusiness[] = [];
      for (const f of data.features.items) {
        if (seen.has(f.properties.place_id)) continue;
        const b = geoapifyFeatureToBusiness(f, input);
        if (!b) continue;
        if (haversineKm({ lat: f.properties.lat, lon: f.properties.lon }, { lat: input.lat, lon: input.lon }) > input.radiusKm) continue;
        seen.set(f.properties.place_id, b);
        batch.push(b);
      }
      if (batch.length) cb.onBatch?.(batch);
      if (data.features.total < limit) break;
    }
  }
  return [...seen.values()];
}
