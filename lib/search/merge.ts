import { haversineKm } from "@/lib/geo";
import { hostOf, isSocialHost } from "@/lib/url";
import type { NormalizedBusiness, Provider } from "@/types/business";

/** Higher = more trusted for scalar fields (rating, address, name). */
const PROVIDER_PRIORITY: Record<Provider, number> = { manual: 5, google: 4, foursquare: 3, geoapify: 2, osm: 1 };

const NAME_DUP_KM = 0.1; // same (normalised) name within ~100 m
const CONTACT_DUP_KM = 2; // same phone/website within 2 km (chains share hotlines/sites)

const STOP_WORDS = /\b(the|pvt|private|ltd|limited|llc|inc|co|company|plc|gmbh|sdn|bhd|fze|est|and|&)\b/g;

export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`.]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(STOP_WORDS, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function namesMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.includes(short);
}

function priority(b: NormalizedBusiness): number {
  return Math.max(...b.sources.map((s) => PROVIDER_PRIORITY[s.provider] ?? 0));
}

function siteKey(b: NormalizedBusiness): string | null {
  const h = hostOf(b.website);
  return h && !isSocialHost(h) ? h : null;
}

function latLon(b: NormalizedBusiness) {
  return { lat: b.location.coordinates[1], lon: b.location.coordinates[0] };
}

function isDuplicate(a: NormalizedBusiness, b: NormalizedBusiness, an: string, bn: string): boolean {
  const km = haversineKm(latLon(a), latLon(b));
  if (km <= NAME_DUP_KM && namesMatch(an, bn)) return true;
  if (km > CONTACT_DUP_KM) return false;
  if (a.phones.some((p) => b.phones.includes(p))) return true;
  const sa = siteKey(a);
  return sa !== null && sa === siteKey(b);
}

/** Merges `b` into `a` (a has priority for scalar fields). */
function combine(a: NormalizedBusiness, b: NormalizedBusiness): NormalizedBusiness {
  const emails = [...a.emails];
  for (const e of b.emails) if (!emails.some((x) => x.value === e.value)) emails.push(e);
  const sources = [...a.sources];
  for (const s of b.sources) if (!sources.some((x) => x.provider === s.provider && x.providerId === s.providerId)) sources.push(s);
  return {
    ...a,
    categoryKey: a.categoryKey === "other" ? b.categoryKey : a.categoryKey,
    category: a.categoryKey === "other" ? b.category : a.category,
    address: a.address ?? b.address,
    city: a.city ?? b.city,
    country: a.country ?? b.country,
    countryCode: a.countryCode ?? b.countryCode,
    phones: [...new Set([...a.phones, ...b.phones])],
    emails,
    website: a.website ?? b.website,
    socials: { ...b.socials, ...a.socials },
    openingHours: a.openingHours ?? b.openingHours,
    rating: a.rating ?? b.rating,
    reviewCount: a.reviewCount ?? b.reviewCount,
    googleMapsUri: a.googleMapsUri ?? b.googleMapsUri,
    sources,
  };
}

/**
 * De-duplicates businesses across (and within) providers: same normalised
 * name within ~100 m, or a shared phone / website within 2 km. Keeps every
 * provider reference in `sources[]`. Uses a ~2 km grid so it's ~O(n).
 */
export function mergeBusinesses(input: NormalizedBusiness[]): NormalizedBusiness[] {
  const sorted = [...input].sort((x, y) => priority(y) - priority(x));
  const CELL = 0.02; // degrees (~2.2 km)
  const grid = new Map<string, number[]>();
  const out: NormalizedBusiness[] = [];
  const names: string[] = [];

  for (const b of sorted) {
    const { lat, lon } = latLon(b);
    const ci = Math.floor(lat / CELL);
    const cj = Math.floor(lon / CELL);
    const bn = normalizeName(b.name);
    let match = -1;
    outer: for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const idx of grid.get(`${ci + di}:${cj + dj}`) ?? []) {
          if (isDuplicate(out[idx], b, names[idx], bn)) {
            match = idx;
            break outer;
          }
        }
      }
    }
    if (match >= 0) {
      out[match] = combine(out[match], b);
    } else {
      const key = `${ci}:${cj}`;
      grid.set(key, [...(grid.get(key) ?? []), out.length]);
      out.push(b);
      names.push(bn);
    }
  }
  return out;
}

export type ExistingCandidate = Pick<NormalizedBusiness, "name" | "location" | "phones" | "website"> & { id: string };

/**
 * Matches freshly found businesses against records already in the database
 * (same rules as `mergeBusinesses`). Returns item index → existing record id.
 */
export function matchExisting(items: NormalizedBusiness[], existing: ExistingCandidate[]): Map<number, string> {
  const CELL = 0.02;
  const grid = new Map<string, number[]>();
  const names = existing.map((e) => normalizeName(e.name));
  existing.forEach((e, i) => {
    const key = `${Math.floor(e.location.coordinates[1] / CELL)}:${Math.floor(e.location.coordinates[0] / CELL)}`;
    grid.set(key, [...(grid.get(key) ?? []), i]);
  });
  const out = new Map<number, string>();
  items.forEach((b, bi) => {
    const { lat, lon } = latLon(b);
    const ci = Math.floor(lat / CELL);
    const cj = Math.floor(lon / CELL);
    const bn = normalizeName(b.name);
    let best: { id: string; km: number } | null = null;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const idx of grid.get(`${ci + di}:${cj + dj}`) ?? []) {
          const cand = existing[idx] as unknown as NormalizedBusiness;
          if (!isDuplicate(cand, b, names[idx], bn)) continue;
          const km = haversineKm(latLon(cand), { lat, lon });
          if (!best || km < best.km) best = { id: existing[idx].id, km };
        }
      }
    }
    if (best) out.set(bi, best.id);
  });
  return out;
}
