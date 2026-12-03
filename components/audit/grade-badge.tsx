import type { Grade } from "@/types/audit";
import { cn } from "@/lib/utils";

/** Grade colours: green for A/B, amber for C/D, red for F. The letter is always shown, so colour is never the only cue. */
export const GRADE_META: Record<Grade, { badge: string; bar: string; text: string; label: string }> = {
  A: { badge: "border-signal/50 bg-signal/15 text-signal-bright", bar: "bg-signal-bright", text: "text-signal-bright", label: "Excellent" },
  B: { badge: "border-signal/35 bg-signal/10 text-signal-bright", bar: "bg-signal", text: "text-signal-bright", label: "Good" },
  C: { badge: "border-amber/40 bg-amber/10 text-amber-bright", bar: "bg-amber", text: "text-amber-bright", label: "Needs work" },
  D: { badge: "border-amber/55 bg-amber/15 text-amber-bright", bar: "bg-amber", text: "text-amber-bright", label: "Poor" },
  F: { badge: "border-danger/45 bg-danger/12 text-danger", bar: "bg-danger", text: "text-danger", label: "Failing" },
};

export function GradeBadge({ grade, score, className, size = "sm" }: { grade: Grade; score?: number | null; className?: string; size?: "sm" | "lg" }) {
  const m = GRADE_META[grade];
  if (size === "lg") {
    return (
      <div className={cn("grid size-16 shrink-0 place-items-center rounded-2xl border-2", m.badge, className)} aria-label={`Audit grade ${grade}${score != null ? `, ${score} out of 100` : ""}`}>
        <span className="font-display text-3xl font-bold leading-none">{grade}</span>
      </div>
    );
  }
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-display text-[10px] font-bold leading-none", m.badge, className)}
      title={`Website audit: grade ${grade}${score != null ? ` (${score}/100)` : ""}`}
      aria-label={`Audit grade ${grade}`}
    >
      {grade}
      {score != null && <span className="font-sans font-medium opacity-80">{score}</span>}
    </span>
  );
}

/** Score 0–100 to the colour of the grade it falls in. */
export function scoreTone(score: number): Grade {
  return score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F";
}

export function ScoreMeter({ label, score, className }: { label: string; score: number | null; className?: string }) {
  const tone = score === null ? null : GRADE_META[scoreTone(score)];
  return (
    <div className={cn("flex items-center gap-2 text-xs", className)}>
      <span className="w-36 shrink-0 truncate text-ink-dim">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]" role="meter" aria-valuenow={score ?? undefined} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        {score !== null && <div className={cn("h-full rounded-full", tone!.bar)} style={{ width: `${Math.max(2, score)}%` }} />}
      </div>
      <span className="w-14 text-right font-display tabular-nums text-ink">{score === null ? <span className="text-[11px] text-ink-mute">not checked</span> : score}</span>
    </div>
  );
}
