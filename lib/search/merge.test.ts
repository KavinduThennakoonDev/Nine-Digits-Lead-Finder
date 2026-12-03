import { describe, expect, it } from "vitest";
import type { NormalizedBusiness } from "@/types/business";
import { mergeBusinesses, normalizeName } from "./merge";

function biz(p: Partial<NormalizedBusiness> & { name: string; lat: number; lon: number; provider?: NormalizedBusiness["sources"][0]["provider"]; id?: string }): NormalizedBusiness {
  const { lat, lon, provider = "osm", id = Math.random().toString(36).slice(2), ...rest } = p;
  return {
    category: "Restaurants",
    categoryKey: "restaurant",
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
    sources: [{ provider, providerId: id }],
    ...rest,
  };
}

describe("normalizeName", () => {
  it("drops case, accents, punctuation and company suffixes", () => {
    expect(normalizeName("The Café Lotus (Pvt) Ltd.")).toBe("cafe lotus");
    expect(normalizeName("Ministry of Crab")).toBe("ministry of crab");
  });
});

describe("mergeBusinesses", () => {
  it("merges the same name within ~100 m and keeps both sources", () => {
    const out = mergeBusinesses([
      biz({ name: "Lotus Cafe", lat: 6.9271, lon: 79.8612, provider: "osm", id: "node/1", phones: ["+94112000001"] }),
      biz({ name: "Lotus Café (Pvt) Ltd", lat: 6.9276, lon: 79.8614, provider: "google", id: "g1", rating: 4.5, reviewCount: 120 }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].sources.map((s) => s.provider).sort()).toEqual(["google", "osm"]);
    expect(out[0].phones).toEqual(["+94112000001"]);
    expect(out[0].rating).toBe(4.5);
    expect(out[0].name).toBe("Lotus Café (Pvt) Ltd"); // higher-priority provider wins scalar fields
  });

  it("does not merge the same name far apart (chain branches)", () => {
    const out = mergeBusinesses([
      biz({ name: "Pizza Hut", lat: 6.9271, lon: 79.8612 }),
      biz({ name: "Pizza Hut", lat: 6.95, lon: 79.87 }),
    ]);
    expect(out).toHaveLength(2);
  });

  it("merges by shared phone or website nearby even with different names", () => {
    const out = mergeBusinesses([
      biz({ name: "Galle Face Spa", lat: 6.92, lon: 79.85, phones: ["+94112000002"] }),
      biz({ name: "GF Wellness", lat: 6.925, lon: 79.852, phones: ["+94112000002"], provider: "geoapify" }),
      biz({ name: "Alpha Realty", lat: 6.9, lon: 79.86, website: "https://alpha.lk" }),
      biz({ name: "Alpha Real Estate Colombo", lat: 6.905, lon: 79.861, website: "https://www.alpha.lk/contact", provider: "geoapify" }),
    ]);
    expect(out).toHaveLength(2);
  });

  it("ignores shared social-media 'websites'", () => {
    const out = mergeBusinesses([
      biz({ name: "Shop One", lat: 6.9, lon: 79.86, website: "https://facebook.com/shopone" }),
      biz({ name: "Shop Two", lat: 6.901, lon: 79.861, website: "https://facebook.com/shoptwo" }),
    ]);
    expect(out).toHaveLength(2);
  });
});
