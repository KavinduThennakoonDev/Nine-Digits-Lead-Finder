import { describe, expect, it, vi } from "vitest";
import { cleanEmail, decodeCfEmail, emailsFromText, extractPage, pagesToVisit, socialFromUrl, whatsappFromUrl } from "./extract";
import { isAllowed, parseRobots, robotsFromResponse } from "@/lib/crawler/robots";
import { assertFetchableUrl, BlockedUrlError, isPublicIp, type FetchedPage } from "@/lib/security/safe-fetch";
import { checkDomainMx } from "./mx";
import { crawlWebsite } from "./crawl";
import { applyEnrichment } from "./queue";
import type { BusinessDoc } from "@/types/business";

const NOW = new Date("2026-06-01T00:00:00Z");

// Cloudflare-style encoding of "hello@spice.example" with key 0x42
const cf = (s: string, key = 0x42) => key.toString(16).padStart(2, "0") + [...s].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");

const HOME = `<!doctype html><html><head>
<title> Ministry of Spice | Colombo </title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script>
</head><body>
<nav><a href="/contact-us">Contact</a> <a href="/menu">Menu</a> <a href="/si/අප-ගැන">අප ගැන</a> <a href="https://other.example/contact">Partner</a></nav>
<p>Call us on <a href="tel:+94 11 234 5678">011 234 5678</a> or WhatsApp <a href="https://wa.me/94771234567?text=hi">here</a>.</p>
<p>Bookings: bookings [at] spice [dot] example</p>
<p>Email <a href="mailto:Info@Spice.example?subject=Hi">us</a> · <span class="__cf_email__" data-cfemail="${cf("hello@spice.example")}">[email protected]</span></p>
<img src="logo@2x.png"> <p>noreply@sentry.io john.doe@example.com</p>
<a href="https://www.facebook.com/ministryofspice">FB</a>
<a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
<a href="https://instagram.com/ministry.spice/">IG</a>
<a href="https://www.instagram.com/p/Cxyz/">post</a>
<a href="https://lk.linkedin.com/company/ministry-of-spice">in</a>
<a href="https://twitter.com/intent/tweet?text=x">tweet</a>
<footer>© 2019 – 2021 Ministry of Spice</footer>
</body></html>`;

describe("extractPage", () => {
  const x = extractPage(HOME, "https://www.spice.example/", "LK", NOW);

  it("finds mailto, text, obfuscated and Cloudflare emails and drops junk", () => {
    expect(x.emails.sort()).toEqual(["bookings@spice.example", "hello@spice.example", "info@spice.example"]);
  });

  it("finds tel: links and WhatsApp links as E.164", () => {
    expect(x.phones).toContain("+94112345678");
    expect(x.whatsapp).toEqual(["+94771234567"]);
  });

  it("keeps profile links, ignores share/post links", () => {
    expect(x.socials).toEqual({
      facebook: "https://www.facebook.com/ministryofspice",
      instagram: "https://instagram.com/ministry.spice",
      linkedin: "https://lk.linkedin.com/company/ministry-of-spice",
    });
  });

  it("collects same-site contact/about links in English and Sinhala only", () => {
    expect(x.links).toEqual(["https://www.spice.example/contact-us", `https://www.spice.example/si/${encodeURIComponent("අප-ගැන")}`]);
  });

  it("reads website signals", () => {
    expect(x.signals).toEqual({
      mobileViewport: true,
      hasFacebookPixel: false,
      hasGoogleAnalytics: true,
      hasGtm: false,
      copyrightYear: 2021,
      title: "Ministry of Spice | Colombo",
    });
  });

  it("detects a Facebook Pixel and GTM", () => {
    const html = `<html><head><script>!function(f,b,e,v){}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','123');</script>
      <script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-AB12CD');</script></head><body></body></html>`;
    const s = extractPage(html, "https://a.example/", null, NOW).signals;
    expect(s.hasFacebookPixel).toBe(true);
    expect(s.hasGtm).toBe(true);
    expect(s.mobileViewport).toBe(false);
  });
});

describe("email helpers", () => {
  it("cleans and rejects placeholders and image names", () => {
    expect(cleanEmail("mailto:Sales@Shop.LK?subject=x")).toBe("sales@shop.lk");
    expect(cleanEmail("logo@2x.png")).toBeNull();
    expect(cleanEmail("you@example.com")).toBeNull();
    expect(cleanEmail("name@business.lk")).toBeNull();
    expect(cleanEmail("605a7b8c9d0e1f2a3b4c5d6e7f8a9b0c@o123.ingest.sentry.io")).toBeNull();
  });
  it("decodes Cloudflare-protected emails", () => {
    expect(decodeCfEmail(cf("a@b.lk", 0x1f))).toBe("a@b.lk");
  });
  it("handles (at)/(dot) patterns without catching prose", () => {
    expect(emailsFromText("write to sales(at)shop(dot)co(dot)uk today")).toEqual(["sales@shop.co.uk"]);
    expect(emailsFromText("meet me at the shop dot com")).toEqual([]);
  });
  it("parses WhatsApp and social URLs", () => {
    expect(whatsappFromUrl("https://api.whatsapp.com/send?phone=94771234567", "LK")).toBe("+94771234567");
    expect(socialFromUrl("https://m.facebook.com/profile.php?id=1000123")?.url).toBe("https://www.facebook.com/profile.php?id=1000123");
    expect(socialFromUrl("https://www.tiktok.com/@spice.lk")?.key).toBe("tiktok");
    expect(socialFromUrl("https://x.com/home")).toBeNull();
  });
});

describe("pagesToVisit", () => {
  it("visits discovered links first, then default paths, max 4, same site only", () => {
    expect(pagesToVisit("https://spice.example/", ["https://www.spice.example/reach-us", "https://evil.example/contact"])).toEqual([
      "https://www.spice.example/reach-us",
      "https://spice.example/contact",
      "https://spice.example/contact-us",
      "https://spice.example/about",
    ]);
  });
});

describe("robots.txt", () => {
  const txt = `User-agent: *\nDisallow: /private\nAllow: /private/contact\n\nUser-agent: BadBot\nDisallow: /\n`;
  it("applies longest-match rules from the * group", () => {
    const r = parseRobots(txt);
    expect(isAllowed(r, "/")).toBe(true);
    expect(isAllowed(r, "/private/x")).toBe(false);
    expect(isAllowed(r, "/private/contact")).toBe(true);
  });
  it("prefers a group naming our crawler, supports * and $", () => {
    const r = parseRobots(`User-agent: *\nDisallow: /\n\nUser-agent: NineDigitsLeadFinder\nDisallow: /*.pdf$\n`);
    expect(isAllowed(r, "/contact")).toBe(true);
    expect(isAllowed(r, "/menu.pdf")).toBe(false);
  });
  it("follows RFC 9309 for errors", () => {
    expect(robotsFromResponse(404, "")).toBe("allow-all");
    expect(robotsFromResponse(503, "")).toBe("disallow-all");
  });
});

describe("SSRF guard", () => {
  it("rejects private, loopback, link-local and metadata addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
    expect(isPublicIp("8.8.8.8")).toBe(true);
    expect(isPublicIp("2606:4700::1111")).toBe(true);
  });
  it("rejects odd URLs before any request", () => {
    for (const u of ["file:///etc/passwd", "http://localhost/", "http://127.0.0.1/", "http://[::1]/", "http://intranet/", "https://a.example:8443/", "https://user:pw@a.example/", "http://metadata.google.internal/"]) {
      expect(() => assertFetchableUrl(u), u).toThrow(BlockedUrlError);
    }
    expect(assertFetchableUrl("https://shop.lk/contact").hostname).toBe("shop.lk");
  });
});

describe("MX check", () => {
  const err = (code: string) => Object.assign(new Error(code), { code });
  it("maps DNS answers to statuses", async () => {
    const ok = { resolveMx: vi.fn().mockResolvedValue([{ exchange: "mx.shop-a.lk", priority: 10 }]), resolve4: vi.fn(), resolve6: vi.fn() };
    expect(await checkDomainMx("shop-a.lk", ok)).toBe("valid_mx");
    const nx = { resolveMx: vi.fn().mockRejectedValue(err("ENOTFOUND")), resolve4: vi.fn(), resolve6: vi.fn() };
    expect(await checkDomainMx("nope-b.lk", nx)).toBe("no_mx");
    const nullMx = { resolveMx: vi.fn().mockResolvedValue([{ exchange: "", priority: 0 }]), resolve4: vi.fn(), resolve6: vi.fn() };
    expect(await checkDomainMx("nullmx-c.lk", nullMx)).toBe("no_mx");
    const implicit = { resolveMx: vi.fn().mockRejectedValue(err("ENODATA")), resolve4: vi.fn().mockResolvedValue(["1.2.3.4"]), resolve6: vi.fn() };
    expect(await checkDomainMx("a-only-d.lk", implicit)).toBe("valid_mx");
    const timeout = { resolveMx: vi.fn().mockRejectedValue(err("ETIMEOUT")), resolve4: vi.fn(), resolve6: vi.fn() };
    expect(await checkDomainMx("slow-e.lk", timeout)).toBe("unknown");
  });
});

describe("crawlWebsite", () => {
  const page = (url: string, body: string, status = 200): FetchedPage => ({ url, status, contentType: "text/html; charset=utf-8", body, truncated: false, headers: {}, redirects: [], elapsedMs: 0 });

  it("checks robots.txt, follows contact links, skips disallowed pages", async () => {
    const site = "https://crawl-a.example";
    const fetchPage = vi.fn(async (url: string) => {
      if (url.endsWith("/robots.txt")) return { ...page(url, "User-agent: *\nDisallow: /about"), contentType: "text/plain" };
      if (url === `${site}/`) return page(`${site}/`, `<html><head><meta name=viewport content="width=device-width"></head><body><a href="tel:+94112000123">call</a><a href="/contact">Contact us</a><a href="/about">About</a></body></html>`);
      if (url === `${site}/contact`) return page(url, `<body><a href="mailto:hi@crawl-a.example">mail</a></body>`);
      return page(url, "missing", 404);
    });
    const r = await crawlWebsite(`${site}/`, "LK", { fetchPage, userAgent: "test", now: NOW, perHostIntervalMs: 0 });
    expect(r.error).toBeNull();
    expect(r.emails).toEqual([{ value: "hi@crawl-a.example", source: `${site}/contact` }]);
    expect(r.phones).toEqual(["+94112000123"]);
    expect(r.signals).toMatchObject({ reachable: true, hasSsl: true, mobileViewport: true });
    // stopped after /contact (email + phone found), so the disallowed /about was never requested
    expect(r.skippedByRobots).toBe(0);
    expect(fetchPage.mock.calls.map((c) => c[0])).not.toContain(`${site}/about`);
    expect((fetchPage.mock.calls[0] as unknown[])[1]).toMatchObject({ userAgent: "test" });
  });

  it("never requests an inner page robots.txt disallows", async () => {
    const site = "https://crawl-d.example";
    const fetchPage = vi.fn(async (url: string) => {
      if (url.endsWith("/robots.txt")) return { ...page(url, "User-agent: *\nDisallow: /about"), contentType: "text/plain" };
      if (url === `${site}/`) return page(url, `<body><a href="/about">About us</a></body>`);
      return page(url, "missing", 404);
    });
    const r = await crawlWebsite(`${site}/`, null, { fetchPage, userAgent: "t", now: NOW, perHostIntervalMs: 0 });
    expect(r.skippedByRobots).toBe(2); // /about (linked) and /about-us (default path)
    expect(fetchPage.mock.calls.map((c) => c[0]).filter((u) => u.includes("/about"))).toEqual([]);
  });

  it("reports an unreachable site as a result, not a crash", async () => {
    const fetchPage = vi.fn(async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    });
    const r = await crawlWebsite("https://crawl-b.example/", "LK", { fetchPage, userAgent: "t", now: NOW, perHostIntervalMs: 0 });
    // robots.txt unreachable → nothing crawled, reported as an unreachable site
    expect(r.signals.reachable).toBe(false);
    expect(r.error).toBe("Unreachable: getaddrinfo ENOTFOUND");
    // robots.txt tried on https, then once on http; no page requests
    expect(fetchPage.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["https://crawl-b.example/robots.txt", "http://crawl-b.example/robots.txt"]);
  });

  it("stops when robots.txt disallows everything", async () => {
    const fetchPage = vi.fn(async (url: string) => ({ ...page(url, "User-agent: *\nDisallow: /"), contentType: "text/plain" }));
    const r = await crawlWebsite("https://crawl-c.example/", null, { fetchPage, userAgent: "t", now: NOW, perHostIntervalMs: 0 });
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(r.error).toBe("robots.txt disallows crawling");
  });
});

describe("applyEnrichment", () => {
  const doc = {
    name: "Spice",
    category: "Restaurants",
    categoryKey: "restaurant",
    location: { type: "Point", coordinates: [79.85, 6.9] },
    address: null,
    city: null,
    country: null,
    countryCode: "LK",
    phones: ["+94112345678"],
    emails: [{ value: "old@spice.example", status: "unknown", source: "osm" }],
    website: "https://spice.example",
    socials: { facebook: "https://www.facebook.com/manual-page" },
    openingHours: null,
    rating: null,
    reviewCount: null,
    googleMapsUri: null,
    sources: [{ provider: "osm", providerId: "node/1" }],
    websiteSignals: {},
    leadScore: 40,
    leadLabel: "marketing",
    enrichedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  } satisfies BusinessDoc;

  it("merges new contacts, keeps existing socials, applies MX and rescores", () => {
    const patch = applyEnrichment(
      doc,
      {
        emails: [{ value: "hello@spice.example", source: "https://spice.example/contact" }],
        phones: ["+94771234567", "+94112345678"],
        whatsapp: "+94771234567",
        socials: { facebook: "https://www.facebook.com/scraped", instagram: "https://www.instagram.com/spice" },
        signals: { reachable: true, hasSsl: false, mobileViewport: false, hasFacebookPixel: false, hasGoogleAnalytics: false, hasGtm: false, copyrightYear: 2018, title: "Spice", checkedAt: NOW },
        pagesFetched: 3,
        skippedByRobots: 0,
        error: null,
      },
      new Map([
        ["old@spice.example", "no_mx"],
        ["hello@spice.example", "valid_mx"],
      ]),
      NOW,
    );
    expect(patch.emails).toEqual([
      { value: "old@spice.example", status: "no_mx", source: "osm" },
      { value: "hello@spice.example", status: "valid_mx", source: "https://spice.example/contact" },
    ]);
    expect(patch.phones).toEqual(["+94112345678", "+94771234567"]);
    expect(patch.socials).toEqual({ facebook: "https://www.facebook.com/manual-page", instagram: "https://www.instagram.com/spice", whatsapp: "+94771234567" });
    expect(patch.leadLabel).toBe("warm"); // weak website: no SSL, not mobile, no analytics, old
    expect(patch.enrichedAt).toBe(NOW);
  });
});
