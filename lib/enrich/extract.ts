import * as cheerio from "cheerio";
import { findPhoneNumbersInText, type CountryCode } from "libphonenumber-js";
import { toE164 } from "@/lib/phone";
import { hostOf, isPlausibleEmail, normalizeWebsite } from "@/lib/url";
import type { Socials, WebsiteSignals } from "@/types/business";

/** Everything we pull out of one HTML page. Pure: no network. */
export type PageExtract = {
  emails: string[];
  phones: string[];
  whatsapp: string[];
  socials: Socials;
  links: string[]; // same-site contact/about candidates (absolute URLs)
  signals: Omit<WebsiteSignals, "hasSsl" | "reachable" | "checkedAt">;
};

const PLACEHOLDER_EMAIL_DOMAINS = [
  "example.com", "example.org", "example.net", "domain.com", "yourdomain.com", "email.com", "yoursite.com",
  "sentry.io", "sentry-next.wixpress.com", "wixpress.com", "sentry.wixpress.com", "godaddy.com", "mysite.com",
  "company.com", "test.com", "website.com",
];
const PLACEHOLDER_LOCALS = /^(name|your\.?name|yourname|email|user|username|someone|john\.?doe|jane\.?doe|test|xxx+)$/;
const FILE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|css|js|mjs|json|woff2?|ttf|eot|mp4|webm|pdf)$/i;

export function cleanEmail(raw: string): string | null {
  const v = raw
    .trim()
    .replace(/^mailto:/i, "")
    .split("?")[0]
    .replace(/^[<("'\s]+|[>)"'.,;:\s]+$/g, "")
    .toLowerCase();
  let decoded = v;
  try {
    decoded = decodeURIComponent(v);
  } catch {
    /* keep */
  }
  if (!isPlausibleEmail(decoded)) return null;
  if (FILE_EXT.test(decoded) || /@\d+x\./.test(decoded)) return null; // logo@2x.png
  const [local, domain] = decoded.split("@");
  if (PLACEHOLDER_LOCALS.test(local)) return null;
  if (PLACEHOLDER_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return null;
  if (/^[0-9a-f]{24,}$/.test(local)) return null; // tracking hashes (e.g. Sentry DSNs)
  return decoded;
}

/** Cloudflare email protection: hex string, first byte is the XOR key. */
export function decodeCfEmail(hex: string): string | null {
  if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

const EMAIL_IN_TEXT = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
// "info [at] shop [dot] lk", "info(at)shop(dot)lk", "info at shop dot lk" (bracketed only, to avoid prose)
const OBFUSCATED = /([a-z0-9._%+-]+)\s*[[({]\s*at\s*[\])}]\s*([a-z0-9-]+(?:\s*[[({]\s*dot\s*[\])}]\s*[a-z0-9-]+)+)/gi;

export function emailsFromText(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(EMAIL_IN_TEXT)) {
    const e = cleanEmail(m[0]);
    if (e) out.add(e);
  }
  for (const m of text.matchAll(OBFUSCATED)) {
    const domain = m[2].replace(/\s*[[({]\s*dot\s*[\])}]\s*/gi, ".");
    const e = cleanEmail(`${m[1]}@${domain}`);
    if (e) out.add(e);
  }
  return [...out];
}

/** wa.me/94771234567, api.whatsapp.com/send?phone=94771234567 → E.164 */
export function whatsappFromUrl(href: string, countryCode: string | null): string | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  let digits: string | null = null;
  if (host === "wa.me") digits = u.pathname.replace(/\D/g, "");
  else if (host === "api.whatsapp.com" || host === "web.whatsapp.com" || host === "whatsapp.com") digits = (u.searchParams.get("phone") ?? "").replace(/\D/g, "");
  if (!digits || digits.length < 8) return null;
  return toE164(`+${digits}`, countryCode);
}

const SOCIAL_PATTERNS: Array<{ key: keyof Socials; host: RegExp; path: RegExp; reject?: RegExp }> = [
  {
    key: "facebook",
    host: /(^|\.)(facebook|fb)\.com$/,
    path: /^\/(?:profile\.php\?id=\d+|(?:pg\/)?[\w.\-]{2,})/,
    reject: /^\/(sharer|share|plugins|tr|dialog|login|events|groups\/?$|watch|photo|hashtag|policies|privacy|help|home\.php)/i,
  },
  { key: "instagram", host: /(^|\.)instagram\.com$/, path: /^\/[\w.]{2,30}\/?$/, reject: /^\/(p|reel|reels|explore|accounts|stories|tv)\b/i },
  { key: "linkedin", host: /(^|\.)linkedin\.com$/, path: /^\/(company|in|school)\/[\w\-%.]{2,}/, reject: /^\/(shareArticle|sharing)/i },
  { key: "tiktok", host: /(^|\.)tiktok\.com$/, path: /^\/@[\w.]{2,}/ },
  { key: "youtube", host: /(^|\.)youtube\.com$/, path: /^\/(channel\/|c\/|user\/|@)[\w\-.]{2,}/ },
  { key: "x", host: /(^|\.)(twitter|x)\.com$/, path: /^\/[A-Za-z0-9_]{1,15}\/?$/, reject: /^\/(intent|share|home|search|hashtag|i)\b/i },
];

export function socialFromUrl(href: string): { key: keyof Socials; url: string } | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const pathQ = u.pathname + (u.pathname === "/profile.php" ? u.search : "");
  for (const p of SOCIAL_PATTERNS) {
    if (!p.host.test(host)) continue;
    if (p.reject?.test(pathQ) || !p.path.test(pathQ)) return null;
    const clean = new URL(`https://${host.replace(/^(m|mobile|web|business)\./, "www.")}${pathQ}`);
    const url = clean.toString().replace(/\/$/, "");
    return { key: p.key, url };
  }
  return null;
}

const CONTACT_WORDS =
  /contact|about|reach us|get in touch|find us|kontakt|contacto|contato|contatti|nous contacter|à propos|a propos|über uns|ueber uns|impressum|sobre|chi siamo|over ons|お問い合わせ|会社概要|联系|關於|关于|اتصل|تواصل|من نحن|संपर्क|हमारे बारे|සම්බන්ධ|අප ගැන|தொடர்பு|எங்களை பற்றி|liên hệ|hubungi|tentang kami|iletişim|hakkımızda/i;

export const DEFAULT_CONTACT_PATHS = ["/contact", "/contact-us", "/about", "/about-us"];

function sameSite(a: string | null, b: string | null): boolean {
  return Boolean(a && b && a.replace(/^www\./, "") === b.replace(/^www\./, ""));
}

function copyrightYear(text: string, now: Date): number | null {
  const years: number[] = [];
  const re = /(?:©|\(c\)|copyright)\s*(?:[^0-9]{0,30})?((?:19|20)\d{2})(?:\s*[-–—]\s*((?:19|20)\d{2}))?/gi;
  for (const m of text.matchAll(re)) years.push(Number(m[2] ?? m[1]));
  const valid = years.filter((y) => y >= 1995 && y <= now.getFullYear() + 1);
  return valid.length ? Math.max(...valid) : null;
}

export function extractPage(html: string, pageUrl: string, countryCode: string | null, now = new Date()): PageExtract {
  const $ = cheerio.load(html);
  const base = new URL(pageUrl);
  const emails = new Set<string>();
  const phones = new Set<string>();
  const whatsapp = new Set<string>();
  const socials: Socials = {};
  const links: string[] = [];

  $("[data-cfemail]").each((_, el) => {
    const d = decodeCfEmail($(el).attr("data-cfemail") ?? "");
    const e = d && cleanEmail(d);
    if (e) emails.add(e);
  });
  $("a[href*='/cdn-cgi/l/email-protection#']").each((_, el) => {
    const d = decodeCfEmail(($(el).attr("href") ?? "").split("#")[1] ?? "");
    const e = d && cleanEmail(d);
    if (e) emails.add(e);
  });

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (/^mailto:/i.test(href)) {
      for (const part of href.replace(/^mailto:/i, "").split("?")[0].split(/[,;]/)) {
        const e = cleanEmail(part);
        if (e) emails.add(e);
      }
      return;
    }
    if (/^tel:/i.test(href)) {
      let raw = href.slice(4);
      try {
        raw = decodeURIComponent(raw);
      } catch {
        /* keep */
      }
      const p = toE164(raw, countryCode);
      if (p) phones.add(p);
      return;
    }
    let abs: URL;
    try {
      abs = new URL(href, base);
    } catch {
      return;
    }
    const wa = whatsappFromUrl(abs.toString(), countryCode);
    if (wa) {
      whatsapp.add(wa);
      return;
    }
    const social = socialFromUrl(abs.toString());
    if (social) {
      if (!socials[social.key]) socials[social.key] = social.url;
      return;
    }
    if ((abs.protocol === "http:" || abs.protocol === "https:") && sameSite(abs.hostname, base.hostname)) {
      const text = `${$(el).text()} ${$(el).attr("title") ?? ""} ${abs.pathname}`;
      if (CONTACT_WORDS.test(text) && abs.pathname !== base.pathname) {
        abs.hash = "";
        const s = abs.toString();
        if (!links.includes(s)) links.push(s);
      }
    }
  });

  const rawHtml = html;
  $("script, style, noscript, template, svg").remove();
  const text = $("body").text().replace(/\s+/g, " ");
  for (const e of emailsFromText(text)) emails.add(e);

  // Phone numbers in visible text: only ones libphonenumber considers valid.
  const region = (countryCode?.toUpperCase() || undefined) as CountryCode | undefined;
  try {
    for (const f of findPhoneNumbersInText(text.slice(0, 200_000), region ? { defaultCountry: region } : undefined)) {
      if (f.number.isValid()) phones.add(f.number.number);
      if (phones.size >= 8) break;
    }
  } catch {
    /* ignore odd input */
  }

  const viewport = $("meta[name='viewport' i]").attr("content") ?? "";
  const title = $("title").first().text().replace(/\s+/g, " ").trim().slice(0, 200) || null;
  const footerText = $("footer").text().replace(/\s+/g, " ");

  return {
    emails: [...emails],
    phones: [...phones],
    whatsapp: [...whatsapp],
    socials,
    links,
    signals: {
      mobileViewport: /width\s*=\s*device-width/i.test(viewport),
      hasFacebookPixel: /connect\.facebook\.net\/[^"']*fbevents\.js|fbq\(\s*['"]init/i.test(rawHtml),
      hasGoogleAnalytics: /google-analytics\.com\/(analytics|ga)\.js|googletagmanager\.com\/gtag\/js\?id=(G|UA)-|gtag\(\s*['"]config['"]\s*,\s*['"](G|UA)-/i.test(rawHtml),
      hasGtm: /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,}/.test(rawHtml),
      copyrightYear: copyrightYear(footerText, now) ?? copyrightYear(text, now),
      title,
    },
  };
}

/** Homepage first, then discovered contact/about links, then default paths. Max 4 extra. */
export function pagesToVisit(homepage: string, discovered: string[], max = 4): string[] {
  const home = new URL(homepage);
  const out: string[] = [];
  const seen = new Set([home.pathname.replace(/\/$/, "") || "/"]);
  const add = (u: string) => {
    let parsed: URL;
    try {
      parsed = new URL(u, home);
    } catch {
      return;
    }
    if (!sameSite(parsed.hostname, home.hostname)) return;
    const key = parsed.pathname.replace(/\/$/, "") || "/";
    if (seen.has(key) || out.length >= max) return;
    seen.add(key);
    parsed.hash = "";
    out.push(parsed.toString());
  };
  discovered.forEach(add);
  DEFAULT_CONTACT_PATHS.forEach((p) => add(new URL(p, home.origin).toString()));
  return out;
}

export function websiteHost(url: string | null): string | null {
  return hostOf(normalizeWebsite(url));
}
