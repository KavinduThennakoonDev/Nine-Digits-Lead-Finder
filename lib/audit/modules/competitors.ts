import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, result, type WeightedFinding } from "./helpers";

/**
 * How the business compares with the 3 most established nearby competitors on
 * Google rating, review count, having a website and mobile speed.
 * Score = share of comparisons where the business is at least as good.
 */
export const competitors: AuditModule = {
  id: "competitors",
  analyze(ctx) {
    const c = ctx.competitors;
    if (!c) return skippedModule("competitors", "Competitor snapshot wasn't requested for this audit.");
    if (c.status === "skipped" || !c.competitors.length) return skippedModule("competitors", c.reason ?? "No competitors found nearby.");
    const me = {
      rating: ctx.google?.details?.rating ?? ctx.business?.rating ?? null,
      reviewCount: ctx.google?.details?.reviewCount ?? ctx.business?.reviewCount ?? null,
      website: Boolean(ctx.startUrl),
      psiMobile: ctx.psi?.mobile?.scores.performance ?? null,
    };
    const list = c.competitors;
    let wins = 0;
    let total = 0;
    const cmp = (mine: number | null, theirs: number | null) => {
      if (mine === null || theirs === null) return;
      total++;
      if (mine >= theirs) wins++;
    };
    for (const x of list) {
      cmp(me.rating, x.rating);
      cmp(me.reviewCount, x.reviewCount);
      cmp(Number(me.website), Number(Boolean(x.website)));
      cmp(me.psiMobile, x.psiMobile);
    }

    const out: WeightedFinding[] = [];
    const moreReviews = list.filter((x) => (x.reviewCount ?? 0) > (me.reviewCount ?? 0));
    if (moreReviews.length) {
      out.push(
        finding({
          id: "competitors-more-reviews",
          severity: moreReviews.length === list.length ? "medium" : "low",
          title: `${moreReviews.length} of ${list.length} nearby competitors have more Google reviews`,
          whyItMatters: "Google Maps favours businesses with more reviews, and customers compare review counts side by side.",
          howToFix: "Make asking for reviews part of every sale for the next 3 months.",
          evidence: moreReviews.map((x) => `${x.name}: ${x.reviewCount} reviews`).join("\n"),
        }),
      );
    }
    const betterRated = me.rating === null ? [] : list.filter((x) => x.rating !== null && x.rating > me.rating! + 0.1);
    if (betterRated.length) {
      out.push(
        finding({
          id: "competitors-better-rated",
          severity: "low",
          title: `${betterRated.length} competitor${betterRated.length === 1 ? " is" : "s are"} rated higher on Google`,
          whyItMatters: "When someone compares listings, the higher rating usually wins the click.",
          howToFix: "Reply to reviews and address recurring complaints to lift your average.",
          evidence: betterRated.map((x) => `${x.name}: ${x.rating}★`).join("\n"),
        }),
      );
    }
    if (!me.website && list.some((x) => x.website)) {
      out.push(
        finding({
          id: "competitors-have-websites",
          severity: "medium",
          title: `${list.filter((x) => x.website).length} competitors have a website, you don't`,
          whyItMatters: "Customers researching online will find and choose competitors who show their services and prices.",
          howToFix: "A website levels the field quickly.",
        }),
      );
    }
    const faster = me.psiMobile === null ? [] : list.filter((x) => x.psiMobile !== null && x.psiMobile > me.psiMobile! + 10);
    if (faster.length) {
      out.push(
        finding({
          id: "competitors-faster",
          severity: "low",
          title: `${faster.length} competitor website${faster.length === 1 ? " is" : "s are"} faster on mobile`,
          whyItMatters: "Faster sites keep more visitors and rank higher.",
          howToFix: "See the Performance section for the biggest speed wins.",
          evidence: faster.map((x) => `${x.name}: ${x.psiMobile}/100 vs your ${me.psiMobile}/100`).join("\n"),
        }),
      );
    }
    const score = total ? Math.round((wins / total) * 100) : null;
    return { ...result("competitors", out, { me, competitors: list, source: c.source }, score ?? 0), ...(score === null ? { score: null, status: "skipped" as const, skippedReason: "Not enough data to compare." } : {}) };
  },
};
