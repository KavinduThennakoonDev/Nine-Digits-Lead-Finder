import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { requireApiUser, UnauthorizedError, type SessionUser } from "@/lib/auth-guard";
import { checkRateLimit, type RateLimitRule } from "@/lib/rate-limit";
import { MissingEnvError } from "@/lib/env";

import { HttpError } from "@/lib/http-error";

export { HttpError };

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof UnauthorizedError) return NextResponse.json({ error: err.message }, { status: 401 });
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? "Invalid request", issues: err.issues }, { status: 400 });
  }
  if (err instanceof MissingEnvError) return NextResponse.json({ error: err.message }, { status: 503 });
  console.error("[api] unhandled error", err);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}

/** Authenticated + rate-limited Route Handler wrapper. */
export async function withUser(
  rule: RateLimitRule,
  fn: (user: SessionUser) => Promise<Response>,
): Promise<Response> {
  try {
    const user = await requireApiUser();
    const rl = checkRateLimit(`${rule.name}:${user.email}`, rule);
    if (!rl.ok) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${Math.ceil(rl.retryAfterMs / 1000)} s.` },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }
    return await fn(user);
  } catch (err) {
    unstable_rethrow(err); // let Next.js internal signals (prerender bail-out, redirects) through
    return errorResponse(err);
  }
}
