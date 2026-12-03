import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, htmlPages, noSiteReason, pct, plural, result, type WeightedFinding } from "./helpers";

export const TITLE_MIN = 30;
export const TITLE_MAX = 60;
export const DESC_MIN = 70;
export const DESC_MAX = 160;
export const THIN_WORDS = 250;
const LOCAL_TYPES = /LocalBusiness|Organization|Restaurant|Store|Hotel|Dentist|Physician|MedicalBusiness|AutoRepair|BeautySalon|HealthClub|LegalService|RealEstateAgent|FoodEstablishment|Cafe|Bakery|LodgingBusiness|ProfessionalService|HomeAndConstructionBusiness|Corporation/i;

/** Pages sharing a value, grouped (only groups of 2+). */
function duplicates(pairs: Array<[string, string | null]>): string[][] {
  const by = new Map<string, string[]>();
  for (const [url, v] of pairs) {
    if (!v) continue;
    const k = v.toLowerCase();
    by.set(k, [...(by.get(k) ?? []), url]);
  }
  return [...by.values()].filter((g) => g.length > 1);
}

export const onPageSeo: AuditModule = {
  id: "onPageSeo",
  analyze(ctx) {
    const reason = noSiteReason(ctx);
    if (reason) return skippedModule("onPageSeo", reason);
    const pages = htmlPages(ctx);
    const indexable = pages.filter((p) => !p.facts.noindex);
    const n = pages.length;
    const home = pages[0];
    const out: WeightedFinding[] = [];
    const urls = (list: typeof pages) => list.map((p) => p.finalUrl);
    const add = (list: typeof pages, f: Parameters<typeof finding>[0]) => {
      if (list.length) out.push(finding({ ...f, affectedUrls: urls(list), weight: list.length / n }));
    };

    // ── titles ──
    add(pages.filter((p) => !p.facts.title), {
      id: "title-missing",
      severity: "high",
      title: `Page title missing on ${plural(pages.filter((p) => !p.facts.title).length, "page")}`,
      whyItMatters: "The page title is the blue headline people click in Google. Without one, Google invents its own, and fewer people click through to you.",
      howToFix: "Give every page a unique title of about 50–60 characters that says what the page is and where you are, e.g. “Wedding Cakes in Kandy | Lotus Bakehouse”.",
    });
    const badLen = pages.filter((p) => p.facts.title && (p.facts.title.length < TITLE_MIN || p.facts.title.length > TITLE_MAX));
    add(badLen, {
      id: "title-length",
      severity: "low",
      title: `Page title too short or too long on ${plural(badLen.length, "page")}`,
      whyItMatters: `Titles under ${TITLE_MIN} characters waste space to tell customers why to choose you; titles over ${TITLE_MAX} get cut off in Google results.`,
      howToFix: `Rewrite these titles to ${TITLE_MIN}–${TITLE_MAX} characters, putting your main service and town first.`,
      evidence: badLen.slice(0, 3).map((p) => `“${p.facts.title}” (${p.facts.title!.length})`).join("; "),
    });
    const dupTitles = duplicates(indexable.map((p) => [p.finalUrl, p.facts.title]));
    if (dupTitles.length) {
      const affected = dupTitles.flat();
      out.push(
        finding({
          id: "title-duplicate",
          severity: "medium",
          title: `${plural(affected.length, "page")} share the same title`,
          whyItMatters: "When several pages have the same title, Google can't tell which one to show, and they compete with each other instead of bringing in different customers.",
          howToFix: "Give each page its own title that describes that page's content (e.g. “Menu”, “Catering”, “Contact” plus your business name).",
          affectedUrls: affected,
          weight: affected.length / n,
        }),
      );
    }

    // ── meta descriptions ──
    const noDesc = pages.filter((p) => !p.facts.metaDescription);
    add(noDesc, {
      id: "meta-description-missing",
      severity: pct(noDesc.length, n) >= 50 ? "high" : "medium",
      title: `Meta description missing on ${plural(noDesc.length, "page")} (${pct(noDesc.length, n)}%)`,
      whyItMatters: "The meta description is the short text under your link in Google. Without it, Google shows a random snippet from the page, which rarely convinces anyone to click.",
      howToFix: `Write a ${DESC_MIN}–${DESC_MAX} character summary for each page with what you offer, your area and a reason to visit (e.g. “Fresh cakes baked daily in Kandy. Order online or call 081 222 3333.”).`,
    });
    const descLen = pages.filter((p) => p.facts.metaDescription && (p.facts.metaDescription.length < DESC_MIN || p.facts.metaDescription.length > DESC_MAX));
    add(descLen, {
      id: "meta-description-length",
      severity: "low",
      title: `Meta description too short or too long on ${plural(descLen.length, "page")}`,
      whyItMatters: `Descriptions under ${DESC_MIN} characters miss the chance to sell; over ${DESC_MAX} are cut off mid-sentence in search results.`,
      howToFix: `Keep each description between ${DESC_MIN} and ${DESC_MAX} characters.`,
    });
    const dupDesc = duplicates(indexable.map((p) => [p.finalUrl, p.facts.metaDescription]));
    if (dupDesc.length) {
      const affected = dupDesc.flat();
      out.push(
        finding({
          id: "meta-description-duplicate",
          severity: "low",
          title: `${plural(affected.length, "page")} share the same meta description`,
          whyItMatters: "Identical descriptions make different pages look the same in Google, so people can't tell which one has what they need.",
          howToFix: "Write a description specific to each page.",
          affectedUrls: affected,
          weight: affected.length / n,
        }),
      );
    }

    // ── headings ──
    add(pages.filter((p) => p.facts.h1.length === 0), {
      id: "h1-missing",
      severity: "medium",
      title: `Main heading (H1) missing on ${plural(pages.filter((p) => p.facts.h1.length === 0).length, "page")}`,
      whyItMatters: "The main heading tells visitors and Google what the page is about at a glance. Pages without one rank lower and feel less clear.",
      howToFix: "Add one clear main heading at the top of each page, e.g. “Fresh Cakes & Pastries in Kandy”.",
    });
    add(pages.filter((p) => p.facts.h1.length > 1), {
      id: "h1-multiple",
      severity: "low",
      title: `More than one main heading (H1) on ${plural(pages.filter((p) => p.facts.h1.length > 1).length, "page")}`,
      whyItMatters: "Several main headings blur what the page is mainly about.",
      howToFix: "Keep one H1 per page and turn the others into sub-headings (H2).",
    });
    const skips = pages.filter((p) => p.facts.headings.some((h, i, a) => i > 0 && h > a[i - 1] + 1));
    add(skips, {
      id: "heading-order",
      severity: "info",
      title: `Headings skip levels on ${plural(skips.length, "page")}`,
      whyItMatters: "Headings that jump (e.g. from H1 straight to H4) make the page harder to follow for screen readers and search engines.",
      howToFix: "Use headings in order: H1 for the page, H2 for sections, H3 inside sections.",
    });

    // ── images ──
    const totalImgs = pages.reduce((s, p) => s + p.facts.images, 0);
    const noAlt = pages.reduce((s, p) => s + p.facts.imagesNoAltCount, 0);
    const altPages = pages.filter((p) => p.facts.imagesNoAltCount > 0);
    if (noAlt) {
      out.push(
        finding({
          id: "images-missing-alt",
          severity: pct(noAlt, totalImgs) >= 50 ? "medium" : "low",
          title: `${plural(noAlt, "image")} without alt text (${pct(noAlt, totalImgs)}% of images)`,
          whyItMatters: "Alt text describes an image for people using screen readers and for Google Images. Without it, your photos can't bring in search traffic.",
          howToFix: "Add a short description to each image, e.g. “Chocolate wedding cake with roses”. Decorative images can use an empty alt.",
          affectedUrls: urls(altPages),
          evidence: altPages.flatMap((p) => p.facts.imagesNoAlt).slice(0, 5).join("\n"),
          weight: noAlt / Math.max(1, totalImgs),
        }),
      );
    }

    // ── canonical / indexing ──
    const noindexPages = pages.filter((p) => p.facts.noindex);
    if (home?.facts.noindex) {
      out.push(
        finding({
          id: "homepage-noindex",
          severity: "critical",
          title: "Your homepage tells Google not to show it",
          whyItMatters: "The homepage has a “noindex” instruction, so Google removes it from search results. People searching for your business won't find your website.",
          howToFix: "Remove the noindex tag (often a “Discourage search engines” setting left on in WordPress or the site builder).",
          affectedUrls: [home.finalUrl],
        }),
      );
    } else {
      add(noindexPages, {
        id: "noindex",
        severity: "medium",
        title: `${plural(noindexPages.length, "page")} hidden from Google (noindex)`,
        whyItMatters: "These pages ask Google not to list them. That's fine for thank-you or admin pages, but a problem if they are pages customers should find.",
        howToFix: "Check each page. Remove noindex from any page you want people to find in Google.",
      });
    }
    const noCanon = indexable.filter((p) => !p.facts.canonical);
    add(noCanon, {
      id: "canonical-missing",
      severity: "low",
      title: `No canonical link on ${plural(noCanon.length, "page")}`,
      whyItMatters: "A canonical link tells Google which address is the “real” one when the same page is reachable in several ways, so ranking signals aren't split.",
      howToFix: "Add a canonical link to every page pointing to its preferred address (most SEO plugins do this automatically).",
    });
    const bare = (u: string) => new URL(u).hostname.replace(/^www\./, "");
    const offCanon = indexable.filter((p) => p.facts.canonical && bare(p.facts.canonical) !== bare(p.finalUrl));
    add(offCanon, {
      id: "canonical-other-domain",
      severity: "high",
      title: `Canonical link points to another website on ${plural(offCanon.length, "page")}`,
      whyItMatters: "These pages tell Google that another website is the original, so Google may show that site instead of yours.",
      howToFix: "Point each canonical link to the page's own address on your domain.",
      evidence: offCanon.slice(0, 3).map((p) => `${p.finalUrl} → ${p.facts.canonical}`).join("\n"),
    });

    // ── social sharing ──
    const noOg = pages.filter((p) => !(p.facts.og.title && p.facts.og.image));
    add(noOg, {
      id: "open-graph-missing",
      severity: "low",
      title: `Social sharing preview missing on ${plural(noOg.length, "page")}`,
      whyItMatters: "When someone shares your page on WhatsApp or Facebook, Open Graph tags provide the title and photo. Without them the link looks bare and gets fewer clicks.",
      howToFix: "Add og:title, og:description and og:image tags (an SEO plugin or your site builder's “social sharing” settings can do this).",
    });
    if (home && !home.facts.twitterCard) {
      out.push(
        finding({
          id: "twitter-card-missing",
          severity: "info",
          title: "No Twitter/X card on the homepage",
          whyItMatters: "Twitter/X cards control how your link looks when shared there.",
          howToFix: "Add a twitter:card meta tag (summary_large_image) alongside the Open Graph tags.",
          affectedUrls: [home.finalUrl],
        }),
      );
    }

    // ── structured data ──
    const allTypes = new Set(pages.flatMap((p) => p.facts.jsonLdTypes));
    const hasLocal = [...allTypes].some((t) => LOCAL_TYPES.test(t));
    if (!hasLocal) {
      out.push(
        finding({
          id: "structured-data-missing",
          severity: "medium",
          title: "No business details for Google (LocalBusiness structured data)",
          whyItMatters: "Structured data tells Google your business name, address, phone, opening hours and reviews in a format it understands. It helps you appear in local results and rich snippets.",
          howToFix: "Add LocalBusiness (or a more specific type such as Restaurant) JSON-LD to the homepage with your name, address, phone, hours and logo.",
          affectedUrls: home ? [home.finalUrl] : [],
          evidence: allTypes.size ? `Found: ${[...allTypes].join(", ")}` : null,
        }),
      );
    }
    const badLd = pages.filter((p) => p.facts.jsonLdInvalid > 0);
    add(badLd, {
      id: "structured-data-invalid",
      severity: "low",
      title: `Broken structured data on ${plural(badLd.length, "page")}`,
      whyItMatters: "Google ignores structured data it can't read, so the effort is wasted.",
      howToFix: "Fix the JSON-LD so it is valid; check it with Google's Rich Results Test.",
    });

    // ── page basics ──
    if (home && !home.facts.lang) {
      out.push(
        finding({
          id: "lang-missing",
          severity: "low",
          title: "Page language not declared",
          whyItMatters: "Declaring the language helps Google show the page to the right audience and lets screen readers pronounce it correctly.",
          howToFix: 'Add a lang attribute to the html tag, e.g. <html lang="en"> (or "si" for Sinhala).',
          affectedUrls: [home.finalUrl],
        }),
      );
    }
    if (home && !home.facts.favicon) {
      out.push(
        finding({
          id: "favicon-missing",
          severity: "low",
          title: "No favicon (site icon)",
          whyItMatters: "The small icon in browser tabs and in Google's mobile results makes your site look finished and recognisable.",
          howToFix: "Add your logo as a favicon (most site builders have a “Site icon” setting).",
          affectedUrls: [home.finalUrl],
        }),
      );
    }
    const thin = indexable.filter((p) => p.facts.wordCount < THIN_WORDS);
    add(thin, {
      id: "thin-content",
      severity: pct(thin.length, n) >= 50 ? "medium" : "low",
      title: `Very little text on ${plural(thin.length, "page")} (under ${THIN_WORDS} words)`,
      whyItMatters: "Pages with only a few sentences give Google little to understand, so they rarely rank. Customers also want details before they call.",
      howToFix: "Add useful text: what you offer, prices or packages, your area, opening hours, FAQs and customer reviews.",
      evidence: thin.slice(0, 5).map((p) => `${p.finalUrl} (${p.facts.wordCount} words)`).join("\n"),
    });

    return result("onPageSeo", out, {
      pagesAnalysed: n,
      missingMetaDescriptionPct: pct(noDesc.length, n),
      missingTitle: pages.filter((p) => !p.facts.title).length,
      imagesWithoutAltPct: pct(noAlt, totalImgs),
      structuredDataTypes: [...allTypes],
      homepage: home ? { url: home.finalUrl, title: home.facts.title, metaDescription: home.facts.metaDescription, h1: home.facts.h1[0] ?? null } : null,
    });
  },
};
