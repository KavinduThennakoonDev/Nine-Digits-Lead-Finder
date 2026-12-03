import type { Collection, Db } from "mongodb";
import { getDb } from "@/lib/mongodb";
import type { BusinessDoc } from "@/types/business";
import type { LeadDoc } from "@/types/lead";
import type { ApiUsageDoc, EnrichmentJobDoc, SearchCacheDoc, TemplateDoc } from "@/types/misc";

export const COLLECTIONS = {
  businesses: "businesses",
  searches: "searches",
  leads: "leads",
  templates: "templates",
  enrichmentJobs: "enrichmentJobs",
  apiUsage: "apiUsage",
} as const;

export type Collections = {
  businesses: Collection<BusinessDoc>;
  searches: Collection<SearchCacheDoc>;
  leads: Collection<LeadDoc>;
  templates: Collection<TemplateDoc>;
  enrichmentJobs: Collection<EnrichmentJobDoc>;
  apiUsage: Collection<ApiUsageDoc>;
};

export function collectionsFor(db: Db): Collections {
  return {
    businesses: db.collection<BusinessDoc>(COLLECTIONS.businesses),
    searches: db.collection<SearchCacheDoc>(COLLECTIONS.searches),
    leads: db.collection<LeadDoc>(COLLECTIONS.leads),
    templates: db.collection<TemplateDoc>(COLLECTIONS.templates),
    enrichmentJobs: db.collection<EnrichmentJobDoc>(COLLECTIONS.enrichmentJobs),
    apiUsage: db.collection<ApiUsageDoc>(COLLECTIONS.apiUsage),
  };
}

export async function collections(): Promise<Collections> {
  return collectionsFor(await getDb());
}
