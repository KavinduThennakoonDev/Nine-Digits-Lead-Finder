import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { MainNav } from "@/components/shell/main-nav";
import { UserMenu } from "@/components/shell/user-menu";
import { NotificationBell } from "@/components/shell/notification-bell";
import { Skeleton } from "@/components/ui/primitives";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <header className="pointer-events-none fixed inset-x-0 top-0 z-40 px-3 pt-3 sm:px-5 sm:pt-4">
        <div className="pointer-events-auto glass mx-auto flex h-14 max-w-[1600px] items-center gap-3 rounded-2xl px-3 sm:px-4">
          <Link href="/" aria-label="Nine Digits Lead Finder — search" className="shrink-0">
            <Logo className="hidden sm:inline-flex" />
            <Logo compact className="sm:hidden" />
          </Link>
          <MainNav />
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell />
            <Suspense fallback={<Skeleton className="size-9 rounded-full" />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
