import { describe, expect, it } from "vitest";
import type { FetchedPage } from "@/lib/security/safe-fetch";
import { crawlStep, startCrawl, type CrawlState } from "./crawl";
import { sitemapsFromRobots } from "./robots";
import { normalizePageUrl, siteHosts } from "./urls";
import { normalizeAuditUrl, domainOf, newPublicSlug } from "@/lib/audit/url";

const html = (links: string[]) => `<html><body>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`;

/** A tiny fake website. Unknown URLs are 404s. */
function site(pages: Record<string, { body?: string; status?: number; type?: string; redirect?: string }>) {
  const calls: string[] = [];
  const fetchPage = async (url: string): Promise<FetchedPage> => {
    calls.push(url);
    const p = pages[url];
    const finalUrl = p?.redirect ?? url;
    const q = p?.redirect ? pages[p.redirect] : p;
    return {
      url: finalUrl,
      status: q?.status ?? (q ? 200 : 404),
      contentType: q?.type ?? "text/html",
      headers: {},
      body: q?.body ?? "",
      truncated: false,
      redirects: p?.redirect ? [{ url, status: 301 }] : [],
      elapsedMs: 5,
    };
  };
  return { calls, fetchPage };
}

const extract = (p: FetchedPage) => {
  const links = [...p.body.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  return { facts: { links: links.length }, links };
};

const opts = (fetchPage: (url: string) => Promise<FetchedPage>, extra: Partial<Parameters<typeof crawlStep>[1]> = {}) => ({
  maxPages: 25,
  budgetMs: 60_000,
  userAgent: "t",
  extract,
  fetchPage: fetchPage as never,
  perHostIntervalMs: 0,
  ...extra,
});

describe("crawlStep (breadth-first, resumable)", () => {
  it("crawls internal pages breadth-first, follows www/http redirects, skips files, externals and robots-disallowed pages", async () => {
    const s = site({
      "http://bfs-a.example/robots.txt": { body: "User-agent: *\nDisallow: /private\nSitemap: https://www.bfs-a.example/sitemap.xml", type: "text/plain" },
      // robots.txt is per origin: the redirect target has its own
      "https://www.bfs-a.example/robots.txt": { body: "User-agent: *\nDisallow: /private\nSitemap: https://www.bfs-a.example/sitemap.xml", type: "text/plain" },
      "http://bfs-a.example/": { redirect: "https://www.bfs-a.example/" },
      "https://www.bfs-a.example/": { body: html(["/about", "/menu.pdf", "https://other.example/x", "/private/x", "mailto:a@b.lk", "/about#team", "https://bfs-a.example/contact"]) },
      "https://www.bfs-a.example/about": { body: html(["/deep"]) },
      "https://bfs-a.example/contact": { body: html([]) },
      "https://www.bfs-a.example/deep": { body: html([]) },
    });
    const { state, pages } = await crawlStep(startCrawl("http://bfs-a.example/"), opts(s.fetchPage));
    expect(pages.map((p) => [p.depth, p.url])).toEqual([
      [0, "http://bfs-a.example/"],
      [1, "https://www.bfs-a.example/about"],
      [1, "https://bfs-a.example/contact"],
      [2, "https://www.bfs-a.example/deep"],
    ]);
    expect(pages[0].finalUrl).toBe("https://www.bfs-a.example/");
    expect(state.origin).toBe("https://www.bfs-a.example");
    expect(state.skippedByRobots).toBe(1);
    expect(state.sitemaps).toEqual(["https://www.bfs-a.example/sitemap.xml"]);
    expect(state.done).toBe(true);
    expect(s.calls.some((u) => u.includes("menu.pdf") || u.includes("other.example"))).toBe(false);
  });

  it("stops at maxPages and resumes from saved JSON state without refetching", async () => {
    const links = Array.from({ length: 6 }, (_, i) => `/p${i}`);
    const pages: Record<string, { body?: string; type?: string }> = {
      "https://bfs-b.example/robots.txt": { body: "", type: "text/plain" },
      "https://bfs-b.example/": { body: html(links) },
    };
    for (const l of links) pages[`https://bfs-b.example${l}`] = { body: html(["/", "/p0"]) };
    const s = site(pages);

    const first = await crawlStep(startCrawl("https://bfs-b.example/"), opts(s.fetchPage, { maxPages: 3 }));
    expect(first.pages).toHaveLength(3);
    expect(first.state.done).toBe(true); // reached the cap

    // budget-limited step: 1 page per step, then resume
    let state: CrawlState = startCrawl("https://bfs-b.example/");
    let t = 0;
    const seenUrls: string[] = [];
    for (let i = 0; i < 20 && !state.done; i++) {
      const step = await crawlStep(JSON.parse(JSON.stringify(state)), opts(s.fetchPage, { budgetMs: 0, now: () => (t += 10) }));
      seenUrls.push(...step.pages.map((p) => p.url));
      state = step.state;
    }
    expect(seenUrls).toHaveLength(7);
    expect(new Set(seenUrls).size).toBe(7);
  });

  it("reports an unreachable site instead of throwing", async () => {
    const fetchPage = async (): Promise<FetchedPage> => {
      throw new Error("getaddrinfo ENOTFOUND");
    };
    const { state, pages } = await crawlStep(startCrawl("https://bfs-c.example/"), opts(fetchPage));
    expect(state.done).toBe(true);
    expect(state.error).toMatch(/^Unreachable/);
    expect(pages).toHaveLength(0);
  });

  it("records error pages (for 4xx/5xx reporting) and a non-HTML homepage as fatal", async () => {
    const s = site({
      "https://bfs-d.example/robots.txt": { status: 404 },
      "https://bfs-d.example/": { body: html(["/gone"]) },
    });
    const { pages } = await crawlStep(startCrawl("https://bfs-d.example/"), opts(s.fetchPage));
    expect(pages.map((p) => [p.url, p.status, p.facts === null])).toEqual([
      ["https://bfs-d.example/", 200, false],
      ["https://bfs-d.example/gone", 404, true],
    ]);

    const s2 = site({ "https://bfs-e.example/robots.txt": { status: 404 }, "https://bfs-e.example/": { status: 500 } });
    const r2 = await crawlStep(startCrawl("https://bfs-e.example/"), opts(s2.fetchPage));
    expect(r2.state.error).toBe("Homepage returned HTTP 500");
  });
});

describe("URL helpers", () => {
  it("normalises page URLs for de-duplication", () => {
    expect(normalizePageUrl("HTTPS://Shop.LK:443/a?utm_source=x&id=2#top")).toBe("https://shop.lk/a?id=2");
    expect(normalizePageUrl("/b", "https://shop.lk/a/")).toBe("https://shop.lk/b");
    expect(normalizePageUrl("tel:+9411")).toBeNull();
    expect(normalizePageUrl("javascript:void(0)")).toBeNull();
    expect(siteHosts("www.shop.lk")).toEqual(["www.shop.lk", "shop.lk"]);
  });
  it("reads Sitemap lines from robots.txt", () => {
    expect(sitemapsFromRobots("User-agent: *\nSitemap: https://a.lk/s.xml # main\nsitemap:https://a.lk/s2.xml")).toEqual(["https://a.lk/s.xml", "https://a.lk/s2.xml"]);
  });
});

describe("normalizeAuditUrl", () => {
  it.each([
    ["shop.lk", "https://shop.lk/", "shop.lk"],
    ["  http://WWW.Shop.lk/home?utm_source=fb&x=1#a ", "http://www.shop.lk/home?x=1", "shop.lk"],
    ["https://shop.lk.", "https://shop.lk/", "shop.lk"],
    ["//cafe.example/menu", "https://cafe.example/menu", "cafe.example"],
  ])("%s → %s", (input, url, domain) => {
    expect(normalizeAuditUrl(input)).toEqual({ url, domain });
  });
  it.each(["", "localhost", "javascript:alert(1)", "ftp://shop.lk", "http://10.0.0.1", "shop.lk:8080"])("refuses %j", (input) => {
    expect(() => normalizeAuditUrl(input)).toThrow();
  });
  it("derives the cache domain and makes unguessable slugs", () => {
    expect(domainOf("https://www.Shop.lk/x")).toBe("shop.lk");
    const a = newPublicSlug();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(newPublicSlug()).not.toBe(a);
  });
});
