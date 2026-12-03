import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { env } from "@/lib/env";
import { HttpError } from "@/lib/api";
import { LeadUpdateSchema } from "@/types/lead";
import { getLead, updateLead } from "@/lib/leads/service";
import { assertObjectId, requireDb } from "@/lib/leads/route-helpers";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/leads/[id]">) {
  return withUser(RATE_LIMITS.read, async () => {
    requireDb();
    return NextResponse.json(await getLead(assertObjectId((await ctx.params).id)));
  });
}

/** PATCH { status?, owner?, followUpAt?, doNotContact?, note? } */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/leads/[id]">) {
  return withUser(RATE_LIMITS.write, async (user) => {
    requireDb();
    const id = assertObjectId((await ctx.params).id);
    const patch = LeadUpdateSchema.parse(await request.json());
    if (patch.owner && !env().ALLOWED_EMAILS.includes(patch.owner)) throw new HttpError(400, "Owner must be a team member");
    return NextResponse.json({ lead: await updateLead(id, patch, user.email) });
  });
}
