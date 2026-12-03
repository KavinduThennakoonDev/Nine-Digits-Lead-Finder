import { describe, expect, it, vi } from "vitest";
import { GOOGLE_FIELD_MASK, searchGoogle } from "./google";
import { FSQ_API_VERSION, searchFoursquare } from "./foursquare";
import { creditsFor, GEOAPIFY_CATEGORIES, searchGeoapify } from "./geoapify";
import { textQueries } from "./text-queries";
import type { ProviderSearchInput } from "./types";
import { estimateGoogleCost } from "@/lib/search/cost";
import { matchExisting } from "@/lib/search/merge";
import type { NormalizedBusiness } from "@/types/business";

const input: ProviderSearchInput = {
  lat: 6.9271,
  lon: 79.8612,
  radiusKm: 5,
  categories: ["restaurant"],
  keyword: "",
  countryCode: "LK",
  city: "Colombo",
  country: "Sri Lanka",
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

describe("text queries + Google cost estimate", () => {
  it("builds one query per category, keyword prefixed", () => {
    expect(textQueries({ categories: ["cafe", "gym"], keyword: "vegan" }, "google").map((q) => q.text)).toEqual([
      "vegan cafes",
      "vegan gyms and fitness centres",
    ]);
    expect(textQueries({ categories: [], keyword: "sushi" }, "fsq")).toEqual([{ categoryKey: null, text: "sushi" }]);
  });

  it("estimates the worst case of 3 pages per query at $35 / 1000", () => {
    expect(estimateGoogleCost({ categories: ["cafe", "gym", "salon", "bar", "hotel"], keyword: "" })).toEqual({
      queries: 5,
      maxRequests: 15,
      maxUsd: 0.53,
    });
  });
});

describe("Google Places Text Search adapter", () => {
  const place = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    displayName: { text: `Place ${id}` },
    formattedAddress: "1 Galle Rd, Colombo",
    location: { latitude: 6.928, longitude: 79.862 },
    internationalPhoneNumber: "+94 11 234 5678",
    websiteUri: "https://example.com/",
    googleMapsUri: `https://maps.google.com/?cid=${id}`,
    rating: 4.6,
    userRatingCount: 120,
    businessStatus: "OPERATIONAL",
    ...extra,
  });

  it("sends the field mask, follows nextPageToken up to 3 pages and skips closed places", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ places: [place("a"), place("b", { businessStatus: "CLOSED_PERMANENTLY" })], nextPageToken: "t1" }))
      .mockResolvedValueOnce(json({ places: [place("c")], nextPageToken: "t2" }))
      .mockResolvedValueOnce(json({ places: [place("d"), place("far", { location: { latitude: 7.5, longitude: 80.5 } })], nextPageToken: "t3" }));
    const onRequest = vi.fn();
    const out = await searchGoogle(input, { onRequest }, { apiKey: "k", fetch });

    expect(out.map((b) => b.sources[0].providerId)).toEqual(["a", "c", "d"]);
    expect(fetch).toHaveBeenCalledTimes(3); // stops at 3 pages even with a token
    expect(onRequest).toHaveBeenCalledTimes(3);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(init.headers["X-Goog-FieldMask"]).toBe(GOOGLE_FIELD_MASK);
    expect(init.headers["X-Goog-Api-Key"]).toBe("k");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ textQuery: "restaurants", pageSize: 20, regionCode: "lk" });
    expect(body.locationBias.circle.radius).toBe(5000);
    expect(JSON.parse(fetch.mock.calls[1][1].body).pageToken).toBe("t1");

    const a = out[0];
    expect(a.phones).toEqual(["+94112345678"]);
    expect(a.rating).toBe(4.6);
    expect(a.reviewCount).toBe(120);
    expect(a.categoryKey).toBe("restaurant");
  });

  it("stops when the request budget runs out", async () => {
    const fetch = vi.fn().mockImplementation(async () => json({ places: [place("a")], nextPageToken: "t" }));
    await searchGoogle({ ...input, budget: 2 }, {}, { apiKey: "k", fetch });
    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(searchGoogle({ ...input, budget: 0 }, {}, { apiKey: "k", fetch })).rejects.toThrow(/limit reached/);
  });

  it("reports a rejected key clearly", async () => {
    const fetch = vi.fn().mockImplementation(async () => json({ error: { message: "API key not valid." } }, { status: 403 }));
    await expect(searchGoogle(input, {}, { apiKey: "bad", fetch })).rejects.toThrow("Google Places rejected the API key: API key not valid.");
  });
});

describe("Foursquare adapter", () => {
  const result = {
    fsq_place_id: "4b0",
    name: "Hoppers Hut",
    latitude: 6.93,
    longitude: 79.86,
    location: { formatted_address: "12 Duplication Rd, Colombo", locality: "Colombo", country: "LK" },
    tel: "+94112000999",
    email: "Hello@Hoppers.example",
    website: "hoppers.example",
    social_media: { facebook_id: "12345", instagram: "hoppershut" },
    rating: 8.4,
    stats: { total_ratings: 30 },
  };

  it("requests only Pro fields unless Rich details is on", async () => {
    const fetch = vi.fn().mockImplementation(async () => json({ results: [result] }));
    await searchFoursquare(input, {}, { apiKey: "fsq", fetch });
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://places-api.foursquare.com/places/search");
    expect(url.searchParams.get("fields")).not.toMatch(/rating|hours|stats/);
    expect(url.searchParams.get("ll")).toBe("6.9271,79.8612");
    expect(url.searchParams.get("radius")).toBe("5000");
    expect(fetch.mock.calls[0][1].headers).toMatchObject({ Authorization: "Bearer fsq", "X-Places-Api-Version": FSQ_API_VERSION });

    await searchFoursquare({ ...input, richDetails: true }, {}, { apiKey: "fsq", fetch });
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get("fields")).toMatch(/rating,stats,hours/);
  });

  it("maps contacts and socials, converts the 0–10 rating, skips closed places", async () => {
    const fetch = vi.fn().mockImplementation(async () => json({ results: [result, { ...result, fsq_place_id: "x", date_closed: "2024-01-01" }] }));
    const [b, ...rest] = await searchFoursquare(input, {}, { apiKey: "fsq", fetch });
    expect(rest).toHaveLength(0);
    expect(b).toMatchObject({
      phones: ["+94112000999"],
      emails: [{ value: "hello@hoppers.example", status: "unknown", source: "foursquare" }],
      website: "https://hoppers.example",
      socials: { facebook: "https://www.facebook.com/12345", instagram: "https://www.instagram.com/hoppershut" },
      rating: 4.2,
      reviewCount: 30,
      countryCode: "LK",
      sources: [{ provider: "foursquare", providerId: "4b0" }],
    });
  });
});

describe("Geoapify adapter", () => {
  const feature = (id: string, extra: Record<string, unknown> = {}) => ({
    type: "Feature",
    properties: {
      place_id: id,
      name: `Cafe ${id}`,
      lat: 6.928,
      lon: 79.862,
      formatted: "5 Flower Rd, Colombo, Sri Lanka",
      city: "Colombo",
      country: "Sri Lanka",
      country_code: "lk",
      categories: ["catering", "catering.cafe"],
      datasource: { raw: { phone: "011 200 0123", website: "cafe.example", "contact:instagram": "cafe_ig", osm_id: 42 } },
      ...extra,
    },
  });

  it("uses documented category codes and a circle filter, and counts credits per 20 places", async () => {
    const fetch = vi.fn().mockImplementation(async () => json({ features: [feature("p1")] }));
    const onRequest = vi.fn();
    const [b] = await searchGeoapify({ ...input, categories: ["cafe"] }, { onRequest }, { apiKey: "geo", fetch });
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.searchParams.get("categories")).toBe(GEOAPIFY_CATEGORIES.cafe.join(","));
    expect(url.searchParams.get("filter")).toBe("circle:79.8612,6.9271,5000");
    expect(url.searchParams.get("conditions")).toBe("named");
    expect(onRequest).toHaveBeenCalledWith(1);
    expect(creditsFor(115)).toBe(6);
    expect(b).toMatchObject({
      categoryKey: "cafe",
      countryCode: "LK",
      phones: ["+94112000123"],
      website: "https://cafe.example",
      socials: { instagram: "https://www.instagram.com/cafe_ig" },
      sources: [{ provider: "geoapify", providerId: "p1" }],
    });
  });

  it("limits the page size to the remaining credits", async () => {
    const fetch = vi.fn().mockImplementation(async () => json({ features: [] }));
    await searchGeoapify({ ...input, budget: 3 }, {}, { apiKey: "geo", fetch });
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("limit")).toBe("60");
  });

  it("keeps places with a numeric name and skips a malformed one instead of failing the response", async () => {
    const broken = { type: "Feature", properties: { place_id: "bad", lat: "not a number" } };
    const fetch = vi.fn().mockImplementation(async () => json({ features: [feature("p1"), feature("p2", { name: 7 }), broken] }));
    const onRequest = vi.fn();
    const res = await searchGeoapify({ ...input, categories: ["cafe"] }, { onRequest }, { apiKey: "geo", fetch });
    expect(res.map((b) => b.name)).toEqual(["Cafe p1", "7"]);
    expect(onRequest).toHaveBeenCalledWith(1);
  });
});

describe("matchExisting (database de-duplication)", () => {
  const nb = (name: string, lat: number, lon: number, extra: Partial<NormalizedBusiness> = {}): NormalizedBusiness => ({
    name,
    category: "Cafés",
    categoryKey: "cafe",
    location: { type: "Point", coordinates: [lon, lat] },
    address: null,
    city: null,
    country: null,
    countryCode: "LK",
    phones: [],
    emails: [],
    website: null,
    socials: {},
    openingHours: null,
    rating: null,
    reviewCount: null,
    googleMapsUri: null,
    sources: [{ provider: "google", providerId: name }],
    ...extra,
  });

  it("matches by name nearby or shared phone, not far-away namesakes", () => {
    const existing = [
      { id: "e1", name: "Café Kopi (Pvt) Ltd", location: nb("", 6.9, 79.85).location, phones: [], website: null },
      { id: "e2", name: "Other", location: nb("", 6.95, 79.87).location, phones: ["+94112000555"], website: null },
    ];
    const items = [
      nb("Cafe Kopi", 6.9003, 79.8502),
      nb("Different Name", 6.951, 79.871, { phones: ["+94112000555"] }),
      nb("Cafe Kopi", 7.3, 80.6),
    ];
    const m = matchExisting(items, existing);
    expect(m.get(0)).toBe("e1");
    expect(m.get(1)).toBe("e2");
    expect(m.has(2)).toBe(false);
  });
});
