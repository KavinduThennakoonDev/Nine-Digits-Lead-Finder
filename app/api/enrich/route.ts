import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { EnrichIdsSchema } from "@/lib/enrich/api-schemas";
import { enqueueEnrichment, jobStatus, parseObjectIds } from "@/lib/enrich/queue";

/** POST { ids } → queue enrichment jobs (one open job per business). */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.enrich, async (user) => {
    requireEnv("MONGODB_URI", "Enrichment needs the database.");
    const { ids } = EnrichIdsSchema.parse(await request.json());
    const oids = parseObjectIds(ids);
    const result = await enqueueEnrichment(oids, user.email);
    return NextResponse.json({ ...result, status: await jobStatus(oids) });
  });
}
