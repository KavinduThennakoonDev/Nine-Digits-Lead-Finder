import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { errorResponse } from "@/lib/api";
import { checkRateLimit, type RateLimitRule } from "@/lib/rate-limit";

/** The caller's IP, for rate limiting only (it is never stored). */
export function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

/** Rate-limited, unauthenticated Route Handler wrapper for the public report. */
export async function withPublic(req: NextRequest, rule: RateLimitRule, fn: () => Promise<Response>): Promise<Response> {
  try {
    const rl = checkRateLimit(`${rule.name}:${clientIp(req)}`, rule);
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } });
    }
    return await fn();
  } catch (err) {
    unstable_rethrow(err);
    return errorResponse(err);
  }
}
