/** URL helpers shared by the crawler, link checker and audit. */

/** File types that are never crawled as pages (still link-checked). */
const NON_PAGE_EXT = /\.(?:pdf|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|mp[34]|m4[av]|mov|avi|webm|wav|ogg|zip|rar|7z|gz|tar|exe|dmg|apk|docx?|xlsx?|pptx?|csv|txt|xml|json|js|css|woff2?|ttf|eot)$/i;

export function isPageLike(url: URL): boolean {
  return !NON_PAGE_EXT.test(url.pathname);
}

/** "www.shop.lk" and "shop.lk" are the same site. */
export function siteHosts(host: string): string[] {
  const h = host.toLowerCase();
  return h.startsWith("www.") ? [h, h.slice(4)] : [h, `www.${h}`];
}

/**
 * Canonical form used for de-duplication: http(s) only, lower-case host, no
 * default port, no fragment, no tracking parameters. Returns null for anything
 * that isn't a fetchable web URL (mailto:, tel:, javascript:, …).
 */
export function normalizePageUrl(href: string, base?: string | URL): string | null {
  let u: URL;
  try {
    u = new URL(href.trim(), base);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  u.hash = "";
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443")) u.port = "";
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$|mc_eid$|_ga$)/i.test(k)) u.searchParams.delete(k);
  }
  return u.toString();
}

export function isInternal(url: string, hosts: string[]): boolean {
  try {
    return hosts.includes(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}
