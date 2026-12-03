import { z } from "zod";
import { userAgent } from "@/lib/env";
import { fetchWithTimeout, Throttle } from "@/lib/http";
import { parseLatLon } from "@/lib/geo";
import { recordUsage } from "@/lib/usage";
import type { Place } from "@/lib/places-offline";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const PHOTON = "https://photon.komoot.io/api/";

/** Nominatim usage policy: max 1 request/second, identify the app. */
const nominatimThrottle = new Throttle(1100);

const NominatimSchema = z.array(
  z.object({
    place_id: z.coerce.string(),
    lat: z.coerce.number(),
    lon: z.coerce.number(),
    name: z.string().optional().nullable(),
    display_name: z.string(),
    address: z.record(z.string(), z.string()).optional(),
  }),
);

const PhotonSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z
        .object({
          osm_id: z.coerce.string().optional(),
          osm_type: z.string().optional(),
          name: z.string().optional(),
          city: z.string().optional(),
          county: z.string().optional(),
          state: z.string().optional(),
          country: z.string().optional(),
          countrycode: z.string().optional(),
          type: z.string().optional(),
        })
        .passthrough(),
    }),
  ),
});

function headers() {
  return { "User-Agent": userAgent(), "Accept-Language": "en", Accept: "application/json" };
}

export async function nominatimSearch(q: string, signal?: AbortSignal): Promise<Place[]> {
  return nominatimThrottle.run(async () => {
    const url = `${NOMINATIM}?${new URLSearchParams({ q, format: "jsonv2", limit: "5", addressdetails: "1" })}`;
    const res = await fetchWithTimeout(url, { headers: headers(), signal, timeoutMs: 8000 });
    void recordUsage("nominatim");
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const data = NominatimSchema.parse(await res.json());
    return data.map((d) => {
      const a = d.address ?? {};
      const label = d.name || a.city || a.town || a.village || d.display_name.split(",")[0];
      return {
        id: `nominatim:${d.place_id}`,
        label,
        detail: [a.state, a.country].filter(Boolean).join(" · ") || d.display_name,
        lat: d.lat,
        lon: d.lon,
        countryCode: a.country_code ? a.country_code.toUpperCase() : null,
      };
    });
  });
}

export async function photonSearch(q: string, signal?: AbortSignal, limit = 6): Promise<Place[]> {
  const url = `${PHOTON}?${new URLSearchParams({ q, limit: String(limit), lang: "en" })}`;
  const res = await fetchWithTimeout(url, { headers: headers(), signal, timeoutMs: 6000 });
  void recordUsage("photon");
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const data = PhotonSchema.parse(await res.json());
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const f of data.features) {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    const label = p.name ?? p.city ?? p.county ?? p.state;
    if (!label) continue;
    const detail = [p.city && p.city !== label ? p.city : null, p.state && p.state !== label ? p.state : null, p.country]
      .filter(Boolean)
      .join(" · ");
    const key = `${label}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({
      id: `photon:${p.osm_type ?? ""}${p.osm_id ?? `${lat},${lon}`}`,
      label,
      detail,
      lat,
      lon,
      countryCode: p.countrycode ? p.countrycode.toUpperCase() : null,
    });
  }
  return places;
}

/** City, "City, Country" or raw "lat,lon" → places. Nominatim first, Photon fallback. */
export async function geocode(q: string, signal?: AbortSignal): Promise<Place[]> {
  const coords = parseLatLon(q);
  if (coords) {
    return [{ id: `coords:${coords.lat},${coords.lon}`, label: `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`, detail: "Coordinates", ...coords, countryCode: null }];
  }
  try {
    const res = await nominatimSearch(q, signal);
    if (res.length) return res;
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    console.warn("[geocode] Nominatim failed, trying Photon:", (err as Error).message);
  }
  return photonSearch(q, signal, 5);
}
