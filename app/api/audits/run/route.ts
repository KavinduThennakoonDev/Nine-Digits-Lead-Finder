import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { RunAuditsSchema } from "@/lib/audit/api-schemas";
import { processAuditBatch } from "@/lib/audit/runner";
import { auditProgress } from "@/lib/audit/service";
import { collections } from "@/lib/db/collections";
import { toBusinessDTO } from "@/lib/db/dto";

export const maxDuration = 60;

/**
 * POST { auditIds } → work on queued audits for one call (preferring these),
 * then return their progress and, for finished ones, the updated businesses
 * (new grade and lead label). The page calls it again until all are done.
 */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.auditRun, async () => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const { auditIds } = RunAuditsSchema.parse(await request.json());
    const ids = auditIds.map((id) => new ObjectId(id));
    const before = await auditProgress(ids);
    const open = before.filter((p) => p.status === "queued" || p.status === "running");
    const { processed } = open.length ? await processAuditBatch({ preferIds: open.map((p) => new ObjectId(p.auditId)), budgetMs: 50_000 }) : { processed: 0 };
    const progress = await auditProgress(ids);
    const doneBiz = progress.filter((p) => p.status === "done" && p.businessId).map((p) => new ObjectId(p.businessId!));
    const businesses = doneBiz.length ? (await (await collections()).businesses.find({ _id: { $in: doneBiz } }).toArray()).map(toBusinessDTO) : [];
    return NextResponse.json({ processed, progress, businesses });
  });
}
