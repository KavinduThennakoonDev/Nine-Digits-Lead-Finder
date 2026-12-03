"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, Eye } from "lucide-react";
import type { NotificationDTO } from "@/lib/notifications";
import { cn } from "@/lib/utils";

const POLL_MS = 60_000;

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** "Report opened" alerts. Polls once a minute while the tab is visible. */
export function NotificationBell() {
  const [items, setItems] = useState<NotificationDTO[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      if (!res.ok) return;
      const data = (await res.json()) as { items: NotificationDTO[]; unread: number };
      setItems(data.items);
      setUnread(data.unread);
    } catch {
      // offline: try again next tick
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(body: { ids: string[] } | { all: true }) {
    const ids = "all" in body ? null : new Set(body.ids);
    setItems((list) => list.map((n) => (!ids || ids.has(n.id) ? { ...n, read: true } : n)));
    setUnread((u) => (ids ? Math.max(0, u - items.filter((n) => !n.read && ids.has(n.id)).length) : 0));
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative grid size-9 place-items-center rounded-xl text-ink-mute transition-colors hover:bg-white/[0.06] hover:text-ink"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      {open && (
        <div className="glass absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-2xl border border-line-strong shadow-2xl" role="dialog" aria-label="Notifications">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={() => markRead({ all: true })} className="text-xs text-signal-bright hover:underline">
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-ink-mute">You&apos;ll see an alert here when a business opens its audit report.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={`/audit?open=${n.auditId}`}
                    onClick={() => {
                      setOpen(false);
                      if (!n.read) void markRead({ ids: [n.id] });
                    }}
                    className={cn("flex gap-2.5 px-3 py-2.5 text-sm hover:bg-white/[0.05]", !n.read && "bg-signal/[0.06]")}
                  >
                    <Eye className={cn("mt-0.5 size-4 shrink-0", n.read ? "text-ink-mute" : "text-signal-bright")} aria-hidden />
                    <span className="min-w-0">
                      <span className={cn("block leading-snug", n.read ? "text-ink-dim" : "text-ink")}>{n.title}</span>
                      <span className="text-[11px] text-ink-mute">{ago(n.createdAt)}</span>
                    </span>
                    {!n.read && <span className="ml-auto mt-1.5 size-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
