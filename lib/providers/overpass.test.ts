import { describe, expect, it, vi } from "vitest";
import {
  backoffMs, buildQuery, elementToBusiness, OverpassQueryError, OverpassUnavailableError, overpassRequest,
  sanitizeKeyword, searchOverpass, tilesFor, type RetryInfo,
} from "./overpass";

const ok = (elements: unknown[] = []) =>
  new Response(JSON.stringify({ elements }), { status: 200, headers: { "Content-Type": "application/json" } });
const status = (code: number, headers: Record<string, string> = {}) => new Response("busy", { status: code, headers });

function deps(responses: Array<Response | Error>) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request) => {
    calls.push(String(url));
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  });
  const sleeps: number[] = [];
  return {
    calls,
    sleeps,
    deps: {
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async (ms: number) => void sleeps.push(ms),
      random: () => 0,
      endpoints: ["https://a.example/api", "https://b.example/api"],
    },
  };
}

describe("overpassRequest retry/backoff", () => {
  it("retries a 502 then succeeds on the same endpoint", async () => {
    const d = deps([status(502), ok([{ type: "node", id: 1, lat: 1, lon: 2, tags: { name: "X" } }])]);
    const retries: RetryInfo[] = [];
    const res = await overpassRequest("q", { deps: d.deps, onRetry: (r) => retries.push(r) });
    expect(res.elements).toHaveLength(1);
    expect(d.calls).toEqual(["https://a.example/api", "https://a.example/api"]);
    expect(d.sleeps).toEqual([1000]);
    expect(retries[0]).toMatchObject({ attempt: 1, waitMs: 1000, switching: false, reason: "HTTP 502" });
  });

  it("uses exponential backoff 1s, 2s, 4s, then switches endpoint", async () => {
    const d = deps([status(504), status(504), status(429), status(503), ok()]);
    const retries: RetryInfo[] = [];
    await overpassRequest("q", { deps: d.deps, onRetry: (r) => retries.push(r) });
    expect(d.sleeps).toEqual([1000, 2000, 4000, 500]);
    expect(retries.at(-1)?.switching).toBe(true);
    expect(d.calls.at(-1)).toBe("https://b.example/api");
  });

  it("retries network errors and treats busy remarks as retryable", async () => {
    const busy = new Response(JSON.stringify({ elements: [], remark: "runtime error: Query timed out" }), { status: 200 });
    const d = deps([new TypeError("fetch failed"), busy, ok()]);
    await overpassRequest("q", { deps: d.deps });
    expect(d.calls).toHaveLength(3);
  });

  it("honours Retry-After when it is longer than the backoff", async () => {
    const d = deps([status(429, { "Retry-After": "5" }), ok()]);
    await overpassRequest("q", { deps: d.deps });
    expect(d.sleeps).toEqual([5000]);
  });

  it("does not retry a 400 (bad query)", async () => {
    const d = deps([status(400)]);
    await expect(overpassRequest("q", { deps: d.deps })).rejects.toBeInstanceOf(OverpassQueryError);
    expect(d.calls).toHaveLength(1);
  });

  it("gives up with a friendly error after every endpoint fails", async () => {
    const d = deps(Array.from({ length: 8 }, () => status(502)));
    await expect(overpassRequest("q", { deps: d.deps })).rejects.toBeInstanceOf(OverpassUnavailableError);
    expect(d.calls).toHaveLength(8); // 4 attempts × 2 endpoints
  });

  it("switches server straight away when a request times out (overloaded server)", async () => {
    const d = deps([new DOMException("Timed out", "TimeoutError"), ok()]);
    const retries: RetryInfo[] = [];
    await overpassRequest("q", { deps: d.deps, onRetry: (r) => retries.push(r) });
    expect(d.calls).toEqual(["https://a.example/api", "https://b.example/api"]);
    expect(retries[0]).toMatchObject({ attempt: 1, switching: true });
  });

  it("gives up when the time budget runs out instead of trying every server", async () => {
    let t = 0;
    const d = deps(Array.from({ length: 8 }, () => status(502)));
    d.deps.sleep = async (ms: number) => void (t += ms);
    const fetchMock = d.deps.fetch;
    d.deps.fetch = (async (...args: Parameters<typeof fetch>) => {
      t += 10_000; // each request takes 10 s
      return fetchMock(...args);
    }) as typeof fetch;
    await expect(overpassRequest("q", { deps: { ...d.deps, now: () => t, budgetMs: 25_000 } })).rejects.toBeInstanceOf(OverpassUnavailableError);
    expect(d.calls).toHaveLength(3); // 10 s + 1 s + 10 s + 2 s = 23 s, then too little time left (vs 8 calls with no budget)
  });

  it("adds up to 30% jitter", () => {
    expect(backoffMs(1, () => 0)).toBe(1000);
    expect(backoffMs(3, () => 1)).toBe(5200);
  });
});

describe("query building", () => {
  it("builds a small around-query with name filters", () => {
    const q = buildQuery({ area: { kind: "around", lat: 6.9, lon: 79.8, radiusM: 2000 }, tags: [["amenity", "cafe"]], keyword: "lotus" });
    expect(q).toContain("[out:json][timeout:25]");
    expect(q).toContain('nwr["amenity"="cafe"]["name"](around:2000,6.900000,79.800000);');
    expect(q).toContain('nwr["name"~"lotus",i]');
    expect(q).toContain("out center tags 500;");
  });

  it("strips characters that could break Overpass QL", () => {
    expect(sanitizeKeyword('a"];out;(b')).toBe("a out b");
    expect(sanitizeKeyword("Café & Co")).toBe("Café & Co");
  });

  it("uses one query for ≤10 km and tiles for larger radii", () => {
    expect(tilesFor(6.9, 79.8, 10)).toHaveLength(1);
    const tiles = tilesFor(6.9, 79.8, 50);
    expect(tiles.length).toBeGreaterThan(9);
    expect(tiles.length).toBeLessThanOrEqual(25);
    expect(tiles.every((t) => t.kind === "bbox")).toBe(true);
  });
});

describe("element parsing", () => {
  const ctx = { categories: ["restaurant" as const], countryCode: "LK", city: "Colombo", country: "Sri Lanka" };

  it("maps OSM tags to a normalized business", () => {
    const b = elementToBusiness(
      {
        type: "way",
        id: 42,
        center: { lat: 6.91, lon: 79.85 },
        tags: {
          name: "Spice Garden",
          amenity: "restaurant",
          phone: "011 234 5678; +94 77 123 4567",
          "contact:email": "Hello@SpiceGarden.lk",
          website: "spicegarden.lk",
          "contact:facebook": "spicegardenlk",
          "addr:street": "Galle Road",
          "addr:housenumber": "12",
        },
      },
      ctx,
    )!;
    expect(b.categoryKey).toBe("restaurant");
    expect(b.phones).toEqual(["+94112345678", "+94771234567"]);
    expect(b.emails[0].value).toBe("hello@spicegarden.lk");
    expect(b.website).toBe("https://spicegarden.lk");
    expect(b.socials.facebook).toBe("https://www.facebook.com/spicegardenlk");
    expect(b.address).toBe("12 Galle Road");
    expect(b.location.coordinates).toEqual([79.85, 6.91]);
    expect(b.sources).toEqual([{ provider: "osm", providerId: "way/42" }]);
  });

  it("skips unnamed elements", () => {
    expect(elementToBusiness({ type: "node", id: 1, lat: 1, lon: 1, tags: { amenity: "cafe" } }, ctx)).toBeNull();
  });
});

describe("searchOverpass", () => {
  it("filters to the radius and de-duplicates across queries", async () => {
    const el = { type: "node", id: 7, lat: 6.9271, lon: 79.8612, tags: { name: "Near Cafe", amenity: "cafe" } };
    const far = { type: "node", id: 8, lat: 7.5, lon: 80.5, tags: { name: "Far Cafe", amenity: "cafe" } };
    const d = deps([ok([el, far]), ok([el])]);
    const batches: number[] = [];
    const res = await searchOverpass(
      { lat: 6.9271, lon: 79.8612, radiusKm: 2, categories: ["cafe", "bakery", "bar", "gym"], keyword: "", countryCode: "LK", city: null, country: null },
      { onBatch: (b) => batches.push(b.length) },
      d.deps,
    );
    expect(d.calls).toHaveLength(2); // 4 categories → groups of 3
    expect(res.map((b) => b.name)).toEqual(["Near Cafe"]);
    expect(batches).toEqual([1]);
  });
});
