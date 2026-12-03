import { skippedModule, type Severity } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, result, type WeightedFinding } from "./helpers";

type Group = { title: string; severity: Severity; why: string; fix: string; ids: string[] };

/** Lighthouse/axe audit ids grouped into problems a business owner understands. */
export const A11Y_GROUPS: Record<string, Group> = {
  contrast: {
    title: "Some text is hard to read (low contrast)",
    severity: "medium",
    why: "Light grey text on white, or text over photos, is hard to read in sunlight and for older visitors.",
    fix: "Darken text colours or lighten backgrounds so text stands out clearly.",
    ids: ["color-contrast", "link-in-text-block"],
  },
  images: {
    title: "Images have no description for screen readers",
    severity: "medium",
    why: "Blind and partially sighted visitors hear nothing for these images, and Google can't understand them either.",
    fix: "Add short alt text describing each meaningful image.",
    ids: ["image-alt", "input-image-alt", "role-img-alt", "svg-img-alt", "object-alt", "area-alt", "image-redundant-alt"],
  },
  forms: {
    title: "Form fields have no labels",
    severity: "high",
    why: "Screen-reader users can't tell what to type into your contact or booking form, so they can't reach you.",
    fix: "Give every form field a visible label (not just placeholder text).",
    ids: ["label", "select-name", "input-button-name", "form-field-multiple-labels", "label-content-name-mismatch", "aria-input-field-name"],
  },
  names: {
    title: "Buttons or links have no readable name",
    severity: "medium",
    why: "Icon-only buttons (like a phone or WhatsApp icon) are announced as just “button”, so people can't tell what they do.",
    fix: "Add text or an aria-label to every button and link, e.g. “Call us” or “Chat on WhatsApp”.",
    ids: ["button-name", "link-name", "frame-title", "aria-command-name", "aria-toggle-field-name", "aria-meter-name", "aria-progressbar-name", "aria-tooltip-name", "aria-treeitem-name", "aria-dialog-name", "document-title"],
  },
  language: {
    title: "Page language isn't set correctly",
    severity: "low",
    why: "Screen readers read the page with the wrong pronunciation.",
    fix: 'Set the language on the html tag, e.g. lang="en" or lang="si".',
    ids: ["html-has-lang", "html-lang-valid", "html-xml-lang-mismatch", "valid-lang"],
  },
  navigation: {
    title: "Hard to navigate with a keyboard or screen reader",
    severity: "low",
    why: "People who can't use a mouse rely on headings, landmarks and focus order to move around the page.",
    fix: "Use headings in order, add a main landmark and a “skip to content” link, and avoid positive tabindex values.",
    ids: ["heading-order", "bypass", "skip-link", "tabindex", "accesskeys", "landmark-one-main", "duplicate-id-aria", "list", "listitem", "definition-list", "dlitem", "focus-traps", "focusable-controls"],
  },
  touch: {
    title: "Buttons and links are too small to tap easily",
    severity: "medium",
    why: "Small, crowded tap targets cause mis-taps, especially for older visitors.",
    fix: "Make tap targets at least 24×24 px with space between them.",
    ids: ["target-size"],
  },
  zoom: {
    title: "Zooming is disabled",
    severity: "medium",
    why: "Visitors with weaker eyesight can't enlarge the text.",
    fix: "Remove user-scalable=no and maximum-scale from the viewport tag.",
    ids: ["meta-viewport"],
  },
};

const OTHER: Omit<Group, "ids"> = {
  title: "Technical accessibility errors",
  severity: "low",
  why: "These coding errors confuse screen readers and other assistive tools.",
  fix: "Ask your developer to fix the listed issues (from Google Lighthouse).",
};

export const accessibility: AuditModule = {
  id: "accessibility",
  analyze(ctx) {
    if (!ctx.startUrl) return skippedModule("accessibility", "The business has no website to check.");
    const s = ctx.psi?.mobile?.scores.accessibility != null ? ctx.psi.mobile : ctx.psi?.desktop?.scores.accessibility != null ? ctx.psi.desktop : null;
    if (!s) return skippedModule("accessibility", ctx.psi?.errors.mobile ?? ctx.psi?.errors.desktop ?? "PageSpeed Insights isn't configured (PAGESPEED_API_KEY).");
    const url = s.finalUrl || ctx.startUrl;

    const grouped = new Map<string, typeof s.a11yFailures>();
    for (const f of s.a11yFailures) {
      const key = Object.entries(A11Y_GROUPS).find(([, g]) => g.ids.includes(f.id))?.[0] ?? "other";
      grouped.set(key, [...(grouped.get(key) ?? []), f]);
    }
    const out: WeightedFinding[] = [];
    for (const [key, fails] of grouped) {
      const g = A11Y_GROUPS[key] ?? OTHER;
      const items = fails.reduce((n, f) => n + f.items, 0);
      out.push(
        finding({
          id: `a11y-${key}`,
          severity: g.severity,
          title: items ? `${g.title} (${items} ${items === 1 ? "element" : "elements"})` : g.title,
          whyItMatters: g.why,
          howToFix: g.fix,
          affectedUrls: [url],
          evidence: fails.map((f) => f.title.replace(/`/g, "")).join("\n"),
        }),
      );
    }
    // Lighthouse's accessibility score is the module score; findings explain it.
    return result("accessibility", out, { lighthouseScore: s.scores.accessibility, strategy: s.strategy, failing: s.a11yFailures.map((f) => f.id) }, s.scores.accessibility ?? 0);
  },
};
