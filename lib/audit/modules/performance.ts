import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import type { PsiOpportunity, PsiSummary } from "../psi";
import { finding, result, type WeightedFinding } from "./helpers";

/** Google's Core Web Vitals thresholds: [good, poor]. */
export const THRESHOLDS = {
  lcpMs: [2500, 4000],
  tbtMs: [200, 600],
  cls: [0.1, 0.25],
  fcpMs: [1800, 3000],
  siMs: [3400, 5800],
  inpMs: [200, 500],
} as const;

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const mb = (b: number) => `${(b / 1_048_576).toFixed(1)} MB`;

/** Plain-language versions of the most common Lighthouse suggestions. */
const OPPORTUNITY_TEXT: Record<string, { title: string; fix: string }> = {
  "image-delivery-insight": { title: "Images are larger than they need to be", fix: "Resize photos to the size they are shown at and save them as WebP or AVIF (an image-optimisation plugin does this automatically)." },
  "modern-image-formats": { title: "Images use old, heavy formats", fix: "Convert JPEG/PNG photos to WebP or AVIF." },
  "uses-optimized-images": { title: "Images aren't compressed", fix: "Compress images before uploading, or use an image-optimisation plugin." },
  "offscreen-images": { title: "Images below the fold load straight away", fix: "Turn on lazy loading so images further down the page load only when needed." },
  "render-blocking-insight": { title: "Scripts and styles delay the first paint", fix: "Load non-essential CSS and JavaScript later (defer/async). A performance plugin can do this." },
  "render-blocking-resources": { title: "Scripts and styles delay the first paint", fix: "Load non-essential CSS and JavaScript later (defer/async)." },
  "unused-javascript": { title: "The page loads JavaScript it doesn't use", fix: "Remove unused plugins and widgets, and load scripts only on pages that need them." },
  "unused-css-rules": { title: "The page loads styling it doesn't use", fix: "Remove unused themes/plugins or use a tool that strips unused CSS." },
  "server-response-time": { title: "The server is slow to respond", fix: "Use page caching, a faster hosting plan, or a CDN such as Cloudflare." },
  "document-latency-insight": { title: "The server is slow to send the page", fix: "Enable page caching and compression, avoid redirects, and consider faster hosting or a CDN." },
  "lcp-discovery-insight": { title: "The main image is found late", fix: "Make sure the main (hero) image isn't lazy-loaded and is marked high priority." },
  "font-display-insight": { title: "Text is invisible while fonts load", fix: "Use font-display: swap so text shows immediately in a fallback font." },
  "cache-insight": { title: "Files aren't cached by browsers", fix: "Set long cache lifetimes for images, CSS and JavaScript (a caching plugin or CDN does this)." },
  "uses-long-cache-ttl": { title: "Files aren't cached by browsers", fix: "Set long cache lifetimes for static files." },
  "third-parties-insight": { title: "Third-party scripts slow the page", fix: "Remove chat widgets, trackers or embeds you don't need, or load them after the page." },
  "legacy-javascript-insight": { title: "Old JavaScript is sent to modern browsers", fix: "Ask your developer to stop shipping legacy polyfills to modern browsers." },
  "duplicated-javascript-insight": { title: "The same JavaScript is loaded twice", fix: "Remove duplicate libraries (often two plugins bundling the same one)." },
  "uses-text-compression": { title: "Files are sent uncompressed", fix: "Turn on gzip or Brotli compression on the server." },
  redirects: { title: "Redirects delay the page", fix: "Link straight to the final address of the page." },
  "network-dependency-tree-insight": { title: "Files load one after another instead of together", fix: "Preload key files and reduce chains of scripts loading other scripts." },
  "dom-size-insight": { title: "The page is very complex", fix: "Simplify page builders' nested sections and remove hidden content." },
};

function rate(value: number | null, [good, poor]: readonly [number, number]): "good" | "ni" | "poor" | null {
  if (value === null) return null;
  return value <= good ? "good" : value <= poor ? "ni" : "poor";
}

function opportunityFinding(o: PsiOpportunity, url: string): WeightedFinding {
  const t = OPPORTUNITY_TEXT[o.id];
  return finding({
    id: `opportunity-${o.id}`,
    severity: o.savingsMs >= 1000 ? "medium" : o.savingsMs >= 300 ? "low" : "info",
    title: `${t?.title ?? o.title} (could save about ${secs(o.savingsMs)})`,
    whyItMatters: "Every second of waiting loses visitors, especially on mobile data. Google also ranks faster pages higher.",
    howToFix: t?.fix ?? `Google's suggestion: “${o.title}”. Ask your web developer to apply it.`,
    affectedUrls: [url],
    evidence: o.displayValue,
    weight: Math.min(1, o.savingsMs / 2000),
  });
}

export const performance: AuditModule = {
  id: "performance",
  analyze(ctx) {
    if (!ctx.startUrl) return skippedModule("performance", "The business has no website to check.");
    const m = ctx.psi?.mobile ?? null;
    const d = ctx.psi?.desktop ?? null;
    if (!m && !d) return skippedModule("performance", ctx.psi?.errors.mobile ?? ctx.psi?.errors.desktop ?? "PageSpeed Insights isn't configured (PAGESPEED_API_KEY).");
    const main: PsiSummary = (m ?? d)!;
    const url = main.finalUrl || ctx.startUrl;
    const out: WeightedFinding[] = [];
    const device = main.strategy === "mobile" ? "on mobile" : "on desktop";

    const lcp = rate(main.metrics.lcpMs, THRESHOLDS.lcpMs);
    if (lcp && lcp !== "good") {
      out.push(
        finding({
          id: "lcp-slow",
          severity: lcp === "poor" ? "high" : "medium",
          title: `Main content takes ${secs(main.metrics.lcpMs!)} to appear ${device}`,
          whyItMatters: "Largest Contentful Paint is when the main part of the page shows up. Google counts anything over 2.5 s as slow, and many visitors give up before then.",
          howToFix: "Compress and resize the main image, use caching, and reduce scripts that load before the content.",
          affectedUrls: [url],
          evidence: `LCP ${secs(main.metrics.lcpMs!)} (good is under 2.5 s)`,
        }),
      );
    }
    const tbt = rate(main.metrics.tbtMs, THRESHOLDS.tbtMs);
    if (tbt && tbt !== "good") {
      out.push(
        finding({
          id: "tbt-high",
          severity: tbt === "poor" ? "high" : "medium",
          title: `The page freezes for ${Math.round(main.metrics.tbtMs!)} ms while loading ${device}`,
          whyItMatters: "While scripts run, taps and clicks don't respond. The site feels broken or laggy.",
          howToFix: "Remove unnecessary plugins, chat widgets and trackers, and load the rest after the page appears.",
          affectedUrls: [url],
          evidence: `Total Blocking Time ${Math.round(main.metrics.tbtMs!)} ms (good is under 200 ms)`,
        }),
      );
    }
    const cls = rate(main.metrics.cls, THRESHOLDS.cls);
    if (cls && cls !== "good") {
      out.push(
        finding({
          id: "cls-high",
          severity: cls === "poor" ? "high" : "medium",
          title: "Content jumps around while the page loads",
          whyItMatters: "When buttons and text shift as images or ads load, people tap the wrong thing and get frustrated.",
          howToFix: "Set a width and height on images and embeds, and reserve space for banners and ads.",
          affectedUrls: [url],
          evidence: `Cumulative Layout Shift ${main.metrics.cls!.toFixed(2)} (good is under 0.1)`,
        }),
      );
    }
    const fcp = rate(main.metrics.fcpMs, THRESHOLDS.fcpMs);
    if (fcp === "poor") {
      out.push(
        finding({
          id: "fcp-slow",
          severity: "medium",
          title: `Visitors stare at a blank screen for ${secs(main.metrics.fcpMs!)} ${device}`,
          whyItMatters: "Until something appears, visitors don't know the site is working and often hit back.",
          howToFix: "Use page caching and a CDN, and remove scripts that block the first paint.",
          affectedUrls: [url],
          evidence: `First Contentful Paint ${secs(main.metrics.fcpMs!)} (good is under 1.8 s)`,
        }),
      );
    }
    if (main.pageBytes && main.pageBytes > 3_000_000) {
      out.push(
        finding({
          id: "page-heavy",
          severity: main.pageBytes > 5_000_000 ? "high" : "medium",
          title: `The page is heavy (${mb(main.pageBytes)})`,
          whyItMatters: "Large pages are slow on mobile data and cost visitors money on prepaid plans.",
          howToFix: "Compress images and videos, and remove unused fonts, sliders and plugins. Aim for under 2 MB.",
          affectedUrls: [url],
        }),
      );
    }
    if (main.requests && main.requests > 120) {
      out.push(
        finding({
          id: "many-requests",
          severity: "low",
          title: `The page loads ${main.requests} separate files`,
          whyItMatters: "Each file is another round trip, which adds up on slow connections.",
          howToFix: "Combine or remove scripts, icons and fonts you don't need.",
          affectedUrls: [url],
        }),
      );
    }
    if (main.field?.overall === "SLOW") {
      out.push(
        finding({
          id: "field-slow",
          severity: "high",
          title: `Real visitors experience a slow site (${main.field.scope === "page" ? "this page" : "whole website"})`,
          whyItMatters: "This comes from Chrome users who actually visited the site over the last 28 days, and it's what Google uses for ranking.",
          howToFix: "Fix the speed issues listed here, then check again in a month as new visitor data comes in.",
          affectedUrls: [url],
          evidence: [main.field.lcp && `LCP ${secs(main.field.lcp.p75)}`, main.field.inp && `INP ${Math.round(main.field.inp.p75)} ms`, main.field.cls && `CLS ${main.field.cls.p75.toFixed(2)}`].filter(Boolean).join(" · "),
        }),
      );
    }
    for (const o of main.opportunities.slice(0, 4)) out.push(opportunityFinding(o, url));

    // Mobile matters most for small businesses' customers: weight it 70 / 30.
    const ms = m?.scores.performance ?? null;
    const ds = d?.scores.performance ?? null;
    const score = ms !== null && ds !== null ? Math.round(ms * 0.7 + ds * 0.3) : (ms ?? ds ?? 0);

    const metrics = (s: PsiSummary | null) => (s ? { score: s.scores.performance, ...s.metrics, pageBytes: s.pageBytes, requests: s.requests } : null);
    return result("performance", out, {
      mobile: metrics(m),
      desktop: metrics(d),
      field: main.field,
      opportunities: main.opportunities,
      errors: ctx.psi?.errors ?? {},
      lighthouseVersion: main.lighthouseVersion,
    }, score);
  },
};
