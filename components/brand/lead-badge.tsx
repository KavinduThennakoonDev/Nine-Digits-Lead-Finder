import type { LeadLabel } from "@/types/business";
import { cn } from "@/lib/utils";

export const LEAD_META: Record<LeadLabel, { label: string; dot: string; badge: string; bar: string; hex: string }> = {
  hot: {
    label: "Hot",
    dot: "bg-signal-bright shadow-[0_0_10px_rgb(46_229_157/0.9)]",
    badge: "border-signal/45 bg-signal/15 text-signal-bright",
    bar: "bg-signal-bright",
    hex: "#2ee59d",
  },
  warm: {
    label: "Warm",
    dot: "bg-amber shadow-[0_0_10px_rgb(245_165_36/0.85)]",
    badge: "border-amber/45 bg-amber/12 text-amber-bright",
    bar: "bg-amber",
    hex: "#f5a524",
  },
  marketing: {
    label: "Marketing prospect",
    dot: "bg-sky",
    badge: "border-sky/35 bg-sky/10 text-sky",
    bar: "bg-sky",
    hex: "#e8f1ff",
  },
  cold: {
    label: "Cold",
    dot: "bg-ink-mute",
    badge: "border-line-strong bg-white/5 text-ink-dim",
    bar: "bg-ink-mute",
    hex: "#8391a7",
  },
};

export function LeadBadge({ label, className }: { label: LeadLabel; className?: string }) {
  const m = LEAD_META[label];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        m.badge,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", m.dot)} aria-hidden />
      {m.label}
    </span>
  );
}

export function ScoreBar({ score, label, className }: { score: number; label: LeadLabel; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)} title={`Lead score ${score}/100`}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10" role="meter" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label="Lead score">
        <div className={cn("h-full rounded-full", LEAD_META[label].bar)} style={{ width: `${score}%` }} />
      </div>
      <span className="w-7 text-right font-display text-xs tabular-nums text-ink-dim">{score}</span>
    </div>
  );
}
