"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, KanbanSquare, Radar, ScanSearch, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Search", icon: Radar },
  { href: "/pipeline", label: "Pipeline", icon: KanbanSquare },
  { href: "/audit", label: "Audit", icon: ScanSearch },
  { href: "/templates", label: "Templates", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function MainNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex items-center gap-0.5 overflow-x-auto sm:ml-4">
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2 rounded-xl px-2.5 text-sm font-medium transition-colors sm:px-3",
              active ? "bg-white/[0.08] text-ink" : "text-ink-mute hover:bg-white/[0.04] hover:text-ink",
            )}
          >
            <Icon className={cn("size-4", active && "text-signal-bright")} aria-hidden />
            <span className="hidden md:inline">{label}</span>
            <span className="sr-only md:hidden">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
