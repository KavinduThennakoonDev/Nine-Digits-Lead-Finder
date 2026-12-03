import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { EnrichIdsSchema } from "@/lib/enrich/api-schemas";
import { parseObjectIds } from "@/lib/enrich/queue";
import { listPipeline, saveToPipeline } from "@/lib/leads/service";
import { requireDb } from "@/lib/leads/route-helpers";

/** GET ?owner=email|unassigned → pipeline leads with their businesses. */
export async function GET(request: NextRequest) {
  return withUser(RATE_LIMITS.read, async () => {
    requireDb();
    const owner = request.nextUrl.searchParams.get("owner");
    return NextResponse.json({ items: await listPipeline({ owner: owner?.toLowerCase() || null }) });
  });
}

/** POST { ids } → "Save to pipeline" (creates New leads, keeps existing ones). */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.write, async (user) => {
    requireDb();
    const { ids } = EnrichIdsSchema.parse(await request.json());
    return NextResponse.json(await saveToPipeline(parseObjectIds(ids), user.email));
  });
}
