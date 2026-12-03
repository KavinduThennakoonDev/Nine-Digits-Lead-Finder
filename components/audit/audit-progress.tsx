import { Check, Circle, Loader2, Minus, X } from "lucide-react";
import { STEP_LABELS, type AuditProgress } from "@/types/audit";
import { cn } from "@/lib/utils";

/** Live step list while an audit runs. */
export function AuditProgressView({ progress, className }: { progress: AuditProgress; className?: string }) {
  const steps = progress.steps.filter((s) => !(s.id === "competitors" && s.status === "skipped"));
  const done = progress.steps.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "failed").length;
  const pct = progress.steps.length ? Math.round((done / progress.steps.length) * 100) : 0;
  return (
    <div className={cn("rounded-xl border border-line bg-white/[0.02] p-3", className)} aria-live="polite">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <Loader2 className="size-3.5 animate-spin text-signal-bright" aria-hidden />
          {progress.status === "queued" ? "Waiting to start…" : "Auditing…"}
        </span>
        <span className="tabular-nums text-ink-mute">{pct}%</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
        {steps.map((s) => (
          <li key={s.id} className={cn("flex items-center gap-1.5 text-[11px]", s.status === "running" ? "text-ink" : s.status === "pending" ? "text-ink-mute" : "text-ink-dim")}>
            {s.status === "done" ? (
              <Check className="size-3 text-signal-bright" aria-hidden />
            ) : s.status === "running" ? (
              <Loader2 className="size-3 animate-spin text-signal-bright" aria-hidden />
            ) : s.status === "failed" ? (
              <X className="size-3 text-danger" aria-hidden />
            ) : s.status === "skipped" ? (
              <Minus className="size-3" aria-hidden />
            ) : (
              <Circle className="size-2.5" aria-hidden />
            )}
            {STEP_LABELS[s.id]}
            <span className="sr-only">: {s.status}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-ink-mute">Usually 1–3 minutes. You can close this; the audit keeps running.</p>
    </div>
  );
}
