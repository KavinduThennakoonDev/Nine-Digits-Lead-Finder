import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, noSiteReason, plural, result, type WeightedFinding } from "./helpers";

export const brokenLinks: AuditModule = {
  id: "brokenLinks",
  analyze(ctx) {
    const reason = noSiteReason(ctx);
    if (reason) return skippedModule("brokenLinks", reason);
    if (!ctx.links) return skippedModule("brokenLinks", "Links were not checked.");
    const results = ctx.links.results;
    const checked = results.filter((r) => r.outcome !== "skipped");
    const broken = results.filter((r) => r.outcome === "broken" || r.outcome === "redirect-loop");
    const internal = broken.filter((r) => r.internal);
    const external = broken.filter((r) => !r.internal);
    const unverifiable = results.filter((r) => r.outcome === "unverifiable");
    const out: WeightedFinding[] = [];
    const describe = (list: typeof broken) =>
      list
        .slice(0, 15)
        .map((r) => `${r.url} — ${r.status ? `HTTP ${r.status}` : (r.error ?? "no response")} — on ${r.foundOn[0] ?? "?"}${r.foundOn.length > 1 ? ` (+${r.foundOn.length - 1} more)` : ""}`)
        .join("\n");

    if (internal.length) {
      out.push(
        finding({
          id: "broken-internal-links",
          severity: internal.length >= 5 ? "high" : "medium",
          title: `${plural(internal.length, "broken link")} to your own pages`,
          whyItMatters: "Visitors clicking these links land on an error page and may leave. Google also sees broken internal links as a sign of a poorly maintained site.",
          howToFix: "Update each link to the correct page, or redirect the old address. The list shows which page each broken link is on.",
          affectedUrls: internal.flatMap((r) => r.foundOn),
          evidence: describe(internal),
          weight: Math.min(1, internal.length / 10),
        }),
      );
    }
    if (external.length) {
      out.push(
        finding({
          id: "broken-external-links",
          severity: external.length >= 5 ? "medium" : "low",
          title: `${plural(external.length, "broken link")} to other websites`,
          whyItMatters: "Links to partners, suppliers or booking pages that no longer work frustrate visitors and make the site look out of date.",
          howToFix: "Replace or remove these links.",
          affectedUrls: external.flatMap((r) => r.foundOn),
          evidence: describe(external),
          weight: Math.min(1, external.length / 10),
        }),
      );
    }
    if (ctx.links.notChecked > 0) {
      out.push(
        finding({
          id: "links-not-all-checked",
          severity: "info",
          title: `${plural(ctx.links.notChecked, "more link")} not checked (limit reached)`,
          whyItMatters: "Large sites have more links than one audit checks.",
          howToFix: "Re-run with a higher link limit in Settings if you need a full check.",
        }),
      );
    }

    // No links at all (one-page site with no navigation) is neither good nor bad: score on what we have.
    return result("brokenLinks", out, {
      checked: checked.length,
      broken: broken.length,
      brokenInternal: internal.length,
      brokenExternal: external.length,
      unverifiable: unverifiable.length,
      skipped: results.length - checked.length,
      notChecked: ctx.links.notChecked,
      list: broken.slice(0, 100).map((r) => ({ url: r.url, status: r.status, error: r.error, internal: r.internal, foundOn: r.foundOn })),
    });
  },
};
