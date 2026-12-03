import { randomBytes } from "node:crypto";
import { assertFetchableUrl, BlockedUrlError } from "@/lib/security/ssrf";

/**
 * Turns what staff type ("shop.lk", "http://WWW.Shop.lk/home?utm_source=x",
 * "  https://shop.lk/ ") into a URL the audit can fetch. Defaults to https and
 * keeps the path (some businesses only have a page on a larger site). Throws
 * BlockedUrlError for anything the SSRF guard refuses.
 */
export function normalizeAuditUrl(input: string): { url: string; domain: string } {
  let raw = input.trim();
  if (!raw) throw new BlockedUrlError("Enter a website address");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^:]+:\d/.test(raw)) throw new BlockedUrlError("Only http(s) URLs are fetched");
    raw = `https://${raw.replace(/^\/+/, "")}`;
  }
  const u = assertFetchableUrl(raw);
  u.hash = "";
  u.hostname = u.hostname.toLowerCase().replace(/\.$/, "");
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k);
  }
  return { url: u.toString(), domain: domainOf(u) };
}

/** Host without a leading "www.", lower-case: the key for the 24 h audit cache. */
export function domainOf(url: string | URL): string {
  const host = (typeof url === "string" ? new URL(url) : url).hostname.toLowerCase().replace(/\.$/, "");
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** 128 random bits, URL-safe (22 characters). */
export function newPublicSlug(): string {
  return randomBytes(16).toString("base64url");
}
