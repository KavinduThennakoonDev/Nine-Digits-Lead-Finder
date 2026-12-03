import type { WithId } from "mongodb";
import { collections } from "@/lib/db/collections";
import { CATEGORY_TITLES, SCORE_CATEGORIES, type AiSummary, type AuditComparison, type AuditDoc, type AuditLanguage, type Grade, type ScoreCategory, type Severity } from "@/types/audit";
import { SEVERITY_ORDER } from "./modules/helpers";
import { comparisonFor } from "./service";

/**
 * What the prospect sees on /r/[slug] and in the PDF: scores, plain-language
 * findings, the AI summary, Google rating and competitors. Nothing internal
 * (lead score, flags, who ran it, AI provider, pasted reviews, review texts).
 */
export type PublicReport = {
  slug: string;
  name: string;
  category: string;
  city: string | null;
  website: string | null;
  completedAt: string;
  language: AuditLanguage;
  grade: Grade | null;
  overall: number | null;
  categories: Array<{ key: ScoreCategory; label: string; score: number | null }>;
  ai: AiSummary | null;
  sections: Array<{
    id: string;
    title: string;
    score: number | null;
    checked: boolean;
    note: string | null;
    findings: Array<{ title: string; severity: Severity; why: string; fix: string; pages: string[]; morePages: number; evidence: string | null }>;
  }>;
  google: { found: boolean; rating: number | null; reviewCount: number | null; mapsUri: string | null } | null;
  competitors: Array<{ name: string; rating: number | null; reviewCount: number | null; hasWebsite: boolean; mobileSpeed: number | null; distanceKm: number }>;
  screenshots: { mobile: boolean; desktop: boolean };
  previous: AuditComparison | null;
};

/** Public slugs are 22 URL-safe characters (128 random bits). */
export const SLUG_RE = /^[A-Za-z0-9_-]{22}$/;

export async function findPublicAudit(slug: string): Promise<WithId<AuditDoc> | null> {
  if (!SLUG_RE.test(slug)) return null;
  const c = await collections();
  return c.audits.findOne({ publicSlug: slug, status: "done" });
}

export function toPublicReport(a: WithId<AuditDoc>, previous: AuditComparison | null, screenshots: { mobile: boolean; desktop: boolean }): PublicReport {
  const g = a.modules.googleProfile;
  const graw = (g?.raw ?? {}) as { found?: boolean; rating?: number | null; reviewCount?: number | null; mapsUri?: string | null };
  const craw = (a.modules.competitors?.raw ?? {}) as { competitors?: Array<{ name: string; rating: number | null; reviewCount: number | null; website: string | null; psiMobile: number | null; distanceKm: number }> };
  return {
    slug: a.publicSlug,
    name: a.subject.name,
    category: a.subject.category,
    city: a.subject.city,
    website: a.finalUrl ?? a.input.url,
    completedAt: (a.completedAt ?? a.updatedAt).toISOString(),
    language: a.options.language,
    grade: a.grade,
    overall: a.scores?.overall ?? null,
    categories: SCORE_CATEGORIES.map((k) => ({ key: k, label: CATEGORY_TITLES[k], score: a.scores?.categories[k] ?? null })),
    ai: a.ai,
    sections: Object.values(a.modules)
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map((m) => ({
        id: m.id,
        title: m.title,
        score: m.score,
        checked: m.status !== "skipped",
        note: m.status === "skipped" ? m.skippedReason : null,
        findings: [...m.findings]
          .sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity])
          .map((f) => ({ title: f.title, severity: f.severity, why: f.whyItMatters, fix: f.howToFix, pages: f.affectedUrls.slice(0, 5), morePages: Math.max(0, f.affectedUrls.length - 5), evidence: f.evidence })),
      })),
    google: g && g.status !== "skipped" ? { found: graw.found !== false, rating: graw.rating ?? null, reviewCount: graw.reviewCount ?? null, mapsUri: graw.mapsUri ?? null } : null,
    competitors: (craw.competitors ?? []).map((c) => ({ name: c.name, rating: c.rating, reviewCount: c.reviewCount, hasWebsite: Boolean(c.website), mobileSpeed: c.psiMobile, distanceKm: c.distanceKm })),
    screenshots,
    previous,
  };
}

export async function getPublicReport(slug: string): Promise<PublicReport | null> {
  const a = await findPublicAudit(slug);
  if (!a) return null;
  const c = await collections();
  const kinds = await c.auditAssets.find({ auditId: a._id }, { projection: { kind: 1 } }).toArray();
  return toPublicReport(a, await comparisonFor(a), { mobile: kinds.some((k) => k.kind === "screenshot-mobile"), desktop: kinds.some((k) => k.kind === "screenshot-desktop") });
}

/** Link-preview fetchers and crawlers: opening the chat that contains the link must not count as the prospect reading it. */
const BOT_UA = /bot|crawl|spider|slurp|preview|whatsapp|facebookexternalhit|facebookcatalog|meta-externalagent|telegram|discord|slack|skype|viber|line\/|embedly|quora|pinterest|vkshare|w3c_validator|headless|lighthouse|pagespeed|curl|wget|python|node-fetch|axios|go-http/i;

export function isBotUserAgent(ua: string | null): boolean {
  return !ua || BOT_UA.test(ua);
}

/** One "report opened" alert per audit in this window, however many times it's viewed. */
export const NOTIFY_EVERY_MS = 6 * 3600_000;

/**
 * Logs a prospect's view: the view itself (no IP stored), counters on the audit,
 * "report opened" on the business, and a notification for the lead's owner (or
 * whoever ran the audit). Returns false when the view isn't counted.
 */
export async function recordReportView(slug: string, v: { userAgent: string | null; country: string | null; now?: Date }): Promise<boolean> {
  if (isBotUserAgent(v.userAgent)) return false;
  const a = await findPublicAudit(slug);
  if (!a) return false;
  const now = v.now ?? new Date();
  const c = await collections();
  await Promise.all([
    c.reportViews.insertOne({ auditId: a._id, businessId: a.businessId, viewedAt: now, userAgent: v.userAgent?.slice(0, 200) ?? null, country: v.country?.slice(0, 2).toUpperCase() ?? null }),
    c.audits.updateOne({ _id: a._id }, { $inc: { viewCount: 1 }, $set: { lastViewedAt: now }, $min: { firstViewedAt: now } }),
    a.businessId ? c.businesses.updateOne({ _id: a.businessId }, { $set: { reportOpenedAt: now } }) : Promise.resolve(),
  ]);

  const recent = await c.notifications.findOne({ auditId: a._id, type: "report_opened", createdAt: { $gt: new Date(now.getTime() - NOTIFY_EVERY_MS) } });
  if (!recent) {
    const lead = a.businessId ? await c.leads.findOne({ businessId: a.businessId }, { projection: { owner: 1 } }) : null;
    const recipient = lead?.owner ?? a.createdBy;
    const first = !a.firstViewedAt;
    await c.notifications.insertOne({
      recipient,
      type: "report_opened",
      auditId: a._id,
      businessId: a.businessId,
      title: `${a.subject.name} ${first ? "opened" : "opened again"} their audit report`,
      createdAt: now,
      readAt: null,
    });
  }
  return true;
}
