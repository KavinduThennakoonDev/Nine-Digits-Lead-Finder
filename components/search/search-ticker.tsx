"use client";

import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, CircleAlert, Loader2, RotateCw } from "lucide-react";
import { PROVIDER_LABELS, type SearchProvider } from "@/lib/search/types";
import { cn } from "@/lib/utils";

export type ProviderProgress = {
  provider: SearchProvider;
  state: "running" | "retrying" | "done" | "error";
  count: number;
  message?: string;
};

type Props = {
  progress: ProviderProgress[];
  phase: "idle" | "locating" | "searching" | "merging" | "done" | "error";
  message?: string | null;
  className?: string;
};

export function SearchTicker({ progress, phase, message, className }: Props) {
  if (phase === "idle") return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("glass flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-full px-4 py-2 text-xs", className)}
    >
      {phase === "locating" && (
        <span className="flex items-center gap-1.5 text-ink-dim">
          <Loader2 className="size-3.5 animate-spin text-signal-bright" aria-hidden /> Locating…
        </span>
      )}
      <AnimatePresence initial={false}>
        {progress.map((p, i) => (
          <motion.span
            key={p.provider}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-1.5"
          >
            {i > 0 && <span className="text-ink-mute" aria-hidden>·</span>}
            {p.state === "running" && <Loader2 className="size-3.5 animate-spin text-signal-bright" aria-hidden />}
            {p.state === "retrying" && <RotateCw className="size-3.5 animate-spin text-amber" aria-hidden />}
            {p.state === "done" && <CheckCircle2 className="size-3.5 text-signal-bright" aria-hidden />}
            {p.state === "error" && <CircleAlert className="size-3.5 text-danger" aria-hidden />}
            <span className="text-ink-dim">{PROVIDER_LABELS[p.provider]}:</span>
            <span className={cn("font-display tabular-nums", p.state === "error" ? "text-danger" : "text-ink")}>
              {p.state === "retrying" || p.state === "error" ? (p.message ?? "…") : `${p.count} found`}
            </span>
          </motion.span>
        ))}
      </AnimatePresence>
      {phase === "merging" && <span className="text-ink-mute">· merging…</span>}
      {message && <span className="text-ink-mute">· {message}</span>}
    </div>
  );
}
