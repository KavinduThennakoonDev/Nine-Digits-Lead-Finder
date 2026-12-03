import type { Collection, Db } from "mongodb";
import { getDb } from "@/lib/mongodb";
import type { BusinessDoc } from "@/types/business";
import type { LeadDoc } from "@/types/lead";
import type { ApiUsageDoc, EnrichmentJobDoc, SearchCacheDoc, TemplateDoc } from "@/types/misc";
import type { AuditAssetDoc, AuditDoc, AuditJobDoc, NotificationDoc, ReportViewDoc, SettingsDoc } from "@/types/audit";

export const COLLECTIONS = {
  businesses: "businesses",
  searches: "searches",
  leads: "leads",
  templates: "templates",
  enrichmentJobs: "enrichmentJobs",
  apiUsage: "apiUsage",
  audits: "audits",
  auditJobs: "auditJobs",
  auditAssets: "auditAssets",
  reportViews: "reportViews",
  notifications: "notifications",
  settings: "settings",
} as const;

export type Collections = {
  businesses: Collection<BusinessDoc>;
  searches: Collection<SearchCacheDoc>;
  leads: Collection<LeadDoc>;
  templates: Collection<TemplateDoc>;
  enrichmentJobs: Collection<EnrichmentJobDoc>;
  apiUsage: Collection<ApiUsageDoc>;
  audits: Collection<AuditDoc>;
  auditJobs: Collection<AuditJobDoc>;
  auditAssets: Collection<AuditAssetDoc>;
  reportViews: Collection<ReportViewDoc>;
  notifications: Collection<NotificationDoc>;
  settings: Collection<SettingsDoc>;
};

export function collectionsFor(db: Db): Collections {
  return {
    businesses: db.collection<BusinessDoc>(COLLECTIONS.businesses),
    searches: db.collection<SearchCacheDoc>(COLLECTIONS.searches),
    leads: db.collection<LeadDoc>(COLLECTIONS.leads),
    templates: db.collection<TemplateDoc>(COLLECTIONS.templates),
    enrichmentJobs: db.collection<EnrichmentJobDoc>(COLLECTIONS.enrichmentJobs),
    apiUsage: db.collection<ApiUsageDoc>(COLLECTIONS.apiUsage),
    audits: db.collection<AuditDoc>(COLLECTIONS.audits),
    auditJobs: db.collection<AuditJobDoc>(COLLECTIONS.auditJobs),
    auditAssets: db.collection<AuditAssetDoc>(COLLECTIONS.auditAssets),
    reportViews: db.collection<ReportViewDoc>(COLLECTIONS.reportViews),
    notifications: db.collection<NotificationDoc>(COLLECTIONS.notifications),
    settings: db.collection<SettingsDoc>(COLLECTIONS.settings),
  };
}

export async function collections(): Promise<Collections> {
  return collectionsFor(await getDb());
}
