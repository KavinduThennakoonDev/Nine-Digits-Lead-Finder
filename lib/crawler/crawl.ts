import { safeFetch, isBlocked, type FetchedPage, type SafeFetchOptions } from "@/lib/security/safe-fetch";
import { isAllowed, type Robots } from "./robots";
import { robotsFor } from "./robots-cache";
import { DEFAULT_HOST_INTERVAL_MS, throttled } from "./throttle";
import { isInternal, isPageLike, normalizePageUrl, siteHosts } from "./urls";

/**
 * Breadth-first crawl of one website, resumable across serverless calls:
 * `CrawlState` is plain JSON, so a job can save it after each step and the
 * next call continues where the last one stopped. Respects robots.txt and the
 * shared 1 request/second per host limit. Never throws for site problems.
 */

export type CrawlState = {
  startUrl: string;
  /** set after the homepage is fetched (after redirects) */
  origin: string | null;
  hosts: string[];
  queue: string[];
  seen: string[];
  pagesDone: number;
  skippedByRobots: number;
  robots: Robots | null;
  robotsStatus: number | null;
  sitemaps: string[];
  /** fatal problem: nothing could be crawled */
  error: string | null;
  done: boolean;
};

export type CrawledPage<T> = {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  headers: FetchedPage["headers"];
  redirects: FetchedPage["redirects"];
  elapsedMs: number;
  bytes: number;
  truncated: boolean;
  depth: number;
  /** null for non-HTML or error pages */
  facts: T | null;
  error: string | null;
};

export type CrawlOptions<T> = {
  maxPages: number;
  /** stop starting new requests once this much time has passed in this step */
  budgetMs: number;
  userAgent: string;
  /** turns an HTML page into facts + the absolute links it contains */
  extract: (page: FetchedPage) => { facts: T; links: string[] };
  fetchPage?: typeof safeFetch;
  limits?: Pick<SafeFetchOptions, "timeoutMs" | "maxBytes" | "maxRedirects">;
  perHostIntervalMs?: number;
  signal?: AbortSignal;
  now?: () => number;
};

export function startCrawl(url: string): CrawlState {
  return {
    startUrl: url,
    origin: null,
    hosts: [],
    queue: [],
    seen: [],
    pagesDone: 0,
    skippedByRobots: 0,
    robots: null,
    robotsStatus: null,
    sitemaps: [],
    error: null,
    done: false,
  };
}

export function isHtmlPage(p: Pick<FetchedPage, "status" | "contentType" | "body">): boolean {
  return p.status >= 200 && p.status < 300 && (/html|xml/i.test(p.contentType) || (!p.contentType && /<html|<body/i.test(p.body)));
}

// Depth is encoded in the queue entry ("2 https://…") so the state stays a flat string list.
const enc = (depth: number, url: string) => `${depth} ${url}`;
const dec = (entry: string): [number, string] => {
  const i = entry.indexOf(" ");
  return [Number(entry.slice(0, i)), entry.slice(i + 1)];
};

export async function crawlStep<T>(input: CrawlState, opts: CrawlOptions<T>): Promise<{ state: CrawlState; pages: CrawledPage<T>[] }> {
  const state: CrawlState = { ...input, queue: [...input.queue], seen: [...input.seen], hosts: [...input.hosts], sitemaps: [...input.sitemaps] };
  const pages: CrawledPage<T>[] = [];
  if (state.done) return { state, pages };

  const now = opts.now ?? Date.now;
  const started = now();
  const fetchPage = opts.fetchPage ?? safeFetch;
  const interval = opts.perHostIntervalMs ?? DEFAULT_HOST_INTERVAL_MS;
  const seen = new Set(state.seen);
  const get = (url: string, accept?: string) =>
    throttled(
      url,
      () => {
        if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
        return fetchPage(url, { userAgent: opts.userAgent, signal: opts.signal, accept, ...opts.limits });
      },
      interval,
    );
  const loadRobots = async (origin: string) => {
    const info = await robotsFor(origin, get);
    state.robots = info.robots;
    state.robotsStatus = info.status;
    state.sitemaps = info.sitemaps.map((s) => normalizePageUrl(s)).filter((s): s is string => s !== null);
  };
  const enqueue = (url: string, depth: number) => {
    if (seen.has(url)) return;
    seen.add(url);
    state.queue.push(enc(depth, url));
  };

  // ── first step: robots.txt, then the homepage defines the site ──
  if (!state.origin) {
    let start: URL;
    try {
      start = new URL(state.startUrl);
    } catch {
      return { state: { ...state, error: "Invalid website URL", done: true }, pages };
    }
    try {
      try {
        await loadRobots(start.origin);
      } catch (err) {
        // Many small-business sites only answer on http (or only on https): try the other scheme once.
        if (isBlocked(err) || (err as Error).name === "AbortError") throw err;
        const alt = new URL(start.toString());
        alt.protocol = start.protocol === "https:" ? "http:" : "https:";
        await loadRobots(alt.origin);
        start = alt;
      }
      if (!isAllowed(state.robots!, start.pathname + start.search)) {
        return { state: { ...state, skippedByRobots: state.skippedByRobots + 1, error: "robots.txt disallows crawling", done: true }, pages };
      }
    } catch (err) {
      const msg = isBlocked(err) ? `Blocked: ${(err as Error).message}` : `Unreachable: ${(err as Error).message}`;
      return { state: { ...state, error: msg, done: true }, pages };
    }
    const home = normalizePageUrl(start.toString())!;
    seen.add(home);
    state.queue.unshift(enc(0, home));
  }

  // ── breadth-first loop ──
  while (state.queue.length && state.pagesDone < opts.maxPages) {
    if (opts.signal?.aborted) break;
    if (pages.length > 0 && now() - started > opts.budgetMs) break;
    const [depth, url] = dec(state.queue.shift()!);
    const u = new URL(url);
    if (state.robots && !isAllowed(state.robots, u.pathname + u.search)) {
      state.skippedByRobots++;
      continue;
    }
    state.pagesDone++;
    let page: FetchedPage;
    try {
      page = await get(url);
    } catch (err) {
      if ((err as Error).name === "AbortError") break;
      pages.push({ url, finalUrl: url, status: 0, contentType: "", headers: {}, redirects: [], elapsedMs: 0, bytes: 0, truncated: false, depth, facts: null, error: (err as Error).message });
      if (!state.origin) {
        state.error = isBlocked(err) ? `Blocked: ${(err as Error).message}` : `Unreachable: ${(err as Error).message}`;
        state.done = true;
        break;
      }
      continue;
    }

    const isHome = state.origin === null;
    if (isHome) {
      const final = new URL(page.url);
      state.origin = final.origin;
      state.hosts = siteHosts(final.hostname);
      // Redirected to another origin (e.g. http → https://www.): its robots.txt applies from now on.
      if (final.origin !== new URL(url).origin) {
        try {
          await loadRobots(final.origin);
        } catch {
          // keep the rules we have
        }
      }
    }

    const html = isHtmlPage(page);
    let facts: T | null = null;
    if (html) {
      const x = opts.extract(page);
      facts = x.facts;
      for (const href of x.links) {
        const n = normalizePageUrl(href, page.url);
        if (!n || !isInternal(n, state.hosts) || !isPageLike(new URL(n))) continue;
        enqueue(n, depth + 1);
      }
    }
    pages.push({
      url,
      finalUrl: page.url,
      status: page.status,
      contentType: page.contentType,
      headers: page.headers,
      redirects: page.redirects,
      elapsedMs: page.elapsedMs,
      bytes: Buffer.byteLength(page.body),
      truncated: page.truncated,
      depth,
      facts,
      error: null,
    });
    // the final URL of a redirect counts as seen too
    const fin = normalizePageUrl(page.url);
    if (fin) seen.add(fin);

    if (isHome && !html) {
      state.error = `Homepage returned HTTP ${page.status}`;
      state.done = true;
      break;
    }
  }

  state.seen = [...seen];
  if (!state.queue.length || state.pagesDone >= opts.maxPages) state.done = true;
  return { state, pages };
}
