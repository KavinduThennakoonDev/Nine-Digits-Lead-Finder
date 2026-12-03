import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import zlib from "node:zlib";
import type { Readable } from "node:stream";

/**
 * Fetches public web pages for enrichment without letting a business's
 * "website" point us at internal infrastructure (SSRF):
 * - http/https only, default ports (80/443) only, no credentials in the URL
 * - every DNS answer is checked at *connect* time (custom `lookup`), so a
 *   rebinding hostname can't swap in a private IP after validation
 * - redirects are followed manually (max 3) and each hop is re-validated
 * - hard timeout (8 s) and body cap (1 MB, after decompression)
 */

export const PAGE_TIMEOUT_MS = 8_000;
export const MAX_BYTES = 1_000_000;
export const MAX_REDIRECTS = 3;

export class BlockedUrlError extends Error {}

export type FetchedPage = {
  url: string; // final URL after redirects
  status: number;
  contentType: string;
  body: string;
  truncated: boolean;
};

// ───────────── address checks ─────────────

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}
const V4_BLOCKS: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local / cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return !V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    if (v === "::" || v === "::1") return false;
    if (/^f[cd]/.test(v)) return false; // fc00::/7 unique local
    if (/^fe[89ab]/.test(v)) return false; // fe80::/10 link-local
    if (/^ff/.test(v)) return false; // multicast
    if (v.startsWith("2001:db8") || v.startsWith("64:ff9b") || v.startsWith("100::")) return false;
    return true;
  }
  return false;
}

/** Validates a URL before any request. Throws BlockedUrlError. */
export function assertFetchableUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BlockedUrlError("Invalid URL");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BlockedUrlError("Only http(s) URLs are fetched");
  if (u.username || u.password) throw new BlockedUrlError("URLs with credentials are not fetched");
  if (u.port && !((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443"))) {
    throw new BlockedUrlError("Non-standard ports are not fetched");
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicIp(host)) throw new BlockedUrlError("Private address");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) {
    throw new BlockedUrlError("Internal hostname");
  }
  return u;
}

/** dns.lookup wrapper used by the socket: refuses non-public answers. */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = (addresses as unknown as dns.LookupAddress[]) ?? [];
    const bad = list.find((a) => !isPublicIp(a.address));
    if (!list.length || bad) {
      return callback(Object.assign(new BlockedUrlError(`Blocked address for ${hostname}`), { code: "EBLOCKED" }), "", 0);
    }
    if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

// ───────────── request ─────────────

function requestOnce(
  url: URL,
  opts: { userAgent: string; signal?: AbortSignal; accept: string; timeoutMs: number; maxBytes: number },
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string; truncated: boolean }> {
  return new Promise((resolveP, rejectP) => {
    const resolve = (v: { status: number; headers: http.IncomingHttpHeaders; body: string; truncated: boolean }) => {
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
        method: "GET",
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
        if (status >= 300 && status < 400) {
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
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), truncated });
        };
        stream.on("end", finish);
        stream.on("error", (e) => (truncated ? finish() : reject(e)));
      },
    );
    const timeout = () => req.destroy(Object.assign(new Error("Timed out"), { code: "ETIMEDOUT" }));
    req.on("timeout", timeout);
    // Total deadline, not just idle time. (resolve/reject only run asynchronously, after this line.)
    const timer = setTimeout(timeout, opts.timeoutMs);
    req.on("error", reject);
    req.end();
  });
}

export async function safeFetch(
  rawUrl: string,
  opts: { userAgent: string; signal?: AbortSignal; accept?: string; timeoutMs?: number; maxBytes?: number },
): Promise<FetchedPage> {
  let url = assertFetchableUrl(rawUrl);
  const started = Date.now();
  const total = opts.timeoutMs ?? PAGE_TIMEOUT_MS;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remaining = total - (Date.now() - started);
    if (remaining <= 0) throw Object.assign(new Error("Timed out"), { code: "ETIMEDOUT" });
    const res = await requestOnce(url, {
      userAgent: opts.userAgent,
      signal: opts.signal,
      accept: opts.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
      timeoutMs: remaining,
      maxBytes: opts.maxBytes ?? MAX_BYTES,
    });
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      if (hop === MAX_REDIRECTS) throw new Error("Too many redirects");
      url = assertFetchableUrl(new URL(res.headers.location, url).toString());
      continue;
    }
    return {
      url: url.toString(),
      status: res.status,
      contentType: String(res.headers["content-type"] ?? ""),
      body: res.body,
      truncated: res.truncated,
    };
  }
  throw new Error("Too many redirects");
}
