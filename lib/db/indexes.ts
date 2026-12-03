import type { Db } from "mongodb";
import { collectionsFor } from "./collections";

/** Idempotent: safe to run on every deploy (`npm run db:indexes`). */
export async function ensureIndexes(db: Db): Promise<string[]> {
  const c = collectionsFor(db);
  const created = await Promise.all([
    c.businesses.createIndex({ location: "2dsphere" }, { name: "location_2dsphere" }),
    c.businesses.createIndex(
      { "sources.provider": 1, "sources.providerId": 1 },
      { name: "source_unique", unique: true },
    ),
    c.businesses.createIndex({ name: "text" }, { name: "name_text" }),
    c.businesses.createIndex({ leadLabel: 1, leadScore: -1 }, { name: "label_score" }),

    c.searches.createIndex({ key: 1 }, { name: "key_unique", unique: true }),
    c.searches.createIndex({ createdAt: 1 }, { name: "ttl_7d", expireAfterSeconds: 60 * 60 * 24 * 7 }),

    c.leads.createIndex({ businessId: 1 }, { name: "business_unique", unique: true }),
    c.leads.createIndex({ status: 1, followUpAt: 1 }, { name: "status_followup" }),
    c.leads.createIndex({ owner: 1 }, { name: "owner" }),

    c.templates.createIndex({ channel: 1, variant: 1 }, { name: "channel_variant" }),

    c.enrichmentJobs.createIndex({ status: 1, createdAt: 1 }, { name: "status_created" }),
    c.enrichmentJobs.createIndex(
      { businessId: 1 },
      { name: "open_job_per_business", unique: true, partialFilterExpression: { status: { $in: ["pending", "running"] } } },
    ),

    c.apiUsage.createIndex({ provider: 1, date: 1 }, { name: "provider_date_unique", unique: true }),

    c.businesses.createIndex({ auditGrade: 1, auditScore: 1 }, { name: "audit_grade_score", sparse: true }),

    c.audits.createIndex({ businessId: 1, createdAt: -1 }, { name: "business_created" }),
    c.audits.createIndex({ domain: 1, createdAt: -1 }, { name: "domain_created" }),
    c.audits.createIndex({ publicSlug: 1 }, { name: "public_slug_unique", unique: true }),
    c.audits.createIndex({ status: 1, createdAt: -1 }, { name: "status_created" }),

    c.auditJobs.createIndex({ status: 1, createdAt: 1 }, { name: "status_created" }),
    c.auditJobs.createIndex(
      { auditId: 1 },
      { name: "open_job_per_audit", unique: true, partialFilterExpression: { status: { $in: ["pending", "running"] } } },
    ),

    c.auditAssets.createIndex({ auditId: 1, kind: 1 }, { name: "audit_kind_unique", unique: true }),

    c.reportViews.createIndex({ auditId: 1, viewedAt: -1 }, { name: "audit_viewed" }),

    c.notifications.createIndex({ recipient: 1, readAt: 1, createdAt: -1 }, { name: "recipient_unread" }),
  ]);
  return created;
}
