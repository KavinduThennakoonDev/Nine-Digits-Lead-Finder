import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { TemplateInputSchema } from "@/types/misc";
import { deleteTemplate, updateTemplate } from "@/lib/templates/service";
import { assertObjectId, requireDb } from "@/lib/leads/route-helpers";

export async function PUT(request: NextRequest, ctx: RouteContext<"/api/templates/[id]">) {
  return withUser(RATE_LIMITS.write, async (user) => {
    requireDb();
    const id = assertObjectId((await ctx.params).id);
    const input = TemplateInputSchema.parse(await request.json());
    return NextResponse.json({ template: await updateTemplate(id, input, user.email) });
  });
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/templates/[id]">) {
  return withUser(RATE_LIMITS.write, async () => {
    requireDb();
    await deleteTemplate(assertObjectId((await ctx.params).id));
    return NextResponse.json({ ok: true });
  });
}
