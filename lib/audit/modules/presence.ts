import { skippedModule } from "@/types/audit";
import type { Socials } from "@/types/business";
import type { AuditModule } from "../context";
import { finding, htmlPages, result, type WeightedFinding } from "./helpers";

const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|icloud|me|aol|proton|protonmail|yandex|mail|zoho|rocketmail)\.[a-z.]+$/i;

/**
 * Online presence & tracking. Reuses the enrichment rules (socials, GA/GTM,
 * Meta Pixel, copyright year) on every crawled page, plus what enrichment
 * already found for the business, and adds contact form, click-to-call,
 * WhatsApp button and platform detection.
 */
export const presence: AuditModule = {
  id: "presence",
  analyze(ctx) {
    const b = ctx.business;
    const pages = htmlPages(ctx);
    if (!ctx.startUrl && !b) return skippedModule("presence", "Nothing to check: no website and no business details.");
    const out: WeightedFinding[] = [];

    const socials: Socials = { ...(b?.socials ?? {}) };
    for (const p of pages) for (const [k, v] of Object.entries(p.facts.contacts.socials) as Array<[keyof Socials, string]>) socials[k] ??= v;
    const whatsapp = pages.some((p) => p.facts.hasWhatsAppLink || p.facts.contacts.whatsapp.length > 0);
    const emails = [...new Set([...(b?.emails ?? []), ...pages.flatMap((p) => p.facts.contacts.emails)])];
    const socialCount = (["facebook", "instagram", "tiktok", "youtube", "linkedin", "x"] as const).filter((k) => socials[k]).length;

    if (!ctx.startUrl) {
      out.push(
        finding({
          id: "no-website",
          severity: "critical",
          title: "The business has no website",
          whyItMatters: "Most customers check a business online before calling or visiting. Without a website you depend entirely on social media and directories, and miss everyone searching Google for what you sell.",
          howToFix: "A simple, fast website with your services, prices, photos, location and a WhatsApp/call button is enough to start.",
        }),
      );
    } else if (!pages.length) {
      out.push(
        finding({
          id: "website-down",
          severity: "critical",
          title: "The website isn't working",
          whyItMatters: "Visitors and Google find an error instead of your business, which looks like you've closed.",
          howToFix: "Check the hosting account and domain renewal, or ask your developer to bring the site back online.",
          evidence: ctx.crawl?.state.error ?? null,
        }),
      );
    }

    if (pages.length) {
      const any = (f: (p: (typeof pages)[number]) => boolean) => pages.some(f);
      const analytics = any((p) => p.facts.signals.hasGoogleAnalytics || p.facts.signals.hasGtm);
      const pixel = any((p) => p.facts.signals.hasFacebookPixel);
      if (!analytics) {
        out.push(
          finding({
            id: "no-analytics",
            severity: "medium",
            title: "No visitor tracking (Google Analytics)",
            whyItMatters: "Without analytics you can't see how many people visit, where they come from or which pages bring enquiries, so you can't tell what's working.",
            howToFix: "Install Google Analytics 4 (free), ideally through Google Tag Manager.",
          }),
        );
      }
      if (!pixel) {
        out.push(
          finding({
            id: "no-meta-pixel",
            severity: "low",
            title: "No Meta (Facebook) Pixel",
            whyItMatters: "The Pixel lets you show Facebook and Instagram ads to people who already visited your site, which is usually the cheapest way to win them back.",
            howToFix: "Add the Meta Pixel through Google Tag Manager or your site builder's integrations.",
          }),
        );
      }
      if (!any((p) => p.facts.hasForm)) {
        out.push(
          finding({
            id: "no-contact-form",
            severity: "medium",
            title: "No contact or enquiry form",
            whyItMatters: "Some customers prefer to send a quick message, especially outside opening hours. Without a form those enquiries are lost.",
            howToFix: "Add a short enquiry form (name, phone, message) on the contact page.",
          }),
        );
      }
      if (!any((p) => p.facts.hasTelLink)) {
        out.push(
          finding({
            id: "no-click-to-call",
            severity: "medium",
            title: "Phone number isn't tappable",
            whyItMatters: "On a phone, customers expect to tap a number to call. If they have to copy it, many won't bother.",
            howToFix: "Link the phone number with tel: (e.g. a “Call now” button) in the header and on the contact page.",
          }),
        );
      }
      if (!whatsapp) {
        out.push(
          finding({
            id: "no-whatsapp",
            severity: "low",
            title: "No WhatsApp button",
            whyItMatters: "Many customers would rather send a WhatsApp message than call. A chat button turns more visitors into conversations.",
            howToFix: "Add a floating “Chat on WhatsApp” button linking to wa.me/your-number.",
          }),
        );
      }
      const year = Math.max(0, ...pages.map((p) => p.facts.signals.copyrightYear ?? 0));
      if (year && year < ctx.now.getFullYear() - 2) {
        out.push(
          finding({
            id: "outdated-copyright",
            severity: "low",
            title: `The site looks outdated (© ${year})`,
            whyItMatters: "An old copyright year makes visitors wonder whether the business is still active and the information still correct.",
            howToFix: "Update the footer year (or make it automatic) and refresh old content.",
          }),
        );
      }
      if (!emails.length) {
        out.push(
          finding({
            id: "no-email-shown",
            severity: "low",
            title: "No email address on the website",
            whyItMatters: "Business customers and suppliers often want to email, for quotes or invoices.",
            howToFix: "Show a business email address on the contact page.",
          }),
        );
      }
    }

    if (socialCount === 0) {
      out.push(
        finding({
          id: "no-social",
          severity: "medium",
          title: "No social media profiles found",
          whyItMatters: "Customers look for recent posts and photos on Facebook and Instagram to check you're active and trustworthy.",
          howToFix: "Create Facebook and Instagram pages, post regularly, and link them from the website.",
        }),
      );
    } else if (!socials.facebook || !socials.instagram) {
      out.push(
        finding({
          id: "missing-main-social",
          severity: "low",
          title: `No ${!socials.facebook ? "Facebook" : "Instagram"} page found`,
          whyItMatters: "Facebook and Instagram are where most local customers discover and check businesses.",
          howToFix: `Create a ${!socials.facebook ? "Facebook" : "Instagram"} page and link it from the website.`,
        }),
      );
    }
    const free = emails.filter((e) => FREE_MAIL.test(e));
    if (ctx.startUrl && free.length && free.length === emails.length) {
      out.push(
        finding({
          id: "free-email-provider",
          severity: "low",
          title: "Uses a free email address instead of the business domain",
          whyItMatters: `An address like ${free[0]} looks less professional than one on your own domain, and is easier for scammers to imitate.`,
          howToFix: "Set up email on your domain (e.g. hello@yourbusiness.lk) with Google Workspace or Zoho.",
        }),
      );
    }

    return result("presence", out, {
      website: ctx.startUrl,
      socials,
      emails: emails.slice(0, 5),
      tracking: pages.length
        ? { googleAnalytics: pages.some((p) => p.facts.signals.hasGoogleAnalytics), tagManager: pages.some((p) => p.facts.signals.hasGtm), metaPixel: pages.some((p) => p.facts.signals.hasFacebookPixel) }
        : null,
      contact: pages.length ? { form: pages.some((p) => p.facts.hasForm), clickToCall: pages.some((p) => p.facts.hasTelLink), whatsapp } : null,
      tech: [...new Set(pages.flatMap((p) => p.facts.tech))],
    });
  },
};
