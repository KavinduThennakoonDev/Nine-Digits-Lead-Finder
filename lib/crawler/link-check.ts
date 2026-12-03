import pLimit from "p-limit";
import { isBlocked, safeFetch } from "@/lib/security/safe-fetch";
import { DEFAULT_HOST_INTERVAL_MS, throttled } from "./throttle";
import { isInternal, normalizePageUrl } from "./urls";

/**
 * Broken-link checker, resumable across serverless calls (state is plain JSON).
 * HEAD first, GET when a server refuses HEAD. Internal pages the crawler
 * already fetched are not requested again.
 */

export type LinkTarget = { url: string; foundOn: string[]; internal: boolean };

export type LinkOutcome = "ok" | "broken" | "redirect-loop" | "unverifiable" | "skipped";

export type LinkResult = LinkTarget & {
  status: number | null;
  outcome: LinkOutcome;
  error: string | null;
};

export type LinkCheckState = {
  queue: LinkTarget[];
  results: LinkResult[];
  /** unique links found but not checked because of the cap */
  notChecked: number;
  done: boolean;
};

export const MAX_LINK_CHECKS = 300;
export const LINK_CONCURRENCY = 10;
const FOUND_ON_CAP = 5;

/** Sites that refuse automated requests (login walls, 999s): a check would only produce false alarms. */
const UNCHECKABLE = /(^|\.)(facebook\.com|fb\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|tiktok\.com|wa\.me|whatsapp\.com|google\.[a-z.]+|goo\.gl|maps\.app\.goo\.gl|youtube\.com|youtu\.be|pinterest\.[a-z.]+|tripadvisor\.[a-z.]+|booking\.com)$/i;

export function isUncheckable(url: string): boolean {
  try {
    return UNCHECKABLE.test(new URL(url).hostname);
  } catch {
    return true;
  }
}

/**
 * Builds the queue from crawled pages. `crawled` maps normalised URL → HTTP
 * status for pages the crawler already fetched (their result is reused).
 */
export function startLinkCheck(
  pages: Array<{ url: string; links: string[] }>,
  crawled: Map<string, number>,
  hosts: string[],
  maxChecks = MAX_LINK_CHECKS,
): LinkCheckState {
  const targets = new Map<string, LinkTarget>();
  for (const p of pages) {
    for (const href of p.links) {
      const url = normalizePageUrl(href);
      if (!url) continue;
      const t = targets.get(url) ?? { url, foundOn: [], internal: isInternal(url, hosts) };
      if (t.foundOn.length < FOUND_ON_CAP && !t.foundOn.includes(p.url)) t.foundOn.push(p.url);
      targets.set(url, t);
    }
  }
  const results: LinkResult[] = [];
  const queue: LinkTarget[] = [];
  for (const t of targets.values()) {
    const status = crawled.get(t.url);
    if (status !== undefined) results.push({ ...t, status: status || null, outcome: classify(status || null, null), error: status ? null : "Could not be loaded" });
    else if (isUncheckable(t.url)) results.push({ ...t, status: null, outcome: "skipped", error: null });
    else queue.push(t);
  }
  // Internal links first: they matter most to the business.
  queue.sort((a, b) => Number(b.internal) - Number(a.internal));
  return { queue: queue.slice(0, maxChecks), results, notChecked: Math.max(0, queue.length - maxChecks), done: queue.length === 0 };
}

/** 401/403/429 and LinkedIn-style 999 mean "blocked us", not "broken". */
export function classify(status: number | null, error: string | null): LinkOutcome {
  if (status === null) {
    if (!error) return "broken";
    if (/too many redirects/i.test(error)) return "redirect-loop";
    if (/timed out|ETIMEDOUT|ECONNRESET|socket hang up/i.test(error)) return "unverifiable";
    return "broken"; // DNS failure, refused, TLS error
  }
  if (status === 401 || status === 403 || status === 429 || status === 999) return "unverifiable";
  return status >= 400 ? "broken" : "ok";
}

export async function checkLinksStep(
  input: LinkCheckState,
  opts: {
    userAgent: string;
    budgetMs: number;
    fetchPage?: typeof safeFetch;
    concurrency?: number;
    perHostIntervalMs?: number;
    timeoutMs?: number;
    now?: () => number;
    signal?: AbortSignal;
  },
): Promise<LinkCheckState> {
  const state: LinkCheckState = { ...input, queue: [...input.queue], results: [...input.results] };
  if (!state.queue.length) return { ...state, done: true };
  const now = opts.now ?? Date.now;
  const started = now();
  const fetchPage = opts.fetchPage ?? safeFetch;
  const interval = opts.perHostIntervalMs ?? DEFAULT_HOST_INTERVAL_MS;
  const limit = pLimit(opts.concurrency ?? LINK_CONCURRENCY);
  const base = { userAgent: opts.userAgent, signal: opts.signal, timeoutMs: opts.timeoutMs ?? 10_000, maxRedirects: 5, maxBytes: 64_000 };

  const check = async (t: LinkTarget): Promise<LinkResult> => {
    try {
      let r = await throttled(t.url, () => fetchPage(t.url, { ...base, method: "HEAD", accept: "*/*" }), interval);
      // Many servers answer HEAD wrongly (405/501/403/404): confirm with GET before calling it broken.
      if (r.status >= 400) r = await throttled(t.url, () => fetchPage(t.url, { ...base, method: "GET", accept: "*/*" }), interval);
      return { ...t, status: r.status, outcome: classify(r.status, null), error: null };
    } catch (err) {
      if (isBlocked(err)) return { ...t, status: null, outcome: "skipped", error: (err as Error).message };
      const msg = (err as Error).message;
      return { ...t, status: null, outcome: classify(null, msg), error: msg };
    }
  };

  const batch: LinkTarget[] = [];
  const running: Array<Promise<void>> = [];
  while (state.queue.length) {
    if (opts.signal?.aborted) break;
    if ((batch.length > 0 || state.results.length > input.results.length) && now() - started > opts.budgetMs) break;
    const t = state.queue.shift()!;
    batch.push(t);
    running.push(
      limit(async () => {
        state.results.push(await check(t));
      }),
    );
    // Launch at most one "wave" past the budget check at a time.
    if (running.length >= (opts.concurrency ?? LINK_CONCURRENCY)) {
      await Promise.all(running.splice(0));
    }
  }
  await Promise.all(running);
  state.done = state.queue.length === 0;
  return state;
}
