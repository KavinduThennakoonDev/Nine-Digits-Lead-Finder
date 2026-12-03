import { Throttle } from "@/lib/http";
import type { Socials, WebsiteSignals } from "@/types/business";
import { extractPage, pagesToVisit } from "./extract";
import { isAllowed, robotsFromResponse, type Robots } from "./robots";
import { BlockedUrlError, safeFetch, type FetchedPage } from "./safe-fetch";

export type CrawlResult = {
  emails: Array<{ value: string; source: string }>;
  phones: string[];
  whatsapp: string | null;
  socials: Socials;
  signals: WebsiteSignals;
  pagesFetched: number;
  /** pages skipped because robots.txt disallows them */
  skippedByRobots: number;
  error: string | null;
};

export type CrawlDeps = {
  fetchPage?: typeof safeFetch;
  userAgent: string;
  now?: Date;
  /** ms between requests to the same host (default 1000) */
  perHostIntervalMs?: number;
};

// 1 request/second per host, shared by every crawl in this server instance.
const g = globalThis as unknown as { __hostThrottles?: Map<string, Throttle>; __robotsCache?: Map<string, { robots: Robots; at: number }> };
const throttles = (g.__hostThrottles ??= new Map());
const robotsCache = (g.__robotsCache ??= new Map());
const ROBOTS_TTL_MS = 6 * 60 * 60 * 1000;

function throttleFor(host: string, interval: number): Throttle {
  let t = throttles.get(host);
  if (!t) {
    t = new Throttle(interval);
    throttles.set(host, t);
    if (throttles.size > 2000) throttles.delete(throttles.keys().next().value!); // bounded
  }
  return t;
}

function isHtml(p: FetchedPage): boolean {
  return p.status >= 200 && p.status < 300 && (/html|xml/i.test(p.contentType) || (!p.contentType && /<html|<body/i.test(p.body)));
}

/**
 * Crawls a business website: robots.txt, homepage, then up to 4 contact/about
 * pages. Never throws for site problems: an unreachable site is a result
 * (signals.reachable = false), which scoring treats as a weakness.
 */
export async function crawlWebsite(website: string, countryCode: string | null, deps: CrawlDeps, signal?: AbortSignal): Promise<CrawlResult> {
  const fetchPage = deps.fetchPage ?? safeFetch;
  const now = deps.now ?? new Date();
  const result: CrawlResult = {
    emails: [],
    phones: [],
    whatsapp: null,
    socials: {},
    signals: { reachable: false, checkedAt: now },
    pagesFetched: 0,
    skippedByRobots: 0,
    error: null,
  };

  let start: URL;
  try {
    start = new URL(website);
  } catch {
    result.error = "Invalid website URL";
    return result;
  }

  const get = (url: string, accept?: string) => {
    const host = new URL(url).hostname;
    return throttleFor(host, deps.perHostIntervalMs ?? 1000).run(() => {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      result.pagesFetched++;
      return fetchPage(url, { userAgent: deps.userAgent, signal, accept });
    });
  };

  const robotsFor = async (origin: string): Promise<Robots> => {
    const hit = robotsCache.get(origin);
    if (hit && Date.now() - hit.at < ROBOTS_TTL_MS) return hit.robots;
    // A DNS/connection failure here propagates: the site is reported unreachable and nothing is
    // crawled (RFC 9309 treats an unreachable robots.txt as "disallow all").
    const r = await get(`${origin}/robots.txt`, "text/plain,*/*;q=0.1");
    const robots = robotsFromResponse(r.status, r.body);
    robotsCache.set(origin, { robots, at: Date.now() });
    if (robotsCache.size > 2000) robotsCache.delete(robotsCache.keys().next().value!);
    return robots;
  };

  const emails = new Map<string, string>();
  const phones = new Set<string>();
  const merge = (page: FetchedPage) => {
    const x = extractPage(page.body, page.url, countryCode, now);
    for (const e of x.emails) if (!emails.has(e)) emails.set(e, page.url);
    for (const p of x.phones) phones.add(p);
    if (!result.whatsapp && x.whatsapp[0]) result.whatsapp = x.whatsapp[0];
    for (const [k, v] of Object.entries(x.socials) as Array<[keyof Socials, string]>) if (!result.socials[k]) result.socials[k] = v;
    return x;
  };

  try {
    let robots: Robots;
    try {
      robots = await robotsFor(start.origin);
    } catch (err) {
      // Many small-business sites only answer on http (or only on https): try the other scheme once.
      if (err instanceof BlockedUrlError || (err as Error).name === "AbortError") throw err;
      const alt = new URL(start.toString());
      alt.protocol = start.protocol === "https:" ? "http:" : "https:";
      robots = await robotsFor(alt.origin);
      start = alt;
    }
    if (!isAllowed(robots, start.pathname + start.search)) {
      result.skippedByRobots++;
      result.error = "robots.txt disallows crawling";
      return result;
    }
    const home = await get(start.toString());
    if (!isHtml(home)) {
      result.error = `Homepage returned HTTP ${home.status}`;
      return result;
    }
    const finalUrl = new URL(home.url);
    if (finalUrl.origin !== start.origin) robots = await robotsFor(finalUrl.origin);
    const first = merge(home);
    result.signals = { ...first.signals, hasSsl: finalUrl.protocol === "https:", reachable: true, checkedAt: now };

    for (const url of pagesToVisit(home.url, first.links)) {
      if (signal?.aborted) break;
      const u = new URL(url);
      if (!isAllowed(robots, u.pathname + u.search)) {
        result.skippedByRobots++;
        continue;
      }
      try {
        const page = await get(url);
        if (!isHtml(page)) continue;
        const x = merge(page);
        // a newer copyright on an inner page still counts
        if (x.signals.copyrightYear && (!result.signals.copyrightYear || x.signals.copyrightYear > result.signals.copyrightYear)) {
          result.signals.copyrightYear = x.signals.copyrightYear;
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") break;
        // one broken inner page doesn't fail the crawl
      }
      if (emails.size && phones.size && /contact/i.test(u.pathname)) break; // found what we came for
    }
  } catch (err) {
    if ((err as Error).name === "AbortError") result.error = "Timed out";
    else result.error = err instanceof BlockedUrlError ? `Blocked: ${err.message}` : `Unreachable: ${(err as Error).message}`;
  }

  result.emails = [...emails].slice(0, 10).map(([value, source]) => ({ value, source }));
  result.phones = [...phones].slice(0, 8);
  return result;
}
