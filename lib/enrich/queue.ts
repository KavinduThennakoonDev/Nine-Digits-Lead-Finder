import pLimit from "p-limit";
import { MongoBulkWriteError, ObjectId, type WithId } from "mongodb";
import { collections } from "@/lib/db/collections";
import { toBusinessDTO } from "@/lib/db/dto";
import { env, userAgent } from "@/lib/env";
import { normalizePhones } from "@/lib/phone";
import { scoreLead } from "@/lib/scoring/score";
import { recordUsage } from "@/lib/usage";
import type { BusinessDoc, BusinessDTO, EmailEntry, Socials } from "@/types/business";
import type { EnrichmentJobDoc, JobStatus } from "@/types/misc";
import { crawlWebsite, type CrawlResult } from "./crawl";
import { checkEmail } from "./mx";
import { CRAWLER_TOKEN } from "./robots";

export const MAX_ATTEMPTS = 3;
export const DOMAIN_CONCURRENCY = 5; // max 5 websites crawled in parallel
const LOCK_MS = 2 * 60 * 1000; // a "running" job older than this is considered abandoned
const PER_BUSINESS_TIMEOUT_MS = 35_000;

export function crawlerUserAgent(): string {
  // e.g. "NineDigitsLeadFinder/1.0 (+contact@…; business contact lookup)"
  return userAgent().replace(/^NineDigitsLeadFinder/, CRAWLER_TOKEN).replace(/\)$/, "; business contact lookup)");
}

// ───────────── enqueue ─────────────

export async function enqueueEnrichment(ids: ObjectId[], requestedBy: string | null): Promise<{ queued: number; alreadyQueued: number; missing: number }> {
  const c = await collections();
  const existing = await c.businesses.find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray();
  const now = new Date();
  const docs: EnrichmentJobDoc[] = existing.map((b) => ({
    businessId: b._id,
    status: "pending",
    attempts: 0,
    lastError: null,
    requestedBy,
    lockedUntil: null,
    createdAt: now,
    updatedAt: now,
  }));
  let queued = 0;
  if (docs.length) {
    try {
      queued = (await c.enrichmentJobs.insertMany(docs, { ordered: false })).insertedCount;
    } catch (err) {
      // duplicate key = an open job already exists for that business (partial unique index)
      if (!(err instanceof MongoBulkWriteError)) throw err;
      const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors];
      if (!errors.every((e) => e.code === 11000)) throw err;
      queued = err.result.insertedCount;
    }
  }
  return { queued, alreadyQueued: docs.length - queued, missing: ids.length - existing.length };
}

/** Latest job status per business, for progress bars. */
export async function jobStatus(ids: ObjectId[]): Promise<Record<JobStatus, number> & { total: number }> {
  const c = await collections();
  const rows = await c.enrichmentJobs
    .aggregate<{ _id: JobStatus; n: number }>([
      { $match: { businessId: { $in: ids } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: "$businessId", status: { $first: "$status" } } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ])
    .toArray();
  const out = { pending: 0, running: 0, done: 0, failed: 0, total: 0 };
  for (const r of rows) {
    out[r._id] = r.n;
    out.total += r.n;
  }
  return out;
}

// ───────────── claim + process ─────────────

async function claimJob(preferIds?: ObjectId[]): Promise<WithId<EnrichmentJobDoc> | null> {
  const c = await collections();
  const now = new Date();
  const claimable = {
    $or: [{ status: "pending" as const }, { status: "running" as const, lockedUntil: { $lt: now } }],
  };
  const update = { $set: { status: "running" as const, lockedUntil: new Date(now.getTime() + LOCK_MS), updatedAt: now }, $inc: { attempts: 1 } };
  if (preferIds?.length) {
    const job = await c.enrichmentJobs.findOneAndUpdate({ ...claimable, businessId: { $in: preferIds } }, update, { sort: { createdAt: 1 }, returnDocument: "after" });
    if (job) return job;
  }
  return c.enrichmentJobs.findOneAndUpdate(claimable, update, { sort: { createdAt: 1 }, returnDocument: "after" });
}

/** Merges crawl + MX results into the stored business. Pure (exported for tests). */
export function applyEnrichment(
  doc: BusinessDoc,
  crawl: CrawlResult | null,
  emailStatuses: Map<string, EmailEntry["status"]>,
  now: Date,
): Pick<BusinessDoc, "emails" | "phones" | "socials" | "websiteSignals" | "enrichedAt" | "leadScore" | "leadLabel" | "updatedAt"> {
  const emails: EmailEntry[] = (doc.emails ?? []).map((e) => ({ ...e, status: emailStatuses.get(e.value) ?? e.status }));
  for (const e of crawl?.emails ?? []) {
    if (!emails.some((x) => x.value === e.value)) emails.push({ value: e.value, source: e.source, status: emailStatuses.get(e.value) ?? "unknown" });
  }
  const phones = [...new Set([...(doc.phones ?? []), ...normalizePhones(crawl?.phones ?? [], doc.countryCode ?? env().DEFAULT_COUNTRY_CODE)])];
  // Never overwrite a social someone already has (provider or manual).
  const socials: Socials = { ...(crawl?.socials ?? {}), ...(crawl?.whatsapp ? { whatsapp: crawl.whatsapp } : {}), ...(doc.socials ?? {}) };
  const websiteSignals = crawl ? crawl.signals : (doc.websiteSignals ?? {});
  const next = { ...doc, emails, phones, socials, websiteSignals };
  const { score, label } = scoreLead(next, now);
  return { emails, phones, socials, websiteSignals, enrichedAt: now, leadScore: score, leadLabel: label, updatedAt: now };
}

async function runJob(job: WithId<EnrichmentJobDoc>): Promise<{ business: BusinessDTO | null; pages: number }> {
  const c = await collections();
  const doc = await c.businesses.findOne({ _id: job.businessId });
  if (!doc) {
    await c.enrichmentJobs.updateOne({ _id: job._id }, { $set: { status: "failed", lastError: "Business not found", lockedUntil: null, updatedAt: new Date() } });
    return { business: null, pages: 0 };
  }
  const now = new Date();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PER_BUSINESS_TIMEOUT_MS);
  try {
    const cc = doc.countryCode ?? env().DEFAULT_COUNTRY_CODE;
    const crawl = doc.website ? await crawlWebsite(doc.website, cc, { userAgent: crawlerUserAgent(), now }, ctrl.signal) : null;
    const allEmails = [...new Set([...(doc.emails ?? []).map((e) => e.value), ...(crawl?.emails ?? []).map((e) => e.value)])];
    const statuses = new Map<string, EmailEntry["status"]>();
    await Promise.all(allEmails.map(async (e) => statuses.set(e, await checkEmail(e).catch(() => "unknown" as const))));

    const patch = applyEnrichment(doc, crawl, statuses, now);
    await c.businesses.updateOne({ _id: doc._id }, { $set: patch });
    await c.enrichmentJobs.updateOne(
      { _id: job._id },
      { $set: { status: "done", lastError: crawl?.error ?? null, lockedUntil: null, updatedAt: new Date() } },
    );
    return { business: toBusinessDTO({ ...doc, ...patch }), pages: crawl?.pagesFetched ?? 0 };
  } catch (err) {
    const failed = job.attempts >= MAX_ATTEMPTS;
    await c.enrichmentJobs.updateOne(
      { _id: job._id },
      { $set: { status: failed ? "failed" : "pending", lastError: (err as Error).message.slice(0, 300), lockedUntil: null, updatedAt: new Date() } },
    );
    return { business: null, pages: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Processes jobs until `maxJobs` are done or the time budget is spent, 5
 * websites at a time. Small batches keep each call inside serverless limits;
 * the UI and the cron job simply call again.
 */
export async function processEnrichmentBatch(opts: { maxJobs?: number; budgetMs?: number; preferIds?: ObjectId[] } = {}): Promise<{ processed: number; updated: BusinessDTO[] }> {
  const maxJobs = opts.maxJobs ?? 10;
  // Don't *start* a business crawl unless it can finish inside the budget.
  const startDeadline = Date.now() + Math.max(0, (opts.budgetMs ?? 25_000) - PER_BUSINESS_TIMEOUT_MS);
  const limit = pLimit(DOMAIN_CONCURRENCY);
  const updated: BusinessDTO[] = [];
  let processed = 0;
  let pages = 0;
  let empty = false;

  await Promise.all(
    Array.from({ length: maxJobs }, () =>
      limit(async () => {
        if (empty || (processed > 0 && Date.now() > startDeadline)) return;
        const job = await claimJob(opts.preferIds);
        if (!job) {
          empty = true;
          return;
        }
        const r = await runJob(job);
        processed++;
        pages += r.pages;
        if (r.business) updated.push(r.business);
      }),
    ),
  );
  void recordUsage("enrich", pages);
  return { processed, updated };
}

/** Cron helper: queue saved businesses that were never enriched. */
export async function enqueueUnenriched(limit: number): Promise<number> {
  const c = await collections();
  const ids = await c.businesses
    .find({ enrichedAt: null, $or: [{ website: { $ne: null } }, { "emails.0": { $exists: true } }] }, { projection: { _id: 1 } })
    .sort({ leadScore: -1 })
    .limit(limit)
    .toArray();
  if (!ids.length) return 0;
  return (await enqueueEnrichment(ids.map((d) => d._id), "cron")).queued;
}

export function parseObjectIds(ids: string[]): ObjectId[] {
  return [...new Set(ids)].filter((id) => ObjectId.isValid(id) && /^[0-9a-f]{24}$/i.test(id)).map((id) => new ObjectId(id));
}
