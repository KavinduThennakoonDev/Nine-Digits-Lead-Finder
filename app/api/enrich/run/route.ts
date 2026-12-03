import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { EnrichIdsSchema } from "@/lib/enrich/api-schemas";
import { jobStatus, parseObjectIds, processEnrichmentBatch } from "@/lib/enrich/queue";

export const maxDuration = 60;

/**
 * POST { ids } → process one small batch (preferring these businesses) and
 * return progress + the updated records. The UI calls it repeatedly until
 * nothing is pending, which doubles as live progress polling.
 */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.enrich, async () => {
    requireEnv("MONGODB_URI", "Enrichment needs the database.");
    const { ids } = EnrichIdsSchema.parse(await request.json());
    const oids = parseObjectIds(ids);
    const { processed, updated } = await processEnrichmentBatch({ maxJobs: 10, budgetMs: 45_000, preferIds: oids });
    const wanted = new Set(ids);
    return NextResponse.json({
      processed,
      updated: updated.filter((b) => wanted.has(b.id)),
      status: await jobStatus(oids),
    });
  });
}
