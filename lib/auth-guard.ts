import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth, isAllowedEmail } from "@/auth";

export type SessionUser = { id: string; email: string; name: string | null; image: string | null };

/** The signed-in staff member, or null (public pages use this to tell staff from prospects). */
export async function currentUser(): Promise<SessionUser | null> {
  // Session reads are per-request; Auth.js also touches crypto before cookies,
  // which Cache Components would otherwise flag during prerendering.
  await connection();
  const session = await auth();
  const u = session?.user;
  if (!u?.email || !isAllowedEmail(u.email)) return null;
  return { id: u.id ?? u.email, email: u.email.toLowerCase(), name: u.name ?? null, image: u.image ?? null };
}

/** For Server Components / Server Actions: redirects to /login when signed out. */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export class UnauthorizedError extends Error {
  status = 401;
}

/** For Route Handlers: throws UnauthorizedError (handled by `apiHandler`). */
export async function requireApiUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new UnauthorizedError("Sign in required");
  return user;
}
