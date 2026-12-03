import NextAuth, { type NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { MongoDBAdapter } from "@auth/mongodb-adapter";
import { z } from "zod";
import { devLoginEnabled, env } from "@/lib/env";
import { getMongoClient } from "@/lib/mongodb";

/** Only Nine Digits staff on ALLOWED_EMAILS may sign in. Empty list = nobody. */
export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return env().ALLOWED_EMAILS.includes(email.trim().toLowerCase());
}

export function googleConfigured(): boolean {
  const e = env();
  return Boolean(e.AUTH_GOOGLE_ID && e.AUTH_GOOGLE_SECRET);
}

const DEV_FALLBACK_SECRET = "dev-only-insecure-secret-set-AUTH_SECRET";

function buildConfig(): NextAuthConfig {
  const e = env();
  const providers: NextAuthConfig["providers"] = [];

  if (googleConfigured()) {
    providers.push(Google({ clientId: e.AUTH_GOOGLE_ID, clientSecret: e.AUTH_GOOGLE_SECRET }));
  }

  if (devLoginEnabled()) {
    providers.push(
      Credentials({
        id: "dev",
        name: "Dev login",
        credentials: { email: { label: "Email", type: "email" } },
        authorize(raw) {
          const parsed = z.object({ email: z.email() }).safeParse(raw);
          if (!parsed.success || !isAllowedEmail(parsed.data.email)) return null;
          const email = parsed.data.email.toLowerCase();
          return { id: `dev:${email}`, email, name: email.split("@")[0] };
        },
      }),
    );
  }

  return {
    // Adapter stores users/accounts for Google sign-ins. Sessions are JWTs so
    // the dev Credentials provider works and pages don't hit the DB per request.
    adapter: e.MONGODB_URI ? MongoDBAdapter(getMongoClient, { databaseName: e.MONGODB_DB }) : undefined,
    session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 14 },
    secret: e.AUTH_SECRET ?? (e.NODE_ENV === "development" ? DEV_FALLBACK_SECRET : undefined),
    trustHost: true,
    providers,
    pages: { signIn: "/login", error: "/login" },
    callbacks: {
      signIn({ user }) {
        return isAllowedEmail(user.email);
      },
      jwt({ token }) {
        // Re-check on every refresh so removing someone from ALLOWED_EMAILS revokes access.
        if (!isAllowedEmail(token.email)) return null;
        return token;
      },
      session({ session, token }) {
        if (session.user && token.sub) session.user.id = token.sub;
        return session;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => buildConfig());
