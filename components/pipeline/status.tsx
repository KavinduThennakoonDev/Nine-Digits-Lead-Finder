import type { LeadStatus } from "@/types/lead";
import { cn } from "@/lib/utils";

export const STATUS_META: Record<LeadStatus, { dot: string; chip: string; column: string }> = {
  New: { dot: "bg-sky", chip: "border-sky/35 bg-sky/10 text-sky", column: "from-sky/10" },
  Contacted: { dot: "bg-ink-dim", chip: "border-line-strong bg-white/[0.06] text-ink-dim", column: "from-white/[0.06]" },
  Replied: { dot: "bg-amber", chip: "border-amber/40 bg-amber/10 text-amber-bright", column: "from-amber/10" },
  Meeting: { dot: "bg-amber-bright", chip: "border-amber/50 bg-amber/15 text-amber-bright", column: "from-amber/15" },
  "Proposal sent": { dot: "bg-signal", chip: "border-signal/40 bg-signal/10 text-signal-bright", column: "from-signal/10" },
  Won: { dot: "bg-signal-bright", chip: "border-signal/50 bg-signal/20 text-signal-bright", column: "from-signal/20" },
  Lost: { dot: "bg-danger", chip: "border-danger/35 bg-danger/10 text-danger", column: "from-danger/10" },
};

export function StatusChip({ status, className }: { status: LeadStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold", STATUS_META[status].chip, className)}>
      <span className={cn("size-1.5 rounded-full", STATUS_META[status].dot)} aria-hidden />
      {status}
    </span>
  );
}

/** Follow-up due today or earlier (and the lead still open). */
export function isOverdue(followUpAt: string | null, status: LeadStatus, now = new Date()): boolean {
  if (!followUpAt || status === "Won" || status === "Lost") return false;
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return new Date(followUpAt).getTime() <= end.getTime();
}
