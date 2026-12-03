import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { optOut } from "@/lib/leads/service";
import { requireDb } from "@/lib/leads/route-helpers";

const Body = z.object({ businessId: z.string().regex(/^[0-9a-f]{24}$/i) });

/** POST { businessId } → mark do-not-contact (creates the lead if needed). */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.write, async (user) => {
    requireDb();
    const { businessId } = Body.parse(await request.json());
    return NextResponse.json({ lead: await optOut(new ObjectId(businessId), user.email) });
  });
}
