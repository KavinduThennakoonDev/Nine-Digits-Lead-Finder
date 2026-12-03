import { AUDIT_LIMITS, safeFetch, type ResponseHeaders } from "@/lib/security/safe-fetch";
import { throttled } from "@/lib/crawler/throttle";
import { normalizePageUrl } from "@/lib/crawler/urls";
import type { CrawlState } from "@/lib/crawler/crawl";

/** Response headers the technical and security checks look at. */
export const KEPT_HEADERS = [
  "content-type",
  "content-encoding",
  "cache-control",
  "etag",
  "last-modified",
  "expires",
  "strict-transport-security",
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
  "server",
  "x-powered-by",
  "x-robots-tag",
] as const;

export function pickHeaders(h: ResponseHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of KEPT_HEADERS) {
    const v = h[k];
    if (v !== undefined) out[k] = Array.isArray(v) ? v.join(", ") : String(v);
  }
  return out;
}

export type TechnicalProbe = {
  robots: { status: number | null; sitemapsListed: string[] };
  sitemap: { url: string | null; status: number | null; valid: boolean; urlCount: number; listedInRobots: boolean; error: string | null };
  httpToHttps: { checked: boolean; redirects: boolean; permanent: boolean; finalUrl: string | null; error: string | null };
  hostVariant: { checked: boolean; variantUrl: string | null; finalUrl: string | null; consistent: boolean; error: string | null };
  homepage: { url: string; headers: Record<string, string>; redirects: Array<{ url: string; status: number }> } | null;
};

type Deps = { userAgent: string; fetchPage?: typeof safeFetch; signal?: AbortSignal };

/** Counts <loc> entries; a sitemap index counts its child sitemaps. */
export function parseSitemap(body: string): { valid: boolean; urlCount: number; isIndex: boolean } {
  const isIndex = /<sitemapindex[\s>]/i.test(body);
  const isSet = /<urlset[\s>]/i.test(body);
  const urlCount = (body.match(/<loc>/gi) ?? []).length;
  return { valid: (isIndex || isSet) && urlCount > 0, urlCount, isIndex };
}

/**
 * Extra requests for technical SEO, after the crawl: sitemap, the http://
 * version and the www/non-www twin of the homepage. A handful of requests,
 * throttled like everything else.
 */
export async function probeTechnical(
  crawl: Pick<CrawlState, "origin" | "robotsStatus" | "sitemaps">,
  homepage: { finalUrl: string; headers: ResponseHeaders; redirects: Array<{ url: string; status: number }> } | null,
  deps: Deps,
): Promise<TechnicalProbe> {
  const fetchPage = deps.fetchPage ?? safeFetch;
  const get = (url: string, accept?: string) =>
    throttled(url, () => fetchPage(url, { userAgent: deps.userAgent, signal: deps.signal, accept, ...AUDIT_LIMITS }));
  const origin = crawl.origin;

  const probe: TechnicalProbe = {
    robots: { status: crawl.robotsStatus, sitemapsListed: crawl.sitemaps },
    sitemap: { url: null, status: null, valid: false, urlCount: 0, listedInRobots: crawl.sitemaps.length > 0, error: null },
    httpToHttps: { checked: false, redirects: false, permanent: false, finalUrl: null, error: null },
    hostVariant: { checked: false, variantUrl: null, finalUrl: null, consistent: true, error: null },
    homepage: homepage ? { url: homepage.finalUrl, headers: pickHeaders(homepage.headers), redirects: homepage.redirects } : null,
  };
  if (!origin) return probe;
  const host = new URL(origin).hostname;

  // ── sitemap: the ones robots.txt lists, else the usual locations ──
  const candidates = [...crawl.sitemaps, `${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, `${origin}/wp-sitemap.xml`]
    .map((u) => normalizePageUrl(u))
    .filter((u): u is string => u !== null);
  for (const url of [...new Set(candidates)].slice(0, 4)) {
    try {
      const r = await get(url, "application/xml,text/xml;q=0.9,*/*;q=0.1");
      probe.sitemap.url = url;
      probe.sitemap.status = r.status;
      if (r.status >= 200 && r.status < 300) {
        const parsed = parseSitemap(r.body);
        probe.sitemap.valid = parsed.valid;
        probe.sitemap.urlCount = parsed.urlCount;
        if (parsed.valid) break;
      }
    } catch (err) {
      probe.sitemap.error = (err as Error).message;
    }
  }
  if (!probe.sitemap.valid && probe.sitemap.status !== null && probe.sitemap.status >= 400) probe.sitemap.url = null;

  // ── http → https ──
  if (origin.startsWith("https:")) {
    probe.httpToHttps.checked = true;
    try {
      const r = await get(`http://${host}/`);
      probe.httpToHttps.finalUrl = r.url;
      probe.httpToHttps.redirects = r.url.startsWith("https:");
      probe.httpToHttps.permanent = r.redirects.length > 0 && r.redirects.every((h) => h.status === 301 || h.status === 308);
    } catch (err) {
      // No answer on port 80 at all is fine (nothing insecure is served).
      probe.httpToHttps.error = (err as Error).message;
      probe.httpToHttps.redirects = true;
      probe.httpToHttps.permanent = true;
    }
  }

  // ── www vs non-www ──
  const twin = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  probe.hostVariant.variantUrl = `${new URL(origin).protocol}//${twin}/`;
  probe.hostVariant.checked = true;
  try {
    const r = await get(probe.hostVariant.variantUrl);
    probe.hostVariant.finalUrl = r.url;
    // Consistent if the twin redirects to the main host, or doesn't serve a page at all.
    probe.hostVariant.consistent = new URL(r.url).hostname === host || r.status >= 400;
  } catch (err) {
    probe.hostVariant.error = (err as Error).message; // twin doesn't resolve: nothing duplicated
    probe.hostVariant.consistent = true;
  }
  return probe;
}
