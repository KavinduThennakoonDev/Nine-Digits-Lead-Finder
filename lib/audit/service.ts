import { ObjectId, type Filter, type WithId } from "mongodb";
import { collections } from "@/lib/db/collections";
import { HttpError } from "@/lib/http-error";
import { BlockedUrlError } from "@/lib/security/ssrf";
import { AUDIT_STEPS, type AuditComparison, type AuditDoc, type AuditDTO, type AuditJobDoc, type AuditLanguage, type AuditProgress, type AuditStatus, type AuditStep, type Grade } from "@/types/audit";
import { domainOf, newPublicSlug, normalizeAuditUrl } from "./url";
import { getSettings } from "./settings";
import { compareAudits } from "./compare";

export type CreateAuditInput = {
  businessId?: string | null;
  url?: string | null;
  name?: string | null;
  city?: string | null;
  competitors?: boolean;
  language?: AuditLanguage;
  pastedReviews?: string | null;
  /** re-run even if a recent audit exists */
  force?: boolean;
};

export type CreateAuditResult = { audit: WithId<AuditDoc>; reused: "running" | "cached" | null };

const OPEN: AuditStatus[] = ["queued", "running"];

export function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function initialSteps(opts: { competitors: boolean }): AuditStep[] {
  return AUDIT_STEPS.map((id) => ({ id, status: id === "competitors" && !opts.competitors ? "skipped" : "pending", attempts: 0, error: null }));
}

/**
 * Creates an audit and its job. A business (or domain) that is already being
 * audited, or was audited within the cache window, returns that audit instead
 * unless `force` is set. Enforces the daily audit limit from Settings.
 */
export async function createAudit(input: CreateAuditInput, createdBy: string, now = new Date()): Promise<CreateAuditResult> {
  const c = await collections();
  const settings = await getSettings();
  let businessId: ObjectId | null = null;
  let subject: AuditDoc["subject"];
  let url: string | null = null;

  if (input.businessId) {
    if (!ObjectId.isValid(input.businessId)) throw new HttpError(400, "Invalid business id");
    businessId = new ObjectId(input.businessId);
    const b = await c.businesses.findOne({ _id: businessId }, { projection: { name: 1, category: 1, categoryKey: 1, city: 1, website: 1 } });
    if (!b) throw new HttpError(404, "Business not found");
    subject = { name: b.name, category: b.category, categoryKey: b.categoryKey, city: b.city ?? null };
    url = input.url?.trim() || b.website || null;
  } else {
    if (!input.url?.trim()) throw new HttpError(400, "Enter a website address or pick a business");
    url = input.url;
  }

  let domain: string | null = null;
  if (url) {
    try {
      const n = normalizeAuditUrl(url);
      url = n.url;
      domain = n.domain;
    } catch (err) {
      if (err instanceof BlockedUrlError) {
        // An unusable stored website shouldn't block auditing the rest of the business.
        if (!businessId) throw new HttpError(400, err.message);
        url = null;
      } else throw err;
    }
  }
  subject ??= { name: input.name?.trim() || domain || "Website", category: "Business", categoryKey: "other", city: input.city?.trim() || null };

  const scope: Filter<AuditDoc> = businessId ? { businessId } : { businessId: null, domain };
  const latest = await c.audits.find(scope).sort({ createdAt: -1 }).limit(5).toArray();
  // Never run two audits of the same business at once, even when forced.
  const open = latest.find((a) => OPEN.includes(a.status));
  if (open) return { audit: open, reused: "running" };
  if (!input.force) {
    const fresh = latest.find((a) => a.status === "done" && a.completedAt && now.getTime() - a.completedAt.getTime() < settings.audit.cacheHours * 3600_000);
    if (fresh) return { audit: fresh, reused: "cached" };
  }

  const today = await c.audits.countDocuments({ createdAt: { $gte: startOfUtcDay(now) } });
  if (today >= settings.audit.dailyAuditLimit) throw new HttpError(429, `Daily audit limit reached (${settings.audit.dailyAuditLimit}). Change it in Settings or try tomorrow.`);

  const competitors = Boolean(input.competitors);
  const doc: AuditDoc = {
    businessId,
    subject,
    input: { url, name: input.name?.trim() || null, city: input.city?.trim() || null, placeId: null },
    options: { competitors, maxPages: settings.audit.maxPages, language: input.language ?? settings.aiLanguage },
    finalUrl: null,
    domain,
    status: "queued",
    modules: {},
    scores: null,
    grade: null,
    flags: [],
    ai: null,
    aiProvider: null,
    aiMeta: null,
    pastedReviews: input.pastedReviews?.trim().slice(0, 20_000) || null,
    hasScreenshots: false,
    publicSlug: newPublicSlug(),
    previousAuditId: latest.find((a) => a.status === "done")?._id ?? null,
    error: null,
    createdBy,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
  const { insertedId } = await c.audits.insertOne(doc);
  const job: AuditJobDoc = {
    auditId: insertedId,
    businessId,
    steps: initialSteps({ competitors }),
    cursor: {},
    requestedBy: createdBy,
    status: "pending",
    attempts: 0,
    lastError: null,
    lockedUntil: null,
    createdAt: now,
    updatedAt: now,
  };
  await c.auditJobs.insertOne(job);
  return { audit: { ...doc, _id: insertedId }, reused: null };
}

// ───────────── reading ─────────────

export function toAuditDTO(a: WithId<AuditDoc>, opts: { modules?: boolean; steps?: AuditStep[] } = {}): AuditDTO {
  return {
    id: a._id.toHexString(),
    businessId: a.businessId?.toHexString() ?? null,
    subject: a.subject ?? { name: a.domain ?? "Website", category: "Business", categoryKey: "other", city: null },
    input: a.input,
    options: a.options,
    finalUrl: a.finalUrl,
    domain: a.domain,
    status: a.status,
    scores: a.scores,
    grade: a.grade,
    flags: a.flags ?? [],
    ai: a.ai,
    aiProvider: a.aiProvider,
    hasScreenshots: a.hasScreenshots,
    publicSlug: a.publicSlug,
    previousAuditId: a.previousAuditId?.toHexString() ?? null,
    error: a.error,
    createdBy: a.createdBy,
    createdAt: a.createdAt.toISOString(),
    completedAt: a.completedAt?.toISOString() ?? null,
    viewCount: a.viewCount ?? 0,
    lastViewedAt: a.lastViewedAt?.toISOString() ?? null,
    ...(opts.modules ? { modules: a.modules } : {}),
    ...(opts.steps ? { steps: opts.steps.map((s) => ({ id: s.id, status: s.status })) } : {}),
  };
}

/** One audit with its modules and (while running) its step progress. */
export async function getAudit(id: string): Promise<AuditDTO | null> {
  if (!ObjectId.isValid(id)) return null;
  const c = await collections();
  const a = await c.audits.findOne({ _id: new ObjectId(id) });
  if (!a) return null;
  const job = OPEN.includes(a.status) ? await c.auditJobs.findOne({ auditId: a._id }, { sort: { createdAt: -1 } }) : null;
  return { ...toAuditDTO(a, { modules: true, steps: job?.steps }), previous: a.status === "done" ? await comparisonFor(a) : null };
}

/** Before/after against the audit this one re-ran (null when it's the first). */
export async function comparisonFor(a: WithId<AuditDoc>): Promise<AuditComparison | null> {
  if (!a.previousAuditId) return null;
  const c = await collections();
  const prev = await c.audits.findOne({ _id: a.previousAuditId, status: "done" }, { projection: { grade: 1, scores: 1, modules: 1, completedAt: 1 } });
  return prev ? compareAudits(prev as WithId<AuditDoc>, a) : null;
}

/** Latest audit of a business (any status), for the drawer. */
export async function latestAuditFor(businessId: string): Promise<AuditDTO | null> {
  if (!ObjectId.isValid(businessId)) return null;
  const c = await collections();
  const a = await c.audits.findOne({ businessId: new ObjectId(businessId) }, { sort: { createdAt: -1 }, projection: { _id: 1 } });
  return a ? getAudit(a._id.toHexString()) : null;
}

export type AuditListQuery = { grade?: Grade[]; status?: AuditStatus[]; categoryKey?: string; since?: Date; q?: string; limit?: number; before?: Date };

/** Past audits for /audit, newest first, without module details. */
export async function listAudits(q: AuditListQuery): Promise<AuditDTO[]> {
  const c = await collections();
  const filter: Filter<AuditDoc> = {};
  if (q.grade?.length) filter.grade = { $in: q.grade };
  if (q.status?.length) filter.status = { $in: q.status };
  if (q.categoryKey) filter["subject.categoryKey"] = q.categoryKey;
  if (q.since || q.before) filter.createdAt = { ...(q.since ? { $gte: q.since } : {}), ...(q.before ? { $lt: q.before } : {}) };
  if (q.q?.trim()) {
    const re = new RegExp(q.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ "subject.name": re }, { domain: re }];
  }
  const docs = await c.audits
    .find(filter, { projection: { modules: 0, pastedReviews: 0, aiMeta: 0 } })
    .sort({ createdAt: -1 })
    .limit(Math.min(q.limit ?? 50, 200))
    .toArray();
  return docs.map((d) => toAuditDTO(d as WithId<AuditDoc>));
}

/** Progress for the given audits (steps from their open job). */
export async function auditProgress(ids: ObjectId[]): Promise<AuditProgress[]> {
  if (!ids.length) return [];
  const c = await collections();
  const [audits, jobs] = await Promise.all([
    c.audits.find({ _id: { $in: ids } }, { projection: { businessId: 1, status: 1, grade: 1, scores: 1, error: 1 } }).toArray(),
    c.auditJobs.find({ auditId: { $in: ids } }, { projection: { auditId: 1, steps: 1, createdAt: 1 } }).sort({ createdAt: 1 }).toArray(),
  ]);
  const stepsBy = new Map(jobs.map((j) => [j.auditId.toHexString(), j.steps]));
  return audits.map((a) => ({
    auditId: a._id.toHexString(),
    businessId: a.businessId?.toHexString() ?? null,
    status: a.status,
    steps: (stepsBy.get(a._id.toHexString()) ?? []).map((s) => ({ id: s.id, status: s.status })),
    grade: a.grade ?? null,
    overall: a.scores?.overall ?? null,
    error: a.error ?? null,
  }));
}

export { domainOf };
