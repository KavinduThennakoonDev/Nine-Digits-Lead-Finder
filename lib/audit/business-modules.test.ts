import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AuditContext, PageRecord } from "./context";
import type { AuditBusiness } from "./business";
import { extractPageFacts } from "./page-facts";
import { googleProfile, napCheck } from "./modules/google-profile";
import { reviewSites, countPastedReviews } from "./modules/review-sites";
import { presence } from "./modules/presence";
import { domainTrust } from "./modules/domain-trust";
import { competitors } from "./modules/competitors";
import { isSamePlace, probeGoogleProfile } from "./probes/google-profile";
import { parseDmarc, parseRdap, parseSpf, registrableDomain, type DomainProbe } from "./probes/domain";
import { pickCompetitors, probeCompetitors, type CompetitorCandidate } from "./probes/competitors";
import { getGooglePlaceDetails } from "@/lib/providers/google";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");
const json = (name: string) => JSON.parse(fixture(name)) as unknown;
const GOOD = fixture("good-page.html");
const BAD = fixture("bad-page.html");
const NOW = new Date("2026-12-01T00:00:00Z");
const SITE = "https://www.lotus-bakehouse.example/";

function record(url: string, body: string): PageRecord {
  const facts = extractPageFacts({ url, body, headers: {} }, "LK").facts;
  return { url, finalUrl: url, status: 200, contentType: "text/html", headers: {}, redirects: [], elapsedMs: 10, bytes: body.length, truncated: false, depth: 0, facts, error: null };
}

const BUSINESS: AuditBusiness = {
  id: "b1",
  name: "Lotus Bakehouse",
  categoryKey: "bakery",
  category: "Bakery",
  address: null,
  city: "Kandy",
  countryCode: "LK",
  lat: 7.2936,
  lon: 80.6413,
  phones: [],
  emails: [],
  website: SITE,
  socials: {},
  rating: null,
  reviewCount: null,
  googlePlaceId: null,
};

function ctx(over: Partial<AuditContext> = {}, pages: PageRecord[] = [record(SITE, GOOD)]): AuditContext {
  const origin = pages.length ? new URL(pages[0].finalUrl).origin : "https://x.example";
  return {
    now: NOW,
    startUrl: pages.length ? pages[0].url : null,
    crawl: pages.length
      ? { state: { startUrl: pages[0].url, origin, hosts: [new URL(origin).hostname], pagesDone: pages.length, skippedByRobots: 0, robots: "allow-all", robotsStatus: 200, sitemaps: [], error: null, done: true }, pages }
      : null,
    links: null,
    tls: null,
    technical: null,
    psi: null,
    business: BUSINESS,
    google: null,
    domain: null,
    competitors: null,
    pastedReviews: null,
    ...over,
  };
}

const ids = (r: { findings: Array<{ id: string }> }) => r.findings.map((f) => f.id);
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function details() {
  const f = vi.fn(async () => respond(json("places-details.json")));
  return getGooglePlaceDetails("ChIJLotusBakehouseKandy01", { apiKey: "k", fetch: f as unknown as typeof fetch });
}

describe("Google Place Details", () => {
  it("parses the listing and never keeps reviewer names", async () => {
    const d = await details();
    expect(d).toMatchObject({ name: "Lotus Bakehouse", rating: 3.8, reviewCount: 12, photoCount: 2, status: "OPERATIONAL", phone: "+94 81 222 3333" });
    expect(d.hours).toHaveLength(2);
    expect(d.reviews).toHaveLength(2); // the review without text is dropped
    expect(JSON.stringify(d)).not.toContain("Should Not Be Stored");
  });

  it("rejects an invalid place id without calling Google", async () => {
    const f = vi.fn();
    await expect(getGooglePlaceDetails("../x", { apiKey: "k", fetch: f as unknown as typeof fetch })).rejects.toThrow(/Invalid/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("finding the Google listing", () => {
  it("matches the same business by name and distance", () => {
    expect(isSamePlace(BUSINESS, { name: "Lotus Bake House Kandy", lat: 7.2937, lon: 80.6414 })).toBe(false); // "bake house" ≠ "bakehouse"
    expect(isSamePlace(BUSINESS, { name: "Lotus Bakehouse Kandy", lat: 7.2937, lon: 80.6414 })).toBe(true);
    expect(isSamePlace(BUSINESS, { name: "Lotus Bakehouse", lat: 6.9271, lon: 79.8612 })).toBe(false); // Colombo branch, 90 km away
    expect(isSamePlace({ ...BUSINESS, lat: null, lon: null }, { name: "Lotus Bakehouse", lat: 6.9, lon: 79.8 })).toBe(true);
    expect(isSamePlace(BUSINESS, { name: "Kandy Sweets", lat: 7.2936, lon: 80.6413 })).toBe(false);
  });

  it("uses the known place id: one Details request, no search", async () => {
    const f = vi.fn(async () => respond(json("places-details.json")));
    const g = await probeGoogleProfile({ ...BUSINESS, googlePlaceId: "ChIJLotusBakehouseKandy01" }, { apiKey: "k", fetch: f as unknown as typeof fetch });
    expect(g).toMatchObject({ status: "found", how: "source", requests: { search: 0, details: 1 } });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("searches, skips the far-away namesake and reads details", async () => {
    const f = vi.fn(async (url: string | URL | Request) => respond(String(url).includes("searchText") ? json("places-find.json") : json("places-details.json")));
    const g = await probeGoogleProfile({ ...BUSINESS, name: "Lotus Bake House" }, { apiKey: "k", fetch: f as unknown as typeof fetch });
    expect(g).toMatchObject({ status: "found", how: "search", requests: { search: 1, details: 1 } });
    expect(String(f.mock.calls[1][0])).toContain("ChIJLotusBakehouseKandy01");
  });

  it("reports not found, missing key, budget and API errors", async () => {
    const empty = vi.fn(async () => respond({ places: [] }));
    expect((await probeGoogleProfile(BUSINESS, { apiKey: "k", fetch: empty as unknown as typeof fetch })).status).toBe("not_found");
    expect(await probeGoogleProfile(BUSINESS, { apiKey: undefined })).toMatchObject({ status: "skipped", requests: { search: 0, details: 0 } });
    const never = vi.fn();
    expect(await probeGoogleProfile(BUSINESS, { apiKey: "k", budget: 1, fetch: never as unknown as typeof fetch })).toMatchObject({ status: "skipped" });
    expect(never).not.toHaveBeenCalled();
    const denied = vi.fn(async () => respond({ error: { message: "API key not valid" } }, 403));
    expect((await probeGoogleProfile({ ...BUSINESS, googlePlaceId: "ChIJLotusBakehouseKandy01" }, { apiKey: "k", fetch: denied as unknown as typeof fetch })).status).toBe("error");
  });
});

describe("Google profile module", () => {
  it("flags rating, few reviews and photos, and checks NAP against the site", async () => {
    const d = await details();
    const c = ctx({ google: { status: "found", how: "source", details: d, error: null, requests: { search: 0, details: 1 } } });
    expect(napCheck(c)).toEqual({ name: true, address: true, phone: true });
    const r = googleProfile.analyze(c);
    expect(ids(r)).toEqual(expect.arrayContaining(["gbp-low-rating", "gbp-few-reviews", "gbp-few-photos"]));
    expect(ids(r)).not.toContain("nap-mismatch");
    expect(ids(r)).not.toContain("gbp-website-mismatch");
    expect(r.findings.find((f) => f.id === "gbp-low-rating")?.severity).toBe("medium");
    expect(r.raw).toMatchObject({ found: true, rating: 3.8, sampleAverage: 3.5 });
  });

  it("flags a different phone and website on the listing", async () => {
    const d = { ...(await details()), phone: "+94 81 999 0000", website: "https://facebook.com/lotus" };
    const r = googleProfile.analyze(ctx({ google: { status: "found", how: "source", details: d, error: null, requests: { search: 0, details: 1 } } }));
    expect(ids(r)).toEqual(expect.arrayContaining(["nap-mismatch", "gbp-website-mismatch"]));
    expect(r.findings.find((f) => f.id === "nap-mismatch")?.title).toContain("phone number");
  });

  it("missing profile is critical; skipped and errors don't score", () => {
    const r = googleProfile.analyze(ctx({ google: { status: "not_found", how: null, details: null, error: null, requests: { search: 1, details: 0 } } }));
    expect(ids(r)).toEqual(["gbp-missing"]);
    expect([r.score, r.status]).toEqual([0, "fail"]);
    expect(googleProfile.analyze(ctx()).status).toBe("skipped");
    expect(googleProfile.analyze(ctx({ google: { status: "error", how: null, details: null, error: "quota", requests: { search: 0, details: 1 } } })).skippedReason).toContain("quota");
  });
});

describe("review sites module", () => {
  it("counts pasted reviews, ignoring a CSV header", () => {
    expect(countPastedReviews(null)).toBe(0);
    expect(countPastedReviews("rating,text\n5,Great\n\n1,Bad\n")).toBe(2);
    expect(countPastedReviews("Lovely cakes\nFriendly staff")).toBe(2);
  });

  it("detects linked profiles and suggests review links", () => {
    const withLinks = reviewSites.analyze(ctx({ business: { ...BUSINESS, socials: { facebook: "https://facebook.com/lotus" } } }));
    expect((withLinks.raw as { profiles: Array<{ id: string }> }).profiles.map((p) => p.id)).toContain("facebook");
    expect(ids(withLinks)).not.toContain("no-review-links");
    const none = reviewSites.analyze(ctx({ pastedReviews: "Great\nOk" }));
    expect(ids(none)).toEqual(expect.arrayContaining(["no-review-links", "pasted-reviews"]));
    const hotel = reviewSites.analyze(ctx({ business: { ...BUSINESS, categoryKey: "hotel" } }));
    expect(ids(hotel)).toContain("no-travel-profiles");
  });
});

describe("presence module", () => {
  it("credits analytics, click-to-call, WhatsApp and the form on a good site", () => {
    const r = presence.analyze(ctx());
    for (const id of ["no-analytics", "no-click-to-call", "no-whatsapp", "no-contact-form", "no-website"]) expect(ids(r)).not.toContain(id);
    expect(ids(r)).toContain("no-social");
    expect(r.raw).toMatchObject({ tracking: { googleAnalytics: true }, contact: { form: true, clickToCall: true, whatsapp: true } });
  });

  it("flags a bare site and a business without a website", () => {
    const bad = presence.analyze(ctx({}, [record("https://shop.example/", BAD)]));
    expect(ids(bad)).toEqual(expect.arrayContaining(["no-analytics", "no-click-to-call", "no-whatsapp"]));
    const none = presence.analyze(ctx({ startUrl: null, business: { ...BUSINESS, website: null, emails: ["lotus@gmail.com"], socials: { facebook: "https://facebook.com/lotus" } } }, []));
    expect(ids(none)).toEqual(expect.arrayContaining(["no-website", "missing-main-social"]));
    expect(ids(none)).not.toContain("free-email-provider"); // only flagged when there is a domain to use
    expect(none.status).not.toBe("pass");
  });

  it("flags free email addresses when the business has a domain", () => {
    const r = presence.analyze(ctx({ business: { ...BUSINESS, emails: ["lotusbakehouse@gmail.com"] } }));
    expect(ids(r)).toContain("free-email-provider");
  });
});

describe("domain & email trust", () => {
  it("finds the registrable domain", () => {
    expect(registrableDomain("www.lotus.lk")).toBe("lotus.lk");
    expect(registrableDomain("shop.lotus.com.lk")).toBe("lotus.com.lk");
    expect(registrableDomain("blog.example.co.uk.")).toBe("example.co.uk");
    expect(registrableDomain("example.com")).toBe("example.com");
  });

  it("parses SPF, DMARC and RDAP", () => {
    expect(parseSpf([["v=spf1 include:_spf.google.com", " ~all"], ["google-site-verification=x"]])).toEqual(["v=spf1 include:_spf.google.com ~all"]);
    expect(parseDmarc([["v=DMARC1; p=quarantine; rua=mailto:d@x.lk"]])).toEqual({ record: "v=DMARC1; p=quarantine; rua=mailto:d@x.lk", policy: "quarantine" });
    expect(parseDmarc([["something else"]])).toEqual({ record: null, policy: null });
    expect(parseRdap(json("rdap-example.json"))).toEqual({ registeredAt: "1995-08-14T04:00:00Z", expiresAt: "2026-12-20T04:00:00Z", registrar: "RESERVED-Internet Assigned Numbers Authority" });
    expect(parseRdap(null)).toEqual({ registeredAt: null, expiresAt: null, registrar: null });
  });

  const domain = (over: Partial<DomainProbe> = {}): DomainProbe => ({
    domain: "lotus-bakehouse.example",
    mx: "valid_mx",
    spf: { records: ["v=spf1 include:_spf.google.com ~all"], error: null },
    dmarc: { record: "v=DMARC1; p=reject", policy: "reject", error: null },
    rdap: { available: true, registeredAt: "2015-01-01T00:00:00Z", expiresAt: "2028-01-01T00:00:00Z", registrar: "Reg", error: null },
    ...over,
  });

  it("passes a well-configured domain", () => {
    const r = domainTrust.analyze(ctx({ domain: domain() }));
    expect(r.findings).toHaveLength(0);
    expect(r.score).toBe(100);
    expect(r.raw).toMatchObject({ domainAgeYears: 11 });
  });

  it("flags missing email setup and an expiring domain", () => {
    const r = domainTrust.analyze(
      ctx({ domain: domain({ mx: "no_mx", spf: { records: [], error: null }, dmarc: { record: null, policy: null, error: null }, rdap: { available: true, registeredAt: null, expiresAt: "2026-12-20T04:00:00Z", registrar: null, error: null } }) }),
    );
    expect(ids(r)).toEqual(expect.arrayContaining(["no-mx", "spf-missing", "dmarc-missing", "domain-expiring"]));
    expect(r.score).toBeLessThan(60);
  });

  it("flags risky SPF and monitoring-only DMARC; DNS errors aren't findings", () => {
    const r = domainTrust.analyze(ctx({ domain: domain({ spf: { records: ["v=spf1 +all"], error: null }, dmarc: { record: "v=DMARC1; p=none", policy: "none", error: null } }) }));
    expect(ids(r)).toEqual(["spf-allow-all", "dmarc-none"]);
    const multi = domainTrust.analyze(ctx({ domain: domain({ spf: { records: ["v=spf1 a ~all", "v=spf1 mx ~all"], error: null }, dmarc: { record: null, policy: null, error: "timeout" } }) }));
    expect(ids(multi)).toEqual(["spf-multiple"]);
  });

  it("explains when registration dates aren't published (.lk)", () => {
    const r = domainTrust.analyze(ctx({ domain: domain({ rdap: { available: false, registeredAt: null, expiresAt: null, registrar: null, error: "Registration dates aren't published for .lk domains" } }) }));
    expect(r.raw).toMatchObject({ registrationInfo: "Registration dates aren't published for .lk domains", expiresAt: null });
    expect(domainTrust.analyze(ctx()).status).toBe("skipped");
  });
});

describe("competitor snapshot", () => {
  const near = (name: string, dLat: number, rating: number | null, reviewCount: number | null, website: string | null = null, id: string | null = name): CompetitorCandidate => ({
    id,
    name,
    lat: BUSINESS.lat! + dLat,
    lon: BUSINESS.lon!,
    rating,
    reviewCount,
    website,
  });

  it("picks the 3 most established nearby, excluding itself, duplicates and far ones", () => {
    const picked = pickCompetitors(BUSINESS, [
      near("Lotus Bakehouse", 0, 4.9, 999, null, "other-id"),
      near("Kandy Sweets", 0.01, 4.5, 300),
      near("Kandy Sweets", 0.012, 4.5, 300, null, "dup"),
      near("Hill Bakers", 0.02, 4.2, 80),
      near("No Rating Bakery", 0.001, null, null),
      near("Small Cakes", 0.005, 4.8, 10),
      near("Far Away Bakery", 0.5, 5, 5000),
    ]);
    expect(picked.map((p) => p.name)).toEqual(["Kandy Sweets", "Hill Bakers", "Small Cakes"]);
    expect(picked[0].distanceKm).toBeCloseTo(1.1, 1);
  });

  it("only searches Google when the database has fewer than 3, and runs PageSpeed for those with a site", async () => {
    const searchMore = vi.fn(async () => [near("Hill Bakers", 0.02, 4.2, 80, "https://hill.example/")]);
    const psi = vi.fn(async () => respond(json("psi-mobile.json")));
    const p = await probeCompetitors(BUSINESS, {
      findNearby: async () => [near("Kandy Sweets", 0.01, 4.5, 300), near("Small Cakes", 0.005, 4.8, 10)],
      searchMore,
      psiKey: "k",
      fetch: psi as unknown as typeof fetch,
    });
    expect(searchMore).toHaveBeenCalledTimes(1);
    expect(p.source).toBe("database+google");
    expect(p.competitors).toHaveLength(3);
    expect(psi).toHaveBeenCalledTimes(1);
    expect(p.competitors.find((c) => c.name === "Hill Bakers")?.psiMobile).toEqual(expect.any(Number));

    const full = vi.fn(async () => []);
    await probeCompetitors(BUSINESS, { findNearby: async () => [near("A", 0.01, 4, 1), near("B", 0.01, 4, 2), near("C", 0.01, 4, 3)], searchMore: full });
    expect(full).not.toHaveBeenCalled();
    expect((await probeCompetitors({ ...BUSINESS, lat: null }, { findNearby: async () => [] })).status).toBe("skipped");
  });

  it("compares the business with its competitors", async () => {
    const p = await probeCompetitors(BUSINESS, { findNearby: async () => [near("Kandy Sweets", 0.01, 4.5, 300, "https://ks.example/"), near("Hill Bakers", 0.02, 3.5, 5)] });
    const r = competitors.analyze(ctx({ competitors: p, business: { ...BUSINESS, rating: 4.0, reviewCount: 12 } }));
    expect(ids(r)).toEqual(expect.arrayContaining(["competitors-more-reviews", "competitors-better-rated"]));
    expect(r.findings.find((f) => f.id === "competitors-more-reviews")?.severity).toBe("low"); // 1 of 2
    // rating: lose, win; reviews: lose, win; website: tie, win → 4 of 6
    expect(r.score).toBe(67);
    expect(competitors.analyze(ctx()).status).toBe("skipped");
  });
});
