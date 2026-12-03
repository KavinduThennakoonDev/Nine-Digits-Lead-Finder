import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { OutreachSchema } from "@/types/lead";
import { logOutreach } from "@/lib/leads/service";
import { requireDb } from "@/lib/leads/route-helpers";

/** POST { businessId, channel, template? } → log a WhatsApp/email/call click. */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.write, async (user) => {
    requireDb();
    const body = OutreachSchema.parse(await request.json());
    return NextResponse.json({ lead: await logOutreach(new ObjectId(body.businessId), body.channel, user.email, body.template) });
  });
}
