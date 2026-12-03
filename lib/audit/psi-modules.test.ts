import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AuditContext, PageRecord } from "./context";
import { extractPageFacts } from "./page-facts";
import { parsePsi, psiErrorMessage, runPsi, PsiError, type PsiSummary } from "./psi";
import { performance } from "./modules/performance";
import { mobile } from "./modules/mobile";
import { accessibility } from "./modules/accessibility";
import { compressScreenshot } from "./assets";

const raw = (s: "mobile" | "desktop") => JSON.parse(readFileSync(join(__dirname, "fixtures", `psi-${s}.json`), "utf8"));
const MOBILE = parsePsi(raw("mobile"), "mobile");
const DESKTOP = parsePsi(raw("desktop"), "desktop");

function page(viewport: string | null): PageRecord {
  const body = `<html><head>${viewport === null ? "" : `<meta name="viewport" content="${viewport}">`}</head><body></body></html>`;
  const url = "https://wordpress.org/";
  return { url, finalUrl: url, status: 200, contentType: "text/html", headers: {}, redirects: [], elapsedMs: 1, bytes: 1, truncated: false, depth: 0, facts: extractPageFacts({ url, body, headers: {} }).facts, error: null };
}

function ctx(mobileS: PsiSummary | null, desktopS: PsiSummary | null, pages: PageRecord[] = [page("width=device-width, initial-scale=1")], errors = {}): AuditContext {
  return {
    now: new Date(),
    startUrl: "https://wordpress.org/",
    crawl: { state: { startUrl: "https://wordpress.org/", origin: "https://wordpress.org", hosts: ["wordpress.org"], pagesDone: 1, skippedByRobots: 0, robots: "allow-all", robotsStatus: 200, sitemaps: [], error: null, done: true }, pages },
    links: null,
    tls: null,
    technical: null,
    psi: { mobile: mobileS, desktop: desktopS, errors, screenshots: ["screenshot-mobile", "screenshot-desktop"] },
    business: null,
    google: null,
    domain: null,
    competitors: null,
    pastedReviews: null,
  };
}

const ids = (r: { findings: Array<{ id: string }> }) => r.findings.map((f) => f.id);
const withScores = (s: PsiSummary, over: Partial<PsiSummary>): PsiSummary => ({ ...s, ...over });

describe("PageSpeed parser (saved Lighthouse 13 response)", () => {
  it("reads scores, lab metrics, page weight and requests", () => {
    const s = MOBILE.summary;
    expect(s.lighthouseVersion).toMatch(/^13\./);
    expect(s.scores).toEqual({ performance: 78, accessibility: 100, seo: 100, bestPractices: 100 });
    expect(s.metrics.lcpMs).toBeCloseTo(4802.55, 1);
    expect(s.metrics.tbtMs).toBe(157);
    expect(s.pageBytes).toBe(1893116);
    expect(s.requests).toBe(47);
  });

  it("reads real-user Core Web Vitals and converts CLS from CrUX's ×100", () => {
    const f = MOBILE.summary.field!;
    expect(f.scope).toBe("page");
    expect(f.overall).toBe("AVERAGE");
    expect(f.cls).toEqual({ p75: 0.01, category: "FAST" });
    expect(f.lcp?.p75).toBeGreaterThan(1000);
  });

  it("lists opportunities by estimated savings (insights included)", () => {
    const o = MOBILE.summary.opportunities;
    expect(o.length).toBeGreaterThan(2);
    expect(o[0]).toMatchObject({ id: "render-blocking-insight", savingsMs: 1650 });
    for (let i = 1; i < o.length; i++) expect(o[i - 1].savingsMs).toBeGreaterThanOrEqual(o[i].savingsMs);
  });

  it("returns the screenshot separately and keeps mobile checks", () => {
    expect(MOBILE.screenshot).toMatch(/^data:image\/jpeg;base64,/);
    expect(MOBILE.summary.checks.targetSize?.score).toBe(1);
    expect(MOBILE.summary.checks.metaViewport?.score).toBe(1);
  });

  it("tolerates odd audit shapes instead of failing the whole report", () => {
    const r = raw("mobile");
    r.lighthouseResult.audits["weird-insight"] = { title: 5, details: { items: { not: "an array" } } };
    r.lighthouseResult.audits["network-requests"].details.items = { odd: true };
    const s = parsePsi(r, "mobile").summary;
    expect(s.scores.performance).toBe(78);
    expect(s.requests).toBe(0);
  });

  it("falls back to whole-site field data when the page has none", () => {
    const r = raw("mobile");
    delete r.loadingExperience;
    expect(parsePsi(r, "mobile").summary.field?.scope).toBe("origin");
  });
});

describe("PageSpeed client errors", () => {
  const fetchWith = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  it("maps quota, key and Lighthouse errors to sentences staff can act on", () => {
    expect(psiErrorMessage(429, "Quota exceeded")).toMatchObject({ retryable: true });
    expect(psiErrorMessage(400, "API key not valid")).toEqual({ message: "PageSpeed API key is invalid. Check PAGESPEED_API_KEY.", retryable: false });
    expect(psiErrorMessage(500, "Lighthouse returned error: FAILED_DOCUMENT_REQUEST")).toMatchObject({ retryable: false });
    expect(psiErrorMessage(500, "Internal error")).toMatchObject({ retryable: true });
  });

  it("throws PsiError for HTTP errors and Lighthouse runtime errors", async () => {
    await expect(runPsi("https://a.example/", "mobile", { apiKey: "k", fetch: fetchWith(429, { error: { message: "Quota exceeded" } }) as never })).rejects.toBeInstanceOf(PsiError);
    const runtime = { lighthouseResult: { lighthouseVersion: "13", runtimeError: { code: "NO_FCP", message: "no paint" }, categories: {}, audits: {} } };
    await expect(runPsi("https://a.example/", "mobile", { apiKey: "k", fetch: fetchWith(200, runtime) as never })).rejects.toThrow("couldn't load the page");
  });

  it("requests all four categories with the key", async () => {
    const f = fetchWith(200, raw("desktop"));
    await runPsi("https://wordpress.org/", "desktop", { apiKey: "secret", fetch: f as never });
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.searchParams.getAll("category")).toEqual(["performance", "accessibility", "seo", "best-practices"]);
    expect([url.searchParams.get("strategy"), url.searchParams.get("key")]).toEqual(["desktop", "secret"]);
  });
});

describe("performance module", () => {
  it("weights mobile 70 / desktop 30 and explains slow metrics in plain language", () => {
    const r = performance.analyze(ctx(MOBILE.summary, DESKTOP.summary));
    expect(r.score).toBe(Math.round(78 * 0.7 + DESKTOP.summary.scores.performance! * 0.3));
    expect(ids(r)).toContain("lcp-slow");
    const lcp = r.findings.find((f) => f.id === "lcp-slow")!;
    expect(lcp.severity).toBe("high"); // 4.8 s > 4 s
    expect(lcp.title).toBe("Main content takes 4.8 s to appear on mobile");
    expect(r.findings.find((f) => f.id === "opportunity-render-blocking-insight")?.howToFix).toMatch(/defer|later/i);
  });

  it("flags heavy pages, many requests, layout shift and slow real-user data", () => {
    const bad = withScores(MOBILE.summary, {
      metrics: { ...MOBILE.summary.metrics, cls: 0.4, tbtMs: 900, fcpMs: 3500 },
      pageBytes: 6_000_000,
      requests: 180,
      field: { ...MOBILE.summary.field!, overall: "SLOW" },
    });
    expect(ids(performance.analyze(ctx(bad, null)))).toEqual(expect.arrayContaining(["cls-high", "tbt-high", "fcp-slow", "page-heavy", "many-requests", "field-slow"]));
  });

  it("is skipped with the PageSpeed error when both runs failed", () => {
    const r = performance.analyze(ctx(null, null, undefined, { mobile: "PageSpeed quota reached for today. Try again later." }));
    expect([r.status, r.skippedReason]).toEqual(["skipped", "PageSpeed quota reached for today. Try again later."]);
    const noKey = performance.analyze({ ...ctx(null, null), psi: null, business: null, google: null, domain: null, competitors: null, pastedReviews: null });
    expect(noKey.skippedReason).toContain("PAGESPEED_API_KEY");
  });
});

describe("mobile module", () => {
  it("passes a responsive page and lists what Lighthouse 13 can't check", () => {
    const r = mobile.analyze(ctx(MOBILE.summary, DESKTOP.summary));
    expect(ids(r)).not.toContain("no-mobile-viewport");
    expect(r.raw.notChecked).toEqual(["Small text", "Horizontal scrolling"]);
    expect(r.raw.screenshots).toEqual(["screenshot-mobile", "screenshot-desktop"]);
  });

  it("flags a missing viewport, disabled zoom, small tap targets and slow mobile speed", () => {
    const slow = withScores(MOBILE.summary, {
      scores: { ...MOBILE.summary.scores, performance: 35 },
      checks: { ...MOBILE.summary.checks, targetSize: { score: 0, title: "", items: 6 }, metaViewport: { score: 0, title: "", items: 0 } },
    });
    expect(ids(mobile.analyze(ctx(slow, DESKTOP.summary, [page(null)])))).toEqual(expect.arrayContaining(["no-mobile-viewport", "zoom-disabled", "tap-targets-small", "slow-on-mobile"]));
    expect(ids(mobile.analyze(ctx(null, null, [page("width=device-width, user-scalable=no")])))).toEqual(["zoom-disabled"]);
    const r = mobile.analyze(ctx(slow, DESKTOP.summary, [page(null)]));
    expect(r.status).toBe("fail");
  });
});

describe("accessibility module", () => {
  it("uses Lighthouse's score and groups failures into plain-language problems", () => {
    const s = withScores(MOBILE.summary, {
      scores: { ...MOBILE.summary.scores, accessibility: 72 },
      a11yFailures: [
        { id: "color-contrast", title: "Background and foreground colors do not have a sufficient contrast ratio.", weight: 7, items: 9 },
        { id: "button-name", title: "Buttons do not have an accessible name", weight: 10, items: 2 },
        { id: "link-name", title: "Links do not have a discernible name", weight: 7, items: 1 },
        { id: "label", title: "Form elements do not have associated labels", weight: 7, items: 3 },
        { id: "aria-roles", title: "`[role]` values are not valid", weight: 7, items: 1 },
      ],
    });
    const r = accessibility.analyze(ctx(s, null));
    expect(r.score).toBe(72);
    expect(r.status).toBe("warn");
    expect(ids(r)).toEqual(["a11y-forms", "a11y-contrast", "a11y-names", "a11y-other"]);
    expect(r.findings.find((f) => f.id === "a11y-names")?.title).toBe("Buttons or links have no readable name (3 elements)");
    expect(r.findings.find((f) => f.id === "a11y-other")?.evidence).toBe("[role] values are not valid");
  });

  it("passes a fully accessible page", () => {
    const r = accessibility.analyze(ctx(MOBILE.summary, null));
    expect([r.score, r.findings.length]).toEqual([100, 0]);
  });
});

describe("screenshots", () => {
  it("compresses the PageSpeed JPEG to a smaller WebP", async () => {
    const original = Buffer.from(MOBILE.screenshot!.split(",")[1], "base64").length;
    const img = await compressScreenshot(MOBILE.screenshot!);
    expect(img?.mime).toBe("image/webp");
    expect(img!.bytes).toBeLessThan(original);
    expect(await compressScreenshot("not a data url")).toBeNull();
  });
});
