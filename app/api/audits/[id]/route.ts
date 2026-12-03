import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser, HttpError } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { getAudit } from "@/lib/audit/service";
import { assertObjectId } from "@/lib/leads/route-helpers";

/** GET → one audit with all module results (and step progress while running). */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/audits/[id]">) {
  return withUser(RATE_LIMITS.read, async () => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const audit = await getAudit(assertObjectId((await ctx.params).id));
    if (!audit) throw new HttpError(404, "Audit not found");
    return NextResponse.json({ audit });
  });
}
