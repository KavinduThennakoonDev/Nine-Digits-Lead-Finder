import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import type { Readable } from "node:stream";
import { assertFetchableUrl, BlockedUrlError, guardedLookup } from "./ssrf";

export { assertFetchableUrl, BlockedUrlError, isPublicIp } from "./ssrf";

/**
 * Fetches public web pages without letting a URL point us at internal
 * infrastructure (see ./ssrf.ts). Redirects are followed manually and every
 * hop is re-validated; there is a hard total deadline and a body cap (after
 * decompression).
 *
 * Defaults suit enrichment (8 s, 1 MB, 3 redirects). The audit crawler uses
 * AUDIT_LIMITS (10 s, 2 MB, 5 redirects).
 */

export const PAGE_TIMEOUT_MS = 8_000;
export const MAX_BYTES = 1_000_000;
export const MAX_REDIRECTS = 3;
export const AUDIT_LIMITS = { timeoutMs: 10_000, maxBytes: 2_000_000, maxRedirects: 5 } as const;

export type ResponseHeaders = Record<string, string | string[] | undefined>;

export type FetchedPage = {
  /** final URL after redirects */
  url: string;
  status: number;
  contentType: string;
  headers: ResponseHeaders;
  body: string;
  truncated: boolean;
  /** every hop before the final URL, in order */
  redirects: Array<{ url: string; status: number }>;
  elapsedMs: number;
};

export type SafeFetchOptions = {
  userAgent: string;
  signal?: AbortSignal;
  accept?: string;
  method?: "GET" | "HEAD";
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Injectable for tests: performs one request without following redirects. */
  transport?: Transport;
};

export type RawResponse = { status: number; headers: ResponseHeaders; body: string; truncated: boolean };
export type Transport = (
  url: URL,
  opts: { method: "GET" | "HEAD"; userAgent: string; signal?: AbortSignal; accept: string; timeoutMs: number; maxBytes: number },
) => Promise<RawResponse>;

const timedOut = () => Object.assign(new Error("Timed out"), { code: "ETIMEDOUT", name: "TimeoutError" });

/** One request over a guarded socket (DNS answers checked at connect time). */
export const nodeTransport: Transport = (url, opts) =>
  new Promise((resolveP, rejectP) => {
    const resolve = (v: RawResponse) => {
      clearTimeout(timer);
      resolveP(v);
    };
    const reject = (e: unknown) => {
      clearTimeout(timer);
      rejectP(e);
    };
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: opts.method,
        lookup: guardedLookup,
        headers: {
          "User-Agent": opts.userAgent,
          Accept: opts.accept,
          "Accept-Encoding": "gzip, deflate, br",
          "Accept-Language": "en;q=1, *;q=0.5",
        },
        timeout: opts.timeoutMs,
        signal: opts.signal,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ((status >= 300 && status < 400) || opts.method === "HEAD") {
          res.resume();
          return resolve({ status, headers: res.headers, body: "", truncated: false });
        }
        const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
        let stream: Readable = res;
        if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
        else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
        else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());

        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), truncated });
        };
        stream.on("data", (chunk: Buffer) => {
          if (truncated) return;
          size += chunk.length;
          if (size > opts.maxBytes) {
            truncated = true;
            chunks.push(chunk.subarray(0, chunk.length - (size - opts.maxBytes)));
            req.destroy();
            finish();
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", finish);
        stream.on("error", (e) => (truncated ? finish() : reject(e)));
      },
    );
    const timeout = () => req.destroy(timedOut());
    req.on("timeout", timeout);
    // Total deadline, not just idle time. (resolve/reject only run asynchronously, after this line.)
    const timer = setTimeout(timeout, opts.timeoutMs);
    req.on("error", reject);
    req.end();
  });

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions): Promise<FetchedPage> {
  let url = assertFetchableUrl(rawUrl);
  const transport = opts.transport ?? nodeTransport;
  const method = opts.method ?? "GET";
  const maxRedirects = opts.maxRedirects ?? MAX_REDIRECTS;
  const started = Date.now();
  const total = opts.timeoutMs ?? PAGE_TIMEOUT_MS;
  const redirects: FetchedPage["redirects"] = [];
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const remaining = total - (Date.now() - started);
    if (remaining <= 0) throw timedOut();
    const res = await transport(url, {
      method,
      userAgent: opts.userAgent,
      signal: opts.signal,
      accept: opts.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
      timeoutMs: remaining,
      maxBytes: opts.maxBytes ?? MAX_BYTES,
    });
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && typeof location === "string" && location) {
      if (hop === maxRedirects) throw new Error("Too many redirects");
      redirects.push({ url: url.toString(), status: res.status });
      // Re-validate every hop: a public site may redirect to an internal address.
      url = assertFetchableUrl(new URL(location, url).toString());
      continue;
    }
    return {
      url: url.toString(),
      status: res.status,
      contentType: String(res.headers["content-type"] ?? ""),
      headers: res.headers,
      body: res.body,
      truncated: res.truncated,
      redirects,
      elapsedMs: Date.now() - started,
    };
  }
  throw new Error("Too many redirects");
}

export function isBlocked(err: unknown): boolean {
  return err instanceof BlockedUrlError || (err as { code?: string })?.code === "EBLOCKED";
}
