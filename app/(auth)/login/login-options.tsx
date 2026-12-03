import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AlertTriangle, LogIn, Wrench } from "lucide-react";
import { auth, googleConfigured, isAllowedEmail, signIn } from "@/auth";
import { devLoginEnabled, env } from "@/lib/env";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/primitives";

const ERRORS: Record<string, string> = {
  AccessDenied: "That account isn't on the Nine Digits team allowlist. Ask an admin to add your email to ALLOWED_EMAILS.",
  CredentialsSignin: "That email isn't on the allowlist.",
  Configuration: "Sign-in is misconfigured on the server. Check AUTH_SECRET and the Google OAuth keys.",
  OAuthAccountNotLinked: "This email is already linked to a different sign-in method.",
};

function safeNext(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

export async function LoginOptions({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  await connection();
  const params = await searchParams;
  const next = safeNext(params.next);

  const session = await auth();
  if (session?.user?.email && isAllowedEmail(session.user.email)) redirect(next);

  const errorKey = Array.isArray(params.error) ? params.error[0] : params.error;
  const error = errorKey ? (ERRORS[errorKey] ?? "Sign-in failed. Please try again.") : null;
  const google = googleConfigured();
  const dev = devLoginEnabled();
  const allowlistEmpty = env().ALLOWED_EMAILS.length === 0;

  async function googleSignIn() {
    "use server";
    await signIn("google", { redirectTo: next });
  }

  async function devSignIn(formData: FormData) {
    "use server";
    await signIn("dev", { email: String(formData.get("email") ?? ""), redirectTo: next });
  }

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="flex gap-3 rounded-xl border border-danger/35 bg-danger/10 p-3 text-sm text-[#ffb3ba]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{error}</p>
        </div>
      )}

      {allowlistEmpty && (
        <p className="rounded-xl border border-amber/35 bg-amber/10 p-3 text-sm text-amber-bright">
          ALLOWED_EMAILS is empty, so nobody can sign in yet. Add team emails to <code>.env.local</code>.
        </p>
      )}

      {google ? (
        <form action={googleSignIn}>
          <Button type="submit" size="lg" className="w-full">
            <GoogleG />
            Continue with Google
          </Button>
        </form>
      ) : (
        <p className="rounded-xl border border-line-strong bg-white/[0.03] p-3 text-sm text-ink-dim">
          Google sign-in isn&apos;t configured. Set <code>AUTH_GOOGLE_ID</code> and <code>AUTH_GOOGLE_SECRET</code> (see README).
        </p>
      )}

      {dev && (
        <form action={devSignIn} className="space-y-2 rounded-xl border border-dashed border-amber/40 p-4">
          <div className="flex items-center gap-2 text-amber-bright">
            <Wrench className="size-4" aria-hidden />
            <span className="text-xs font-semibold uppercase tracking-wider">Dev login (local only)</span>
          </div>
          <Label htmlFor="dev-email" className="sr-only">
            Allowlisted email
          </Label>
          <div className="flex gap-2">
            <Input id="dev-email" name="email" type="email" required placeholder="you@9dgits.com" autoComplete="email" />
            <Button type="submit" variant="secondary">
              <LogIn /> Enter
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function GoogleG() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path fill="#fff" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.4a4.62 4.62 0 0 1-2 3.03v2.5h3.24c1.9-1.75 2.96-4.33 2.96-7.34Z" />
      <path fill="#fff" fillOpacity=".85" d="M12 22c2.7 0 4.98-.9 6.64-2.43l-3.24-2.5c-.9.6-2.05.95-3.4.95-2.6 0-4.82-1.76-5.6-4.13H3.06v2.58A10 10 0 0 0 12 22Z" />
      <path fill="#fff" fillOpacity=".7" d="M6.4 13.89a6 6 0 0 1 0-3.78V7.53H3.06a10 10 0 0 0 0 8.94l3.34-2.58Z" />
      <path fill="#fff" fillOpacity=".9" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.53l3.34 2.58C7.18 7.74 9.4 5.98 12 5.98Z" />
    </svg>
  );
}
