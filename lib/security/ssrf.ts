import dns from "node:dns";
import net from "node:net";

/**
 * SSRF guard shared by every server-side fetch of a user- or provider-supplied
 * URL (website enrichment, audit crawler, link checker, TLS check).
 *
 * - http/https only, default ports (80/443) only, no credentials in the URL
 * - IP literals and internal hostnames are refused before any request
 * - every DNS answer is checked at *connect* time (see `guardedLookup`), so a
 *   rebinding hostname can't swap in a private IP after validation, and each
 *   redirect hop is re-validated by the caller
 */

export class BlockedUrlError extends Error {
  override name = "BlockedUrlError";
}

// ───────────── address checks ─────────────

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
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
    if (v === "::" || v === "::1") return false; // unspecified, loopback
    if (/^f[cd]/.test(v)) return false; // fc00::/7 unique local
    if (/^fe[89ab]/.test(v)) return false; // fe80::/10 link-local
    if (/^ff/.test(v)) return false; // multicast
    if (v.startsWith("2001:db8") || v.startsWith("64:ff9b") || v.startsWith("100::")) return false; // docs, NAT64, discard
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

type LookupAll = (hostname: string, options: dns.LookupAllOptions, cb: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void) => void;

/**
 * Builds a `net.LookupFunction` that refuses a hostname if *any* of its DNS
 * answers is non-public. `resolver` is injectable for tests.
 */
export function makeGuardedLookup(resolver: LookupAll = dns.lookup as unknown as LookupAll): net.LookupFunction {
  return (hostname, options, callback) => {
    resolver(hostname, { ...(options as dns.LookupOptions), all: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      const list = addresses ?? [];
      const bad = list.find((a) => !isPublicIp(a.address));
      if (!list.length || bad) {
        return callback(Object.assign(new BlockedUrlError(`Blocked address for ${hostname}`), { code: "EBLOCKED" }), "", 0);
      }
      if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

/** The lookup every guarded socket uses (HTTP requests and the TLS check). */
export const guardedLookup = makeGuardedLookup();
