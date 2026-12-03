import { NextResponse, type NextRequest } from "next/server";
import { withPublic } from "@/lib/public-api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { currentUser } from "@/lib/auth-guard";
import { recordReportView } from "@/lib/audit/public";

/**
 * POST → logs that the prospect opened their report (sent by the page once
 * loaded, so link previews that only fetch HTML don't count). Staff who are
 * signed in, and bots, are not counted. The IP is used for rate limiting only.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/r/[slug]/view">) {
  return withPublic(req, RATE_LIMITS.reportView, async () => {
    if (!process.env.MONGODB_URI) return new NextResponse(null, { status: 204 });
    const { slug } = await ctx.params;
    if (await currentUser()) return NextResponse.json({ counted: false, reason: "staff" });
    const counted = await recordReportView(slug, { userAgent: req.headers.get("user-agent"), country: req.headers.get("x-vercel-ip-country") });
    return NextResponse.json({ counted });
  });
}
