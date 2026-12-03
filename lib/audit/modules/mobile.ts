import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, htmlPages, result, scoreFindings, type WeightedFinding } from "./helpers";

/**
 * Mobile-friendliness from PageSpeed (mobile run) plus the crawled HTML.
 * Lighthouse 13 no longer has font-size, tap-target or content-width audits;
 * tap targets come from the accessibility "target-size" check, and small text /
 * horizontal scrolling are listed as not checked rather than guessed.
 */
export const mobile: AuditModule = {
  id: "mobile",
  analyze(ctx) {
    if (!ctx.startUrl) return skippedModule("mobile", "The business has no website to check.");
    const m = ctx.psi?.mobile ?? null;
    const d = ctx.psi?.desktop ?? null;
    const home = htmlPages(ctx)[0] ?? null;
    if (!m && !home) return skippedModule("mobile", ctx.psi?.errors.mobile ?? "Neither the speed test nor the crawl could load the page.");
    const url = m?.finalUrl || home?.finalUrl || ctx.startUrl;
    const out: WeightedFinding[] = [];

    // ── viewport ──
    const viewportMeta = home?.facts.viewport ?? null;
    const noViewport = home ? !viewportMeta || !/width\s*=\s*device-width/i.test(viewportMeta) : m?.checks.viewport?.score === 0;
    if (noViewport) {
      out.push(
        finding({
          id: "no-mobile-viewport",
          severity: "critical",
          title: "Website isn't set up for mobile screens",
          whyItMatters: "Without a mobile viewport, phones show a shrunken desktop page. Visitors have to pinch and zoom to read anything, and most leave. Google ranks such sites lower on mobile.",
          howToFix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> and use a responsive (mobile-friendly) theme.',
          affectedUrls: [url],
          evidence: viewportMeta ? `Viewport: ${viewportMeta}` : "No viewport tag",
        }),
      );
    }
    const zoomBlocked = m?.checks.metaViewport?.score === 0 || (viewportMeta !== null && (/user-scalable\s*=\s*(no|0)/i.test(viewportMeta) || /maximum-scale\s*=\s*(1(\.0)?|0?\.\d+)\b/i.test(viewportMeta)));
    if (zoomBlocked) {
      out.push(
        finding({
          id: "zoom-disabled",
          severity: "medium",
          title: "Zooming is turned off on phones",
          whyItMatters: "People with weaker eyesight can't enlarge text or prices, so they struggle to read the site.",
          howToFix: "Remove user-scalable=no and maximum-scale=1 from the viewport tag.",
          affectedUrls: [url],
          evidence: viewportMeta,
        }),
      );
    }

    // ── tap targets ──
    if (m?.checks.targetSize?.score === 0) {
      out.push(
        finding({
          id: "tap-targets-small",
          severity: "medium",
          title: `Buttons and links are too small or too close together${m.checks.targetSize.items ? ` (${m.checks.targetSize.items} found)` : ""}`,
          whyItMatters: "On a phone, small or crowded buttons cause mis-taps, which is frustrating when someone is trying to call or book.",
          howToFix: "Make buttons and links at least 24×24 px (ideally 48×48 px) with space between them.",
          affectedUrls: [url],
        }),
      );
    }

    // ── speed on mobile ──
    const mp = m?.scores.performance ?? null;
    if (mp !== null && mp < 50) {
      out.push(
        finding({
          id: "slow-on-mobile",
          severity: "high",
          title: `Very slow on phones (speed score ${mp}/100)`,
          whyItMatters: "Most local customers search on their phone. A slow mobile site loses them to a competitor before your page even appears.",
          howToFix: "See the Performance section: compress images, enable caching and remove heavy plugins.",
          affectedUrls: [url],
        }),
      );
    } else if (mp !== null && mp < 75) {
      out.push(
        finding({
          id: "slow-on-mobile",
          severity: "medium",
          title: `Slow on phones (speed score ${mp}/100)`,
          whyItMatters: "Mobile visitors are less patient than desktop ones; every extra second costs enquiries.",
          howToFix: "See the Performance section for the biggest wins.",
          affectedUrls: [url],
        }),
      );
    }
    const dp = d?.scores.performance ?? null;
    if (mp !== null && dp !== null && dp - mp >= 30) {
      out.push(
        finding({
          id: "mobile-much-slower",
          severity: "info",
          title: `Much slower on mobile (${mp}) than desktop (${dp})`,
          whyItMatters: "The site was probably built and tested on a computer. Your customers mostly see the slow version.",
          howToFix: "Test on a real phone and optimise for mobile first.",
          affectedUrls: [url],
        }),
      );
    }

    // Half from the mobile speed score, half from the mobile-friendliness checks.
    const checks = scoreFindings(out.filter((f) => !f.id.startsWith("slow-on-mobile") && f.id !== "mobile-much-slower"));
    const score = mp === null ? checks : Math.round(checks * 0.5 + mp * 0.5);
    return result("mobile", out, {
      viewport: viewportMeta,
      mobileSpeed: mp,
      desktopSpeed: dp,
      tapTargetsOk: m?.checks.targetSize ? m.checks.targetSize.score !== 0 : null,
      zoomAllowed: !zoomBlocked,
      screenshots: ctx.psi?.screenshots ?? [],
      notChecked: ["Small text", "Horizontal scrolling"],
      errors: ctx.psi?.errors ?? {},
    }, score);
  },
};
