import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { isDbConfigured } from "@/lib/mongodb";
import { listNotifications, markNotificationsRead } from "@/lib/notifications";

const MarkReadSchema = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(100) })]);

/** GET → my latest notifications and unread count. */
export async function GET() {
  return withUser(RATE_LIMITS.notifications, async (user) => {
    if (!isDbConfigured()) return NextResponse.json({ items: [], unread: 0 });
    return NextResponse.json(await listNotifications(user.email));
  });
}

/** POST { ids } | { all: true } → mark read. */
export async function POST(req: NextRequest) {
  return withUser(RATE_LIMITS.write, async (user) => {
    const body = MarkReadSchema.parse(await req.json());
    if (!isDbConfigured()) return NextResponse.json({ updated: 0 });
    const updated = await markNotificationsRead(user.email, "all" in body ? "all" : body.ids);
    return NextResponse.json({ updated });
  });
}
