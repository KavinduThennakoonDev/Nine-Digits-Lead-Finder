import * as cheerio from "cheerio";
import type { FetchedPage, ResponseHeaders } from "@/lib/security/safe-fetch";
import { normalizePageUrl } from "@/lib/crawler/urls";
import { extractPage } from "@/lib/enrich/extract";
import type { Socials } from "@/types/business";

/**
 * Everything the audit needs from one HTML page, as compact JSON. Pages are
 * reduced to facts during the crawl step so the raw HTML never has to be
 * stored between serverless calls.
 */
export type PageFacts = {
  url: string;
  title: string | null;
  titleCount: number;
  metaDescription: string | null;
  metaDescriptionCount: number;
  h1: string[];
  /** heading levels in document order (capped) */
  headings: number[];
  images: number;
  imagesNoAlt: string[];
  imagesNoAltCount: number;
  canonical: string | null;
  noindex: boolean;
  og: { title: boolean; description: boolean; image: boolean };
  twitterCard: boolean;
  jsonLdTypes: string[];
  jsonLdInvalid: number;
  lang: string | null;
  favicon: boolean;
  viewport: string | null;
  wordCount: number;
  /** absolute, normalised link targets (capped) */
  links: string[];
  /** http:// resources loaded by an https page */
  mixedContent: string[];
  hreflang: Array<{ lang: string; href: string }>;
  hasForm: boolean;
  hasTelLink: boolean;
  hasWhatsAppLink: boolean;
  generator: string | null;
  scriptSrcs: string[];
  /** text snippets used for NAP (name/address/phone) matching */
  phonesText: string[];
  /** first and last ~1,000 characters of visible text (addresses usually sit in the footer) */
  textEdges: string;
  /** from the enrichment extractor (same rules as "Enrich") */
  contacts: { emails: string[]; phones: string[]; whatsapp: string[]; socials: Socials };
  signals: { hasFacebookPixel: boolean; hasGoogleAnalytics: boolean; hasGtm: boolean; copyrightYear: number | null };
  /** detected website platforms / frameworks */
  tech: string[];
};

/** Platform fingerprints, checked against the raw HTML. Order = display priority. */
const TECH: Array<[string, RegExp]> = [
  ["WordPress", /wp-content\/|wp-includes\/|<meta[^>]+generator[^>]+WordPress/i],
  ["WooCommerce", /woocommerce/i],
  ["Elementor", /elementor/i],
  ["Wix", /static\.wixstatic\.com|wix-code|<meta[^>]+generator[^>]+Wix/i],
  ["Shopify", /cdn\.shopify\.com|Shopify\.theme/i],
  ["Squarespace", /static1\.squarespace\.com|squarespace-cdn/i],
  ["Webflow", /webflow\.(js|css|com)|data-wf-page/i],
  ["GoDaddy Website Builder", /img1\.wsimg\.com|godaddy.*website.?builder/i],
  ["Weebly", /weebly\.com|editmysite\.com/i],
  ["Joomla", /<meta[^>]+generator[^>]+Joomla|\/media\/jui\//i],
  ["Drupal", /<meta[^>]+generator[^>]+Drupal|drupal-settings-json|\/sites\/default\/files\//i],
  ["Blogger", /blogger\.com|blogspot\.com/i],
  ["Next.js", /\/_next\/static\//i],
  ["Nuxt", /\/_nuxt\//i],
  ["Gatsby", /___gatsby/i],
  ["Framer", /framerusercontent\.com|framer\.com\/m\//i],
];

export function detectTech(html: string, generator: string | null): string[] {
  const hits = TECH.filter(([, re]) => re.test(html)).map(([name]) => name);
  if (generator && !hits.some((h) => generator.toLowerCase().includes(h.toLowerCase().split(" ")[0]))) hits.push(generator.split(/\s+/).slice(0, 2).join(" "));
  return [...new Set(hits)].slice(0, 8);
}

const MAX_LINKS = 150;
const clean = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

function header(h: ResponseHeaders, name: string): string {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v.join(", ") : (v ?? "");
}

function jsonLdTypesOf(node: unknown, out: Set<string>, depth = 0): void {
  if (!node || typeof node !== "object" || depth > 6) return;
  if (Array.isArray(node)) {
    for (const n of node) jsonLdTypesOf(n, out, depth + 1);
    return;
  }
  const o = node as Record<string, unknown>;
  const t = o["@type"];
  if (typeof t === "string") out.add(t);
  else if (Array.isArray(t)) for (const x of t) if (typeof x === "string") out.add(x);
  if (o["@graph"]) jsonLdTypesOf(o["@graph"], out, depth + 1);
}

export function extractPageFacts(page: Pick<FetchedPage, "url" | "body" | "headers">, countryCode: string | null = null): { facts: PageFacts; links: string[] } {
  const $ = cheerio.load(page.body);
  const base = page.url;
  const https = base.startsWith("https:");

  const metaDesc = $('meta[name="description" i]');
  const robotsMeta = [...$('meta[name="robots" i], meta[name="googlebot" i]').map((_, el) => $(el).attr("content") ?? "")].join(",");
  const xRobots = header(page.headers ?? {}, "x-robots-tag");

  const headings: number[] = [];
  $("h1, h2, h3, h4, h5, h6").each((_, el) => {
    if (headings.length < 100) headings.push(Number(el.tagName.slice(1)));
  });

  const imgs = $("img");
  const noAlt: string[] = [];
  let noAltCount = 0;
  imgs.each((_, el) => {
    const alt = $(el).attr("alt");
    // alt="" is valid for decorative images; a missing attribute is not
    if (alt === undefined) {
      noAltCount++;
      const src = $(el).attr("src") ?? $(el).attr("data-src") ?? "";
      const abs = normalizePageUrl(src, base);
      if (abs && noAlt.length < 20) noAlt.push(abs);
    }
  });

  const types = new Set<string>();
  let invalid = 0;
  $('script[type="application/ld+json" i]').each((_, el) => {
    try {
      jsonLdTypesOf(JSON.parse($(el).text()), types);
    } catch {
      invalid++;
    }
  });

  const links = new Set<string>();
  let hasTel = false;
  let hasWa = false;
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (/^tel:/i.test(href)) hasTel = true;
    if (/^(https?:\/\/)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|web\.whatsapp\.com)\//i.test(href) || /^whatsapp:/i.test(href)) hasWa = true;
    if (links.size >= MAX_LINKS) return;
    const n = normalizePageUrl(href, base);
    if (n) links.add(n);
  });

  const mixed: string[] = [];
  if (https) {
    $("img[src], script[src], link[rel~='stylesheet'][href], iframe[src], source[src], video[src], audio[src]").each((_, el) => {
      const v = ($(el).attr("src") ?? $(el).attr("href") ?? "").trim();
      if (/^http:\/\//i.test(v) && mixed.length < 20) mixed.push(v);
    });
  }

  const hreflang = [...$('link[rel="alternate" i][hreflang]').map((_, el) => ({ lang: clean($(el).attr("hreflang")), href: clean($(el).attr("href")) }))].slice(0, 30);

  const scriptSrcs = [...$("script[src]").map((_, el) => $(el).attr("src") ?? "")].filter(Boolean).slice(0, 40);

  // Body text for word count: drop scripts, styles and navigation chrome.
  const body = $("body").clone();
  body.find("script, style, noscript, svg, template").remove();
  const text = clean(body.text());
  const wordCount = text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;

  const phonesText = [...new Set(text.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) ?? [])].slice(0, 10);

  const canonicalHref = $('link[rel="canonical" i]').attr("href");
  const enrich = extractPage(page.body, base, countryCode);
  const generator = clean($('meta[name="generator" i]').attr("content")) || null;

  const facts: PageFacts = {
    url: base,
    title: clean($("title").first().text()) || null,
    titleCount: $("title").length,
    metaDescription: clean(metaDesc.first().attr("content")) || null,
    metaDescriptionCount: metaDesc.length,
    h1: [...$("h1").map((_, el) => clean($(el).text()).slice(0, 160))],
    headings,
    images: imgs.length,
    imagesNoAlt: noAlt,
    imagesNoAltCount: noAltCount,
    canonical: canonicalHref ? normalizePageUrl(canonicalHref, base) : null,
    noindex: /noindex/i.test(robotsMeta) || /noindex/i.test(xRobots),
    og: {
      title: $('meta[property="og:title" i]').length > 0,
      description: $('meta[property="og:description" i]').length > 0,
      image: $('meta[property="og:image" i]').length > 0,
    },
    twitterCard: $('meta[name="twitter:card" i]').length > 0,
    jsonLdTypes: [...types].slice(0, 20),
    jsonLdInvalid: invalid,
    lang: clean($("html").attr("lang")) || null,
    favicon: $('link[rel~="icon" i], link[rel="shortcut icon" i], link[rel="apple-touch-icon" i]').length > 0,
    viewport: clean($('meta[name="viewport" i]').attr("content")) || null,
    wordCount,
    links: [...links],
    mixedContent: mixed,
    hreflang,
    hasForm: $("form").length > 0,
    hasTelLink: hasTel,
    hasWhatsAppLink: hasWa,
    generator,
    scriptSrcs,
    phonesText,
    textEdges: text.length > 2000 ? `${text.slice(0, 1000)} … ${text.slice(-1000)}` : text,
    contacts: { emails: enrich.emails.slice(0, 10), phones: enrich.phones.slice(0, 10), whatsapp: enrich.whatsapp.slice(0, 5), socials: enrich.socials },
    signals: {
      hasFacebookPixel: Boolean(enrich.signals.hasFacebookPixel),
      hasGoogleAnalytics: Boolean(enrich.signals.hasGoogleAnalytics),
      hasGtm: Boolean(enrich.signals.hasGtm),
      copyrightYear: enrich.signals.copyrightYear ?? null,
    },
    tech: detectTech(page.body, generator),
  };
  return { facts, links: facts.links };
}
