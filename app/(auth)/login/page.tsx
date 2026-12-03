import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import { Logo } from "@/components/brand/logo";
import banner from "@/public/brand/banner.jpg";
import { OrbitBackdrop } from "@/components/brand/orbit-backdrop";
import { Skeleton } from "@/components/ui/primitives";
import { LoginOptions } from "./login-options";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-5 py-10">
      <OrbitBackdrop />
      <div className="relative z-10 w-full max-w-md animate-fade-up">
        <div className="glass overflow-hidden rounded-panel">
          <Image
            src={banner}
            alt=""
            aria-hidden
            priority
            placeholder="blur"
            sizes="448px"
            className="h-auto w-full"
          />
          <div className="p-8 sm:p-10">
            <Logo />
            <h1 className="mt-6 text-3xl font-semibold leading-tight sm:text-4xl">
              Mission control
              <br />
              <span className="text-signal-bright text-glow">
                for finding clients.
              </span>
            </h1>
            <p className="mt-3 text-sm text-ink-dim">
              Find businesses anywhere on Earth, see who needs a website or
              marketing, and track every conversation. Nine Digits team only.
            </p>
            <div className="mt-8">
              <Suspense
                fallback={
                  <div className="space-y-3">
                    <Skeleton className="h-12 w-full rounded-xl" />
                  </div>
                }
              >
                <LoginOptions searchParams={searchParams} />
              </Suspense>
            </div>
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-ink-mute">
          Internal tool · access is limited to the team allowlist
        </p>
      </div>
    </main>
  );
}
