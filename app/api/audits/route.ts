import type { NextRequest } from "next/server";
import { after, NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { CreateAuditSchema, ListAuditsSchema } from "@/lib/audit/api-schemas";
import { createAudit, latestAuditFor, listAudits, toAuditDTO } from "@/lib/audit/service";
import { kickAuditWorker, workerOrigin } from "@/lib/audit/worker";

/** GET ?businessId= → that business's latest audit; otherwise past audits with filters. */
export async function GET(request: NextRequest) {
  return withUser(RATE_LIMITS.read, async () => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const q = ListAuditsSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    if (q.businessId) return NextResponse.json({ audit: await latestAuditFor(q.businessId) });
    const audits = await listAudits({
      grade: q.grade,
      status: q.status,
      categoryKey: q.category,
      since: q.days ? new Date(Date.now() - q.days * 86_400_000) : undefined,
      q: q.q,
      limit: q.limit,
    });
    return NextResponse.json({ audits });
  });
}

/** POST { businessId? | url, name?, city?, competitors?, language?, pastedReviews?, force? } → start (or reuse) an audit. */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.audit, async (user) => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const input = CreateAuditSchema.parse(await request.json());
    const { audit, reused } = await createAudit(input, user.email);
    if (!reused) after(() => kickAuditWorker(workerOrigin(request.nextUrl.origin)));
    return NextResponse.json({ audit: toAuditDTO(audit), reused }, { status: reused ? 200 : 201 });
  });
}
