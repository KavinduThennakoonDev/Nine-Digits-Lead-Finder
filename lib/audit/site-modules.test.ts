import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FetchedPage } from "@/lib/security/safe-fetch";
import { checkLinksStep, classify, startLinkCheck } from "@/lib/crawler/link-check";
import type { AuditContext, PageRecord } from "./context";
import { extractPageFacts } from "./page-facts";
import { onPageSeo } from "./modules/on-page-seo";
import { technicalSeo } from "./modules/technical-seo";
import { brokenLinks } from "./modules/broken-links";
import { security } from "./modules/security";
import { scoreFindings, finding } from "./modules/helpers";
import { parseCertDate, daysBetween, type TlsProbe } from "./probes/tls";
import { parseSitemap, type TechnicalProbe } from "./probes/technical";
import { gatherSiteContext } from "./run-local";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");
const GOOD = fixture("good-page.html");
const BAD = fixture("bad-page.html");
const NOW = new Date("2026-12-01T00:00:00Z");

function record(url: string, body: string | null, extra: Partial<PageRecord> = {}): PageRecord {
  const facts = body === null ? null : extractPageFacts({ url, body, headers: {} }).facts;
  return { url, finalUrl: url, status: 200, contentType: "text/html", headers: {}, redirects: [], elapsedMs: 10, bytes: body?.length ?? 0, truncated: false, depth: 0, facts, error: null, ...extra };
}

function ctxWith(pages: PageRecord[], over: Partial<AuditContext> = {}): AuditContext {
  const origin = new URL(pages[0].finalUrl).origin;
  return {
    now: NOW,
    startUrl: pages[0].url,
    crawl: { state: { startUrl: pages[0].url, origin, hosts: [new URL(origin).hostname], pagesDone: pages.length, skippedByRobots: 0, robots: "allow-all", robotsStatus: 200, sitemaps: [], error: null, done: true }, pages },
    links: null,
    tls: null,
    technical: null,
    psi: null,
    business: null,
    google: null,
    domain: null,
    competitors: null,
    pastedReviews: null,
    ...over,
  };
}

const ids = (r: { findings: Array<{ id: string }> }) => r.findings.map((f) => f.id);

describe("page facts", () => {
  it("reads SEO facts from a good page", () => {
    const { facts, links } = extractPageFacts({ url: "https://www.lotus-bakehouse.example/", body: GOOD, headers: {} });
    expect(facts.title).toBe("Wedding Cakes & Pastries in Kandy | Lotus Bakehouse");
    expect(facts.metaDescription?.length).toBeGreaterThan(70);
    expect(facts.h1).toEqual(["Fresh Cakes & Pastries in Kandy"]);
    expect(facts.headings).toEqual([1, 2, 3]);
    expect([facts.images, facts.imagesNoAltCount]).toEqual([2, 0]); // alt="" is fine
    expect(facts.canonical).toBe("https://www.lotus-bakehouse.example/");
    expect(facts.jsonLdTypes).toEqual(["Bakery", "WebSite"]);
    expect(facts.og).toEqual({ title: true, description: true, image: true });
    expect([facts.lang, facts.favicon, facts.noindex, facts.hasForm, facts.hasTelLink, facts.hasWhatsAppLink]).toEqual(["en", true, false, true, true, true]);
    expect(facts.generator).toBe("WordPress 6.6");
    expect(facts.wordCount).toBeGreaterThan(400);
    expect(links).toContain("https://www.lotus-bakehouse.example/contact"); // fragment dropped
    expect(links.some((l) => l.startsWith("tel:"))).toBe(false);
  });

  it("reads problems from a bad page, including X-Robots-Tag and mixed content", () => {
    const { facts } = extractPageFacts({ url: "https://shop.example/", body: BAD, headers: {} });
    expect([facts.title, facts.metaDescription, facts.lang, facts.canonical]).toEqual([null, null, null, null]);
    expect(facts.h1).toHaveLength(2);
    expect(facts.noindex).toBe(true);
    expect(facts.jsonLdInvalid).toBe(1);
    expect(facts.imagesNoAltCount).toBe(2);
    expect(facts.mixedContent).toEqual(["http://cdn.shop.example/a.jpg", "http://cdn.shop.example/old.js"]);
    expect(extractPageFacts({ url: "https://a.example/", body: "<html></html>", headers: { "x-robots-tag": "noindex" } }).facts.noindex).toBe(true);
  });
});

describe("on-page SEO module", () => {
  it("scores a well-built page highly", () => {
    const r = onPageSeo.analyze(ctxWith([record("https://www.lotus-bakehouse.example/", GOOD)]));
    expect(r.status).toBe("pass");
    expect(r.score).toBeGreaterThanOrEqual(90);
    expect(ids(r)).not.toContain("meta-description-missing");
    expect(ids(r)).not.toContain("structured-data-missing");
  });

  it("flags missing meta descriptions, titles, H1s, alt text, noindex and broken structured data", () => {
    const r = onPageSeo.analyze(ctxWith([record("https://shop.example/", BAD)]));
    expect(r.status).toBe("fail");
    expect(ids(r)).toEqual(
      expect.arrayContaining(["homepage-noindex", "title-missing", "meta-description-missing", "h1-multiple", "heading-order", "images-missing-alt", "structured-data-missing", "structured-data-invalid", "lang-missing", "favicon-missing"]),
    );
    // thin content only counts pages Google may show; this one is noindex
    expect(ids(r)).not.toContain("thin-content");
    expect(r.findings[0].severity).toBe("critical"); // sorted most severe first
    expect(r.findings.find((f) => f.id === "meta-description-missing")?.severity).toBe("high");
  });

  it("weights findings by the share of pages affected and finds duplicate titles", () => {
    const page = (path: string, desc: boolean) =>
      record(`https://www.lotus-bakehouse.example${path}`, desc ? GOOD : GOOD.replace(/<meta name="description"[^>]*>/, ""));
    const mostlyOk = onPageSeo.analyze(ctxWith([page("/", true), page("/a", true), page("/b", true), page("/c", false)]));
    const allMissing = onPageSeo.analyze(ctxWith([page("/", false), page("/a", false), page("/b", false), page("/c", false)]));
    expect(mostlyOk.findings.find((f) => f.id === "meta-description-missing")?.title).toContain("1 page (25%)");
    expect(allMissing.raw.missingMetaDescriptionPct).toBe(100);
    expect(allMissing.score!).toBeLessThan(mostlyOk.score!);
    expect(ids(mostlyOk)).toContain("title-duplicate");
  });

  it("skips with a reason when there is no website or it was unreachable", () => {
    const none = onPageSeo.analyze({ now: NOW, startUrl: null, crawl: null, links: null, tls: null, technical: null, psi: null, business: null, google: null, domain: null, competitors: null, pastedReviews: null });
    expect([none.status, none.skippedReason]).toEqual(["skipped", "The business has no website to check."]);
    const c = ctxWith([record("https://down.example/", null, { status: 0, error: "ENOTFOUND" })]);
    c.crawl!.state.error = "Unreachable: ENOTFOUND";
    expect(onPageSeo.analyze(c).skippedReason).toContain("Unreachable");
  });
});

const tech = (over: Partial<TechnicalProbe> = {}): TechnicalProbe => ({
  robots: { status: 200, sitemapsListed: ["https://shop.example/sitemap.xml"] },
  sitemap: { url: "https://shop.example/sitemap.xml", status: 200, valid: true, urlCount: 12, listedInRobots: true, error: null },
  httpToHttps: { checked: true, redirects: true, permanent: true, finalUrl: "https://shop.example/", error: null },
  hostVariant: { checked: true, variantUrl: "https://www.shop.example/", finalUrl: "https://shop.example/", consistent: true, error: null },
  homepage: {
    url: "https://shop.example/",
    headers: {
      "content-encoding": "br",
      "cache-control": "max-age=600",
      "strict-transport-security": "max-age=31536000",
      "content-security-policy": "default-src 'self'; frame-ancestors 'self'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
    redirects: [],
  },
  ...over,
});

describe("technical SEO module", () => {
  const good = record("https://shop.example/", GOOD);

  it("passes a well-configured site", () => {
    const r = technicalSeo.analyze(ctxWith([good], { technical: tech() }));
    expect(r.findings).toEqual([]);
    expect(r.score).toBe(100);
  });

  it("flags sitemap, redirects, www duplicates, compression, error pages, chains and mixed content", () => {
    const pages = [
      good,
      record("https://shop.example/gone", null, { status: 404 }),
      record("https://shop.example/boom", null, { status: 500 }),
      record("http://shop.example/old", GOOD, { finalUrl: "https://shop.example/new", redirects: [{ url: "http://shop.example/old", status: 301 }, { url: "https://shop.example/old", status: 302 }] }),
      record("https://shop.example/bad", BAD),
    ];
    const r = technicalSeo.analyze(
      ctxWith(pages, {
        technical: tech({
          robots: { status: 404, sitemapsListed: [] },
          sitemap: { url: null, status: 404, valid: false, urlCount: 0, listedInRobots: false, error: null },
          httpToHttps: { checked: true, redirects: false, permanent: false, finalUrl: "http://shop.example/", error: null },
          hostVariant: { checked: true, variantUrl: "https://www.shop.example/", finalUrl: "https://www.shop.example/", consistent: false, error: null },
          homepage: { url: "https://shop.example/", headers: {}, redirects: [] },
        }),
      }),
    );
    expect(ids(r)).toEqual(
      expect.arrayContaining(["robots-missing", "sitemap-missing", "http-not-redirected", "www-inconsistent", "no-compression", "no-caching", "redirect-chains", "server-errors", "not-found-pages", "mixed-content"]),
    );
    expect(r.status).toBe("fail");
  });

  it("parses sitemaps", () => {
    expect(parseSitemap('<?xml version="1.0"?><urlset><url><loc>https://a/</loc></url><url><loc>https://a/b</loc></url></urlset>')).toEqual({ valid: true, urlCount: 2, isIndex: false });
    expect(parseSitemap("<sitemapindex><sitemap><loc>https://a/s1.xml</loc></sitemap></sitemapindex>").isIndex).toBe(true);
    expect(parseSitemap("<html>Not found</html>").valid).toBe(false);
  });
});

describe("broken links", () => {
  /** A mocked web: HEAD is refused by one server (405) and must fall back to GET. */
  const web: Record<string, { head?: number; get: number } | "dns" | "timeout"> = {
    "https://shop.example/menu": { get: 200 },
    "https://shop.example/old-offer": { get: 404 },
    "https://partner.example/": { head: 405, get: 200 },
    "https://gone.example/": "dns",
    "https://slow.example/": "timeout",
    "https://api.example/private": { get: 403 },
    "https://moved.example/": { get: 410 },
  };
  const calls: string[] = [];
  const fetchPage = async (url: string, opts: { method?: string }): Promise<FetchedPage> => {
    calls.push(`${opts.method} ${url}`);
    const w = web[url];
    if (!w) throw new Error(`unmocked ${url}`);
    if (w === "dns") throw new Error("getaddrinfo ENOTFOUND gone.example");
    if (w === "timeout") throw new Error("Timed out");
    const status = opts.method === "HEAD" ? (w.head ?? w.get) : w.get;
    return { url, status, contentType: "text/html", headers: {}, body: "", truncated: false, redirects: [], elapsedMs: 1 };
  };

  it("finds broken internal and external links and the page each is on", async () => {
    const pages = [
      { url: "https://shop.example/", links: ["https://shop.example/menu", "https://shop.example/old-offer", "https://partner.example/", "https://gone.example/", "https://www.facebook.com/shop"] },
      { url: "https://shop.example/about", links: ["https://shop.example/old-offer", "https://slow.example/", "https://api.example/private", "https://moved.example/", "https://shop.example/"] },
    ];
    const crawled = new Map([["https://shop.example/", 200], ["https://shop.example/about", 200]]);
    let state = startLinkCheck(pages, crawled, ["shop.example", "www.shop.example"]);
    expect(state.queue[0].internal).toBe(true); // internal first
    expect(state.results.find((r) => r.url.includes("facebook"))?.outcome).toBe("skipped");
    while (!state.done) state = await checkLinksStep(state, { userAgent: "t", budgetMs: 60_000, fetchPage: fetchPage as never, perHostIntervalMs: 0 });

    const by = Object.fromEntries(state.results.map((r) => [r.url, r.outcome]));
    expect(by).toMatchObject({
      "https://shop.example/menu": "ok",
      "https://shop.example/old-offer": "broken",
      "https://partner.example/": "ok",
      "https://gone.example/": "broken",
      "https://slow.example/": "unverifiable",
      "https://api.example/private": "unverifiable",
      "https://moved.example/": "broken",
      "https://shop.example/": "ok",
    });
    expect(calls).toContain("GET https://partner.example/"); // HEAD 405 → GET
    expect(calls).not.toContain("HEAD https://shop.example/"); // crawled already

    const r = brokenLinks.analyze({ ...ctxWith([record("https://shop.example/", GOOD)]), links: state });
    const internal = r.findings.find((f) => f.id === "broken-internal-links")!;
    expect(internal.title).toBe("1 broken link to your own pages");
    expect(internal.affectedUrls.sort()).toEqual(["https://shop.example/", "https://shop.example/about"]);
    expect(r.findings.find((f) => f.id === "broken-external-links")?.title).toBe("2 broken links to other websites");
    expect(r.raw).toMatchObject({ broken: 3, unverifiable: 2 });
  });

  it("caps the number of checks and stops at the time budget, then resumes", async () => {
    const links = Array.from({ length: 12 }, (_, i) => `https://shop.example/p${i}`);
    for (const l of links) web[l] = { get: 200 };
    const capped = startLinkCheck([{ url: "https://shop.example/", links }], new Map(), ["shop.example"], 5);
    expect([capped.queue.length, capped.notChecked]).toEqual([5, 7]);

    let t = 0;
    let state = startLinkCheck([{ url: "https://shop.example/", links }], new Map(), ["shop.example"]);
    const step1 = await checkLinksStep(state, { userAgent: "t", budgetMs: 15, fetchPage: fetchPage as never, perHostIntervalMs: 0, concurrency: 2, now: () => (t += 10) });
    expect(step1.done).toBe(false);
    expect(step1.results.length).toBeLessThan(12);
    state = step1;
    while (!state.done) state = await checkLinksStep(state, { userAgent: "t", budgetMs: 60_000, fetchPage: fetchPage as never, perHostIntervalMs: 0 });
    expect(state.results).toHaveLength(12);
  });

  it("classifies statuses", () => {
    expect([classify(200, null), classify(404, null), classify(403, null), classify(999, null), classify(null, "Too many redirects"), classify(null, "ECONNREFUSED")]).toEqual(["ok", "broken", "unverifiable", "unverifiable", "redirect-loop", "broken"]);
  });
});

const cert = (over: Partial<TlsProbe> = {}): TlsProbe => ({
  host: "shop.example",
  reachable: true,
  valid: true,
  error: null,
  issuer: "Let's Encrypt",
  subject: "shop.example",
  validFrom: "2026-10-01T00:00:00.000Z",
  validTo: "2027-01-01T00:00:00.000Z",
  daysLeft: 31,
  protocol: "TLSv1.3",
  hostnameMatch: true,
  altNames: ["shop.example", "www.shop.example"],
  ...over,
});

describe("SSL & security module", () => {
  const page = record("https://shop.example/", GOOD);

  it("parses certificate dates and days left", () => {
    expect(parseCertDate("Mar  1 12:00:00 2027 GMT")?.toISOString()).toBe("2027-03-01T12:00:00.000Z");
    expect(parseCertDate("Dec 31 23:59:59 2026 GMT")?.toISOString()).toBe("2026-12-31T23:59:59.000Z");
    expect(parseCertDate("garbage")).toBeNull();
    expect(daysBetween(NOW, new Date("2026-12-21T00:00:00Z"))).toBe(20);
  });

  it("passes a valid certificate with security headers", () => {
    const r = security.analyze(ctxWith([page], { tls: cert(), technical: tech() }));
    expect(r.findings).toEqual([]);
  });

  it("warns under 30 days, fails expired, mismatched and missing certificates", () => {
    expect(ids(security.analyze(ctxWith([page], { tls: cert({ daysLeft: 12 }), technical: tech() })))).toEqual(["ssl-expiring"]);
    expect(security.analyze(ctxWith([page], { tls: cert({ daysLeft: 3 }), technical: tech() })).findings[0].severity).toBe("high");
    const expired = security.analyze(ctxWith([page], { tls: cert({ daysLeft: -5, valid: false }), technical: tech() }));
    expect([expired.findings[0].id, expired.findings[0].severity]).toEqual(["ssl-expired", "critical"]);
    expect(ids(security.analyze(ctxWith([page], { tls: cert({ hostnameMatch: false, valid: false }), technical: tech() })))).toContain("ssl-hostname-mismatch");
    const http = record("http://shop.example/", GOOD);
    expect(ids(security.analyze(ctxWith([http], { tls: cert({ reachable: false, valid: false, error: "ECONNREFUSED" }), technical: tech() })))).toContain("ssl-missing");
  });

  it("lists missing security headers", () => {
    const r = security.analyze(ctxWith([page], { tls: cert(), technical: tech({ homepage: { url: "https://shop.example/", headers: {}, redirects: [] } }) }));
    expect(ids(r)).toEqual(["hsts-missing", "csp-missing", "x-frame-options-missing", "x-content-type-options-missing", "referrer-policy-missing"]);
    expect(r.status).toBe("pass"); // headers alone are low severity
  });
});

describe("scoring helper", () => {
  it("scales penalties by the share of pages affected", () => {
    const f = (severity: "high" | "low", weight: number) => finding({ id: "x", severity, title: "", whyItMatters: "", howToFix: "", weight });
    expect(scoreFindings([])).toBe(100);
    expect(scoreFindings([f("high", 1)])).toBe(82);
    expect(scoreFindings([f("high", 0.1)])).toBeGreaterThan(90);
    expect(scoreFindings(Array.from({ length: 10 }, () => f("high", 1)))).toBe(0);
  });
});

describe("gatherSiteContext (end to end with a fake site)", () => {
  it("crawls, checks links and probes, then the modules run on the result", async () => {
    const site: Record<string, { status: number; body?: string; type?: string; location?: string }> = {
      "https://e2e.example/robots.txt": { status: 200, body: "User-agent: *\nAllow: /\nSitemap: https://e2e.example/sitemap.xml", type: "text/plain" },
      "https://e2e.example/": { status: 200, body: GOOD.replaceAll("https://www.lotus-bakehouse.example", "https://e2e.example") },
      "https://e2e.example/menu": { status: 200, body: GOOD },
      "https://e2e.example/contact": { status: 404 },
      "https://e2e.example/sitemap.xml": { status: 200, body: "<urlset><url><loc>https://e2e.example/</loc></url></urlset>", type: "application/xml" },
      "http://e2e.example/": { status: 200, body: "<html></html>" },
      "https://www.e2e.example/": { status: 200, body: "<html></html>" },
    };
    const fetchPage = async (url: string): Promise<FetchedPage> => {
      const s = site[url];
      if (!s) throw new Error(`getaddrinfo ENOTFOUND ${new URL(url).hostname}`);
      return { url, status: s.status, contentType: s.type ?? "text/html", headers: url === "https://e2e.example/" ? { "content-encoding": "gzip" } : {}, body: s.body ?? "", truncated: false, redirects: [], elapsedMs: 1 };
    };
    const ctx = await gatherSiteContext("https://e2e.example/", { userAgent: "t", fetchPage: fetchPage as never, tls: false, perHostIntervalMs: 0 });
    expect(ctx.crawl?.pages.map((p) => [p.url, p.status])).toEqual([
      ["https://e2e.example/", 200],
      ["https://e2e.example/menu", 200],
      ["https://e2e.example/contact", 404],
    ]);
    expect(ctx.crawl?.pages[1].headers).toEqual({}); // only the homepage keeps headers
    expect(ctx.technical?.sitemap).toMatchObject({ valid: true, listedInRobots: true });
    expect(ctx.technical?.httpToHttps.redirects).toBe(false);
    expect(ctx.technical?.hostVariant.consistent).toBe(false);
    expect(ids(technicalSeo.analyze(ctx))).toEqual(expect.arrayContaining(["http-not-redirected", "www-inconsistent", "not-found-pages"]));
    expect(brokenLinks.analyze(ctx).raw).toMatchObject({ brokenInternal: 1 });
  });
});
