import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, htmlPages, noSiteReason, plural, result, type WeightedFinding } from "./helpers";

const HREFLANG = /^(x-default|[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|\d{3}))?)$/i;

export const technicalSeo: AuditModule = {
  id: "technicalSeo",
  analyze(ctx) {
    const reason = noSiteReason(ctx);
    if (reason) return skippedModule("technicalSeo", reason);
    const all = ctx.crawl!.pages;
    const pages = htmlPages(ctx);
    const t = ctx.technical;
    const home = all[0];
    const out: WeightedFinding[] = [];
    const n = all.length;

    // ── robots.txt ──
    const robotsStatus = t?.robots.status ?? ctx.crawl!.state.robotsStatus;
    if (robotsStatus !== null && robotsStatus >= 400) {
      out.push(
        finding({
          id: "robots-missing",
          severity: "low",
          title: "No robots.txt file",
          whyItMatters: "robots.txt tells search engines what to crawl and where your sitemap is. Without it, Google still crawls the site, but you lose an easy way to guide it.",
          howToFix: "Add a robots.txt at the root of the site that allows crawling and lists your sitemap (e.g. “Sitemap: https://yoursite/sitemap.xml”).",
          affectedUrls: ctx.crawl!.state.origin ? [`${ctx.crawl!.state.origin}/robots.txt`] : [],
        }),
      );
    }

    // ── sitemap ──
    if (t) {
      if (!t.sitemap.valid) {
        out.push(
          finding({
            id: "sitemap-missing",
            severity: "medium",
            title: t.sitemap.url ? "Sitemap is invalid or empty" : "No XML sitemap found",
            whyItMatters: "A sitemap is a list of all your pages for Google. Without one, new or deeper pages (services, menus, products) can take much longer to appear in search.",
            howToFix: "Create a sitemap.xml (SEO plugins and site builders can generate it automatically) and submit it in Google Search Console.",
            affectedUrls: t.sitemap.url ? [t.sitemap.url] : [],
            evidence: t.sitemap.status ? `HTTP ${t.sitemap.status}` : t.sitemap.error,
          }),
        );
      } else if (!t.sitemap.listedInRobots) {
        out.push(
          finding({
            id: "sitemap-not-in-robots",
            severity: "low",
            title: "Sitemap isn't listed in robots.txt",
            whyItMatters: "Listing the sitemap in robots.txt helps every search engine (not just Google) find all your pages.",
            howToFix: `Add the line “Sitemap: ${t.sitemap.url}” to robots.txt.`,
            affectedUrls: [t.sitemap.url!],
          }),
        );
      }

      // ── http → https ──
      if (ctx.crawl!.state.origin?.startsWith("http:")) {
        out.push(
          finding({
            id: "no-https",
            severity: "critical",
            title: "Website doesn't use HTTPS",
            whyItMatters: "Browsers mark the site as “Not secure”, which scares visitors away, and Google ranks secure sites higher. Forms on the site can be intercepted.",
            howToFix: "Install a free SSL certificate (Let's Encrypt, or the hosting provider's one-click SSL) and redirect all http:// traffic to https://.",
            affectedUrls: [ctx.crawl!.state.origin],
          }),
        );
      } else if (t.httpToHttps.checked && !t.httpToHttps.redirects) {
        out.push(
          finding({
            id: "http-not-redirected",
            severity: "high",
            title: "The http:// version doesn't redirect to https://",
            whyItMatters: "Visitors who type your address without https land on an insecure copy of the site marked “Not secure”, and Google sees two versions of every page.",
            howToFix: "Set a permanent (301) redirect from http:// to https:// in the hosting control panel or site settings.",
            evidence: t.httpToHttps.finalUrl,
          }),
        );
      } else if (t.httpToHttps.checked && !t.httpToHttps.permanent) {
        out.push(
          finding({
            id: "http-redirect-temporary",
            severity: "low",
            title: "http:// → https:// uses a temporary redirect",
            whyItMatters: "A temporary (302) redirect tells Google the move isn't permanent, so ranking signals may not pass fully to the https version.",
            howToFix: "Change the redirect to a permanent 301 (or 308).",
          }),
        );
      }

      // ── www consistency ──
      if (t.hostVariant.checked && !t.hostVariant.consistent) {
        out.push(
          finding({
            id: "www-inconsistent",
            severity: "medium",
            title: "Site loads both with and without “www”",
            whyItMatters: "Google may treat the two addresses as separate websites with duplicate content, splitting your ranking between them.",
            howToFix: "Pick one version and permanently redirect the other to it.",
            affectedUrls: [t.hostVariant.variantUrl!, home?.finalUrl ?? ""].filter(Boolean),
            evidence: `${t.hostVariant.variantUrl} → ${t.hostVariant.finalUrl}`,
          }),
        );
      }

      // ── compression & caching (homepage response) ──
      const h = t.homepage?.headers ?? {};
      if (t.homepage && !h["content-encoding"]) {
        out.push(
          finding({
            id: "no-compression",
            severity: "medium",
            title: "Pages are sent uncompressed",
            whyItMatters: "Compression (gzip or Brotli) makes pages several times smaller, so they load faster, especially on mobile data.",
            howToFix: "Turn on gzip/Brotli compression in the hosting panel, a caching plugin, or a CDN such as Cloudflare.",
            affectedUrls: [t.homepage.url],
          }),
        );
      }
      if (t.homepage && !h["cache-control"] && !h["etag"] && !h["last-modified"] && !h["expires"]) {
        out.push(
          finding({
            id: "no-caching",
            severity: "low",
            title: "No caching instructions for browsers",
            whyItMatters: "Without caching headers, returning visitors download everything again, so the site feels slower than it needs to.",
            howToFix: "Enable browser caching (a caching plugin or CDN sets this up).",
            affectedUrls: [t.homepage.url],
          }),
        );
      }
    }

    // ── redirect chains ──
    const chains = all.filter((p) => p.redirects.length >= 2);
    if (chains.length) {
      out.push(
        finding({
          id: "redirect-chains",
          severity: "low",
          title: `${plural(chains.length, "redirect chain")} (several hops before the page loads)`,
          whyItMatters: "Each extra redirect adds a delay before anything appears, and Google may stop following long chains.",
          howToFix: "Point links and redirects straight at the final address.",
          affectedUrls: chains.map((p) => p.url),
          evidence: chains
            .slice(0, 3)
            .map((p) => [...p.redirects.map((r) => `${r.url} (${r.status})`), p.finalUrl].join(" → "))
            .join("\n"),
          weight: chains.length / n,
        }),
      );
    }

    // ── error pages found while crawling ──
    const e4 = all.filter((p) => p.status >= 400 && p.status < 500);
    const e5 = all.filter((p) => p.status >= 500 || (p.status === 0 && p.error));
    if (e5.length) {
      out.push(
        finding({
          id: "server-errors",
          severity: "high",
          title: `${plural(e5.length, "page")} failing with a server error`,
          whyItMatters: "Visitors see an error instead of your content, and Google drops pages that keep failing.",
          howToFix: "Ask your developer or host to check the server error logs for these pages.",
          affectedUrls: e5.map((p) => p.url),
          evidence: e5.slice(0, 5).map((p) => `${p.url}: ${p.status || p.error}`).join("\n"),
          weight: e5.length / n,
        }),
      );
    }
    if (e4.length) {
      out.push(
        finding({
          id: "not-found-pages",
          severity: "medium",
          title: `${plural(e4.length, "page")} linked from your site return “not found”`,
          whyItMatters: "Your own menus or pages link to addresses that don't exist. Visitors hit a dead end, and it signals a neglected site to Google.",
          howToFix: "Fix or remove these links, or redirect the old addresses to the right pages.",
          affectedUrls: e4.map((p) => p.url),
          evidence: e4.slice(0, 5).map((p) => `${p.url}: ${p.status}`).join("\n"),
          weight: e4.length / n,
        }),
      );
    }

    // ── mixed content ──
    const mixed = pages.filter((p) => p.facts.mixedContent.length > 0);
    if (mixed.length) {
      out.push(
        finding({
          id: "mixed-content",
          severity: "medium",
          title: `Insecure (http://) images or scripts on ${plural(mixed.length, "page")}`,
          whyItMatters: "A secure page that loads insecure files may show a “Not secure” warning or have images and features blocked by the browser.",
          howToFix: "Change these file addresses to https:// (a “Really Simple SSL”-type plugin or a search-and-replace fixes most cases).",
          affectedUrls: mixed.map((p) => p.finalUrl),
          evidence: mixed.flatMap((p) => p.facts.mixedContent).slice(0, 5).join("\n"),
          weight: mixed.length / Math.max(1, pages.length),
        }),
      );
    }

    // ── hreflang ──
    const badHreflang = pages.filter((p) => p.facts.hreflang.some((h) => !HREFLANG.test(h.lang) || !/^https?:\/\//i.test(h.href)));
    if (badHreflang.length) {
      out.push(
        finding({
          id: "hreflang-invalid",
          severity: "low",
          title: `Invalid language links (hreflang) on ${plural(badHreflang.length, "page")}`,
          whyItMatters: "hreflang tells Google which language version (e.g. English or Sinhala) to show to whom. Invalid codes or relative links are ignored.",
          howToFix: "Use valid language codes (en, si, ta, en-LK…) and full https:// addresses in every hreflang link.",
          affectedUrls: badHreflang.map((p) => p.finalUrl),
        }),
      );
    }

    return result("technicalSeo", out, {
      pagesCrawled: n,
      robotsStatus,
      sitemap: t?.sitemap ?? null,
      httpToHttps: t?.httpToHttps ?? null,
      hostVariant: t?.hostVariant ?? null,
      compression: t?.homepage?.headers["content-encoding"] ?? null,
      errorPages: e4.length + e5.length,
      skippedByRobots: ctx.crawl!.state.skippedByRobots,
    });
  },
};
