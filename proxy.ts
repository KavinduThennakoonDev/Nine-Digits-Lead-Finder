import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: is there a session cookie at all? Real authorization
 * (JWT validity + email allowlist) happens on the server in `requireUser` /
 * `requireApiUser`, as recommended by the Next.js auth guide.
 */

const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];
// /r and /api/r: the prospect-facing audit report (unguessable slug, no login)
const PUBLIC_PREFIXES = ["/login", "/api/auth", "/api/enrich/cron", "/api/audits/worker", "/r", "/api/r"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (hasSession) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  const url = new URL("/login", request.url);
  if (pathname !== "/") url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|textures/|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|xml)$).*)"],
};
