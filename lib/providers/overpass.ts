import { z } from "zod";
import { CATEGORIES, getCategory, type CategoryKey } from "@/lib/categories";
import { haversineKm, kmToDeg } from "@/lib/geo";
import { fetchWithTimeout, Mutex, sleep as defaultSleep } from "@/lib/http";
import { normalizePhones } from "@/lib/phone";
import { isPlausibleEmail, normalizeWebsite, socialUrl } from "@/lib/url";
import type { NormalizedBusiness } from "@/types/business";
import type { ProviderCallbacks, ProviderSearchInput, RetryInfo } from "./types";

export type { ProviderCallbacks, ProviderSearchInput, RetryInfo };

export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const MAX_ATTEMPTS_PER_ENDPOINT = 4;
const BASE_DELAY_MS = 1000;
/** Total time for one query across all endpoints, so the fallback still fits in the 60 s search route. */
const DEFAULT_BUDGET_MS = 45_000;
const REQUEST_TIMEOUT_MS = 30_000;
const TILE_KM = 20;
const SINGLE_QUERY_MAX_RADIUS_KM = 10;

// ───────────────────────── response schema ─────────────────────────

const ElementSchema = z.object({
  type: z.enum(["node", "way", "relation"]),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.string()).optional(),
});
const OverpassResponseSchema = z.object({
  elements: z.array(ElementSchema),
  remark: z.string().optional(),
});
export type OverpassElement = z.infer<typeof ElementSchema>;
export type OverpassResponse = z.infer<typeof OverpassResponseSchema>;

// ───────────────────────── errors ─────────────────────────

class RetryableError extends Error {
  constructor(
    message: string,
    public retryAfterMs?: number,
  ) {
    super(message);
  }
}
export class OverpassQueryError extends Error {}
export class OverpassUnavailableError extends Error {}

// ───────────────────────── request with retries ─────────────────────────


export type OverpassDeps = {
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  endpoints?: string[];
  userAgent?: string;
  now?: () => number;
  budgetMs?: number;
};

type State = { preferred: number; mutex: Mutex };
const g = globalThis as unknown as { __overpassState?: State };
const state: State = (g.__overpassState ??= { preferred: 0, mutex: new Mutex() });

/** Exponential backoff with jitter: 1 s, 2 s, 4 s, 8 s (+0–30 %). */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const base = BASE_DELAY_MS * 2 ** (attempt - 1);
  return Math.round(base + base * 0.3 * random());
}

/**
 * POSTs one Overpass QL query. Retries 429/502/503/504 and network errors up to
 * 4 times per endpoint with backoff, then rotates to the next endpoint. A timeout
 * means the server is overloaded, so it rotates straight away. Gives up when the
 * time budget runs out. Remembers the last healthy endpoint for the next call.
 */
export async function overpassRequest(
  query: string,
  opts: { signal?: AbortSignal; onRetry?: (info: RetryInfo) => void; deps?: OverpassDeps } = {},
): Promise<OverpassResponse> {
  const { signal, onRetry, deps = {} } = opts;
  const endpoints = deps.endpoints ?? OVERPASS_ENDPOINTS;
  const sleep = deps.sleep ?? defaultSleep;
  const random = deps.random ?? Math.random;
  const start = deps.endpoints ? 0 : state.preferred % endpoints.length;
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? DEFAULT_BUDGET_MS);
  let lastError: unknown;

  outer: for (let e = 0; e < endpoints.length; e++) {
    const idx = (start + e) % endpoints.length;
    const endpoint = endpoints[idx];
    for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_ENDPOINT; attempt++) {
      const remaining = deadline - now();
      if (remaining < 2_000) break outer;
      try {
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: "POST",
            body: new URLSearchParams({ data: query }).toString(),
            headers: {
              "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
              Accept: "application/json",
              ...(deps.userAgent ? { "User-Agent": deps.userAgent } : {}),
            },
            signal,
            timeoutMs: Math.min(REQUEST_TIMEOUT_MS, remaining),
          },
          deps.fetch,
        );
        if (res.ok) {
          const json = OverpassResponseSchema.parse(await res.json());
          if (json.remark && /timed out|out of memory|too busy/i.test(json.remark)) {
            throw new RetryableError(`Server busy (${json.remark.slice(0, 80)})`);
          }
          if (!deps.endpoints) state.preferred = idx;
          return json;
        }
        if (RETRY_STATUSES.has(res.status)) {
          const ra = Number(res.headers.get("retry-after"));
          throw new RetryableError(`HTTP ${res.status}`, Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 15_000) : undefined);
        }
        const text = await res.text().catch(() => "");
        throw new OverpassQueryError(`Overpass rejected the query (HTTP ${res.status}) ${text.slice(0, 160)}`);
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err instanceof OverpassQueryError || err instanceof z.ZodError) throw err;
        lastError = err;
        const reason = err instanceof Error ? err.message : String(err);
        const timedOut = (err instanceof Error && err.name === "TimeoutError") || /timed out/i.test(reason);
        const lastAttempt = attempt === MAX_ATTEMPTS_PER_ENDPOINT || timedOut;
        const lastEndpoint = e === endpoints.length - 1;
        if (lastAttempt && lastEndpoint) break;
        const waitMs = lastAttempt
          ? 500
          : Math.max(backoffMs(attempt, random), err instanceof RetryableError && err.retryAfterMs ? err.retryAfterMs : 0);
        onRetry?.({ endpoint, attempt, waitMs, reason, switching: lastAttempt });
        await sleep(waitMs, signal);
        if (lastAttempt) break;
      }
    }
  }
  throw new OverpassUnavailableError(
    `The OpenStreetMap servers are overloaded right now (${lastError instanceof Error ? lastError.message : "unknown error"}). Try again in a minute, or enable Geoapify as a fallback.`,
  );
}

// ───────────────────────── query building ─────────────────────────

export type Area = { kind: "around"; lat: number; lon: number; radiusM: number } | { kind: "bbox"; s: number; w: number; n: number; e: number };

function areaFilter(a: Area): string {
  return a.kind === "around"
    ? `(around:${Math.round(a.radiusM)},${a.lat.toFixed(6)},${a.lon.toFixed(6)})`
    : `(${a.s.toFixed(6)},${a.w.toFixed(6)},${a.n.toFixed(6)},${a.e.toFixed(6)})`;
}

/** Keeps letters, digits, spaces and a few safe symbols — nothing that can break Overpass QL. */
export function sanitizeKeyword(kw: string): string {
  return kw.normalize("NFC").replace(/[^\p{L}\p{N} &\-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export function buildQuery(opts: { area: Area; tags: ReadonlyArray<readonly [string, string]>; keyword?: string; limit?: number }): string {
  const area = areaFilter(opts.area);
  const kw = opts.keyword ? sanitizeKeyword(opts.keyword) : "";
  const lines = opts.tags.map(([k, v]) => `  nwr["${k}"="${v}"]["name"]${area};`);
  if (kw) lines.push(`  nwr["name"~"${kw}",i]${area};`);
  return `[out:json][timeout:25];\n(\n${lines.join("\n")}\n);\nout center tags ${opts.limit ?? 500};`;
}

/** Splits a large circle into ~20 km bbox tiles (only tiles that touch the circle). */
export function tilesFor(lat: number, lon: number, radiusKm: number): Area[] {
  if (radiusKm <= SINGLE_QUERY_MAX_RADIUS_KM) return [{ kind: "around", lat, lon, radiusM: radiusKm * 1000 }];
  const n = Math.ceil((radiusKm * 2) / TILE_KM);
  const dLat = kmToDeg(radiusKm);
  const dLon = dLat / Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const s0 = lat - dLat;
  const w0 = lon - dLon;
  const stepLat = (2 * dLat) / n;
  const stepLon = (2 * dLon) / n;
  const tiles: Area[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const s = s0 + i * stepLat;
      const w = w0 + j * stepLon;
      const t = { kind: "bbox" as const, s, w, n: s + stepLat, e: w + stepLon };
      // nearest point of the tile to the centre
      const nearLat = Math.min(Math.max(lat, t.s), t.n);
      const nearLon = Math.min(Math.max(lon, t.w), t.e);
      if (haversineKm({ lat, lon }, { lat: nearLat, lon: nearLon }) <= radiusKm) tiles.push(t);
    }
  }
  return tiles;
}

// ───────────────────────── element → business ─────────────────────────

function matchCategory(tags: Record<string, string>, preferred: CategoryKey[]): CategoryKey | null {
  const ordered = [...preferred.map((k) => getCategory(k)!).filter(Boolean), ...CATEGORIES];
  for (const c of ordered) if (c.osm.some(([k, v]) => tags[k] === v)) return c.key;
  return null;
}

function addressOf(t: Record<string, string>): string | null {
  const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
  const parts = [t["addr:unit"], street || t["addr:place"], t["addr:suburb"], t["addr:city"]].filter(Boolean);
  return parts.length ? parts.join(", ") : (t["addr:full"] ?? null);
}

export function elementToBusiness(
  el: OverpassElement,
  ctx: { categories: CategoryKey[]; countryCode: string | null; city: string | null; country: string | null },
): NormalizedBusiness | null {
  const t = el.tags ?? {};
  const name = t.name?.trim();
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (!name || lat === undefined || lon === undefined) return null;

  const countryCode = (t["addr:country"]?.length === 2 ? t["addr:country"].toUpperCase() : null) ?? ctx.countryCode;
  const categoryKey = matchCategory(t, ctx.categories);
  const fallbackLabel = (t.shop ?? t.amenity ?? t.office ?? t.tourism ?? t.leisure ?? t.craft ?? "business").replace(/_/g, " ");

  const emails = [t.email, t["contact:email"]]
    .flatMap((v) => (v ? v.split(/[;,\s]+/) : []))
    .map((v) => v.trim().toLowerCase())
    .filter(isPlausibleEmail);

  const whatsapp = normalizePhones([t["contact:whatsapp"], t.whatsapp], countryCode)[0];

  return {
    name,
    category: categoryKey ? getCategory(categoryKey)!.label : fallbackLabel.charAt(0).toUpperCase() + fallbackLabel.slice(1),
    categoryKey: categoryKey ?? "other",
    location: { type: "Point", coordinates: [lon, lat] },
    address: addressOf(t),
    city: t["addr:city"] ?? ctx.city,
    country: ctx.country,
    countryCode,
    phones: normalizePhones([t.phone, t["contact:phone"], t["contact:mobile"], t.mobile], countryCode),
    emails: [...new Set(emails)].map((value) => ({ value, status: "unknown" as const, source: "osm" })),
    website: normalizeWebsite(t.website ?? t["contact:website"] ?? t.url),
    socials: {
      ...(socialUrl("facebook", t["contact:facebook"] ?? t.facebook) ? { facebook: socialUrl("facebook", t["contact:facebook"] ?? t.facebook)! } : {}),
      ...(socialUrl("instagram", t["contact:instagram"] ?? t.instagram) ? { instagram: socialUrl("instagram", t["contact:instagram"] ?? t.instagram)! } : {}),
      ...(whatsapp ? { whatsapp } : {}),
    },
    openingHours: t.opening_hours ?? null,
    rating: null,
    reviewCount: null,
    googleMapsUri: null,
    sources: [{ provider: "osm", providerId: `${el.type}/${el.id}` }],
  };
}

// ───────────────────────── adapter ─────────────────────────

export async function searchOverpass(input: ProviderSearchInput, cb: ProviderCallbacks = {}, deps: OverpassDeps = {}): Promise<NormalizedBusiness[]> {
  const tiles = tilesFor(input.lat, input.lon, input.radiusKm);
  const tagGroups: Array<ReadonlyArray<readonly [string, string]>> = [];
  if (input.categories.length) {
    // Small searches: one query per group of 3 categories. Tiled searches: one query per tile.
    const groupSize = tiles.length > 1 ? input.categories.length : 3;
    for (let i = 0; i < input.categories.length; i += groupSize) {
      tagGroups.push(input.categories.slice(i, i + groupSize).flatMap((k) => getCategory(k)?.osm ?? []));
    }
  } else {
    tagGroups.push([]);
  }

  const seen = new Map<string, NormalizedBusiness>();
  const total = tiles.length * tagGroups.length;
  let done = 0;
  for (const tile of tiles) {
    for (const [gi, tags] of tagGroups.entries()) {
      const query = buildQuery({ area: tile, tags, keyword: gi === 0 ? input.keyword : undefined, limit: tiles.length > 1 ? 800 : 500 });
      if (total > 1) cb.onProgress?.(`query ${done + 1}/${total}`);
      const res = await state.mutex.run(() => {
        cb.onRequest?.();
        return overpassRequest(query, { signal: cb.signal, onRetry: cb.onRetry, deps });
      });
      done++;
      const batch: NormalizedBusiness[] = [];
      for (const el of res.elements) {
        const b = elementToBusiness(el, input);
        if (!b) continue;
        const [lon, lat] = b.location.coordinates;
        if (haversineKm({ lat, lon }, { lat: input.lat, lon: input.lon }) > input.radiusKm) continue;
        const id = b.sources[0].providerId;
        if (seen.has(id)) continue;
        seen.set(id, b);
        batch.push(b);
      }
      if (batch.length) cb.onBatch?.(batch);
    }
  }
  return [...seen.values()];
}
