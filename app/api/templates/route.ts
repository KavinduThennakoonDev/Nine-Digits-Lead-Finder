import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { TemplateInputSchema } from "@/types/misc";
import { createTemplate, listTemplates } from "@/lib/templates/service";
import { requireDb } from "@/lib/leads/route-helpers";

export async function GET() {
  return withUser(RATE_LIMITS.read, async () => {
    requireDb();
    return NextResponse.json({ templates: await listTemplates() });
  });
}

export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.write, async (user) => {
    requireDb();
    const input = TemplateInputSchema.parse(await request.json());
    return NextResponse.json({ template: await createTemplate(input, user.email) }, { status: 201 });
  });
}
