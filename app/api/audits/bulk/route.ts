import type { NextRequest } from "next/server";
import { after, NextResponse } from "next/server";
import { withUser, HttpError } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { BulkAuditSchema } from "@/lib/audit/api-schemas";
import { createAudit, toAuditDTO } from "@/lib/audit/service";
import { getSettings } from "@/lib/audit/settings";
import { kickAuditWorker, workerOrigin } from "@/lib/audit/worker";
import type { AuditDTO } from "@/types/audit";

/** POST { businessIds, competitors?, language? } → queue audits (max `bulkLimit` per request, from Settings). */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.audit, async (user) => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const input = BulkAuditSchema.parse(await request.json());
    const { audit: limits } = await getSettings();
    const ids = [...new Set(input.businessIds)];
    if (ids.length > limits.bulkLimit) throw new HttpError(400, `Audit at most ${limits.bulkLimit} businesses at a time.`);
    const audits: AuditDTO[] = [];
    let created = 0;
    let reused = 0;
    const errors: Array<{ businessId: string; error: string }> = [];
    for (const businessId of ids) {
      try {
        const r = await createAudit({ businessId, competitors: input.competitors, language: input.language }, user.email);
        audits.push(toAuditDTO(r.audit));
        if (r.reused) reused++;
        else created++;
      } catch (err) {
        errors.push({ businessId, error: (err as Error).message });
        if (err instanceof HttpError && err.status === 429) break; // daily limit: stop here
      }
    }
    if (created) after(() => kickAuditWorker(workerOrigin(request.nextUrl.origin)));
    return NextResponse.json({ audits, created, reused, errors });
  });
}
