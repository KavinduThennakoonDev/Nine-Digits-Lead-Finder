import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { geocode } from "@/lib/geocode";

const Query = z.object({ q: z.string().trim().min(2).max(200) });

export async function GET(request: NextRequest) {
  return withUser(RATE_LIMITS.geocode, async () => {
    const { q } = Query.parse({ q: request.nextUrl.searchParams.get("q") ?? "" });
    const places = await geocode(q, request.signal);
    return NextResponse.json({ places });
  });
}
