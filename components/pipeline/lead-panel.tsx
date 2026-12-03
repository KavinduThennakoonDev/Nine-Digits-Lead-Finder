"use client";

import { useEffect, useState } from "react";
import { Ban, BookmarkPlus, CalendarClock, History, Loader2, StickyNote, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import { LEAD_STATUSES, type LeadDTO, type LeadUpdate } from "@/types/lead";
import { leadsApi, summaryOf } from "@/lib/leads/client";
import type { OutreachContext } from "@/lib/leads/context";
import { cn } from "@/lib/utils";
import { isOverdue, StatusChip } from "./status";

const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const who = (by: string, me: string) => (by === me ? "You" : by.includes("@") ? by.split("@")[0] : by);

/** Pipeline controls for one business: status, owner, follow-up, opt-out, notes and history. */
export function LeadPanel({ business: b, ctx, onLead }: { business: BusinessDTO; ctx: OutreachContext; onLead?: (l: LeadDTO) => void }) {
  const summary = ctx.leadFor(b.id);
  const [lead, setLead] = useState<LeadDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  // Load the full lead (notes + history) whenever the business or its summary changes.
  const summaryKey = summary ? `${summary.id}|${summary.status}|${summary.doNotContact}|${summary.lastContactedAt}` : null;
  useEffect(() => {
    if (!summaryKey) return;
    let cancelled = false;
    leadsApi
      .lookup([], b.id)
      .then(({ lead: l }) => !cancelled && setLead(l))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [b.id, summaryKey]);

  const current = lead && lead.businessId === b.id ? lead : null;

  async function update(patch: LeadUpdate, done?: string) {
    if (!current) return;
    setBusy(true);
    try {
      const { lead: l } = await leadsApi.update(current.id, patch);
      setLead(l);
      ctx.setLead(summaryOf(l));
      onLead?.(l);
      if (done) toast.success(done);
    } catch (err) {
      toast.error("Couldn't update the lead", { description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!summary) {
    return (
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => ctx.save([b])}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-signal/40 bg-signal/10 px-3 text-xs font-medium text-signal-bright hover:bg-signal/20"
        >
          <BookmarkPlus className="size-3.5" aria-hidden /> Save to pipeline
        </button>
        <button
          type="button"
          onClick={() => ctx.optOut(b)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-xs text-ink-dim hover:border-danger/40 hover:text-danger"
          title="The business asked not to be contacted"
        >
          <Ban className="size-3.5" aria-hidden /> Opt-out
        </button>
      </div>
    );
  }

  if (!current) {
    return (
      <p className="flex items-center gap-2 text-xs text-ink-mute">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> <StatusChip status={summary.status} /> Loading pipeline details…
      </p>
    );
  }

  const overdue = isOverdue(current.followUpAt, current.status);
  const field = "h-8 w-full rounded-lg border border-line bg-navy px-2 text-xs text-ink focus:border-signal/50 focus:outline-none disabled:opacity-50";

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wider text-ink-mute">Status</span>
          <select value={current.status} disabled={busy} onChange={(e) => update({ status: e.target.value as LeadDTO["status"] })} className={field}>
            {LEAD_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wider text-ink-mute">Owner</span>
          <select value={current.owner ?? ""} disabled={busy} onChange={(e) => update({ owner: e.target.value || null })} className={field}>
            <option value="">Unassigned</option>
            {[...new Set([...ctx.team, ...(current.owner ? [current.owner] : [])])].map((m) => (
              <option key={m} value={m}>
                {m === ctx.me.email ? `${m} (you)` : m}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 space-y-1">
          <span className={cn("flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider", overdue ? "text-danger" : "text-ink-mute")}>
            <CalendarClock className="size-3" aria-hidden /> Follow-up {overdue && "· due"}
          </span>
          <div className="flex gap-2">
            <input
              type="date"
              value={current.followUpAt ? toLocalDate(current.followUpAt) : ""}
              disabled={busy || current.status === "Won" || current.status === "Lost"}
              onChange={(e) => update({ followUpAt: e.target.value ? fromLocalDate(e.target.value) : null }, e.target.value ? "Follow-up set" : undefined)}
              className={cn(field, "[color-scheme:dark]", overdue && "border-danger/50 text-danger")}
            />
            {[1, 3, 7].map((d) => (
              <button
                key={d}
                type="button"
                disabled={busy || current.status === "Won" || current.status === "Lost"}
                onClick={() => update({ followUpAt: inDays(d) }, `Follow-up in ${d} day${d > 1 ? "s" : ""}`)}
                className="h-8 shrink-0 rounded-lg border border-line px-2 text-[11px] text-ink-dim hover:text-ink disabled:opacity-40"
              >
                +{d}d
              </button>
            ))}
          </div>
        </label>
      </div>

      {current.doNotContact ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
          <span className="flex items-center gap-1.5">
            <Ban className="size-3.5" aria-hidden /> Do not contact: outreach is disabled.
          </span>
          <button type="button" disabled={busy} onClick={() => update({ doNotContact: false }, "Opt-out removed")} className="inline-flex items-center gap-1 text-ink-dim hover:text-ink">
            <Undo2 className="size-3" aria-hidden /> Undo
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => update({ doNotContact: true }, "Marked do not contact")}
          className="inline-flex items-center gap-1.5 text-xs text-ink-mute hover:text-danger"
        >
          <Ban className="size-3.5" aria-hidden /> Opt-out (do not contact)
        </button>
      )}

      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return;
          await update({ note: note.trim() }, "Note added");
          setNote("");
        }}
      >
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a note…"
          aria-label="Add a note"
          maxLength={2000}
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-navy/60 px-2.5 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
        />
        <button type="submit" disabled={busy || !note.trim()} className="h-8 rounded-lg border border-line-strong px-3 text-xs text-ink hover:bg-white/5 disabled:opacity-40">
          Add
        </button>
      </form>

      {current.notes.length > 0 && (
        <ul className="space-y-1.5">
          {[...current.notes].reverse().map((n, i) => (
            <li key={`${n.at}-${i}`} className="rounded-lg bg-white/[0.03] p-2 text-xs">
              <p className="flex items-center gap-1.5 text-[10px] text-ink-mute">
                <StickyNote className="size-3" aria-hidden /> {who(n.by, ctx.me.email)} · {fmt(n.at)}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-ink-dim">{n.text}</p>
            </li>
          ))}
        </ul>
      )}

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-medium text-ink-mute hover:text-ink">
          <History className="size-3.5" aria-hidden /> Contact history ({current.history.length})
        </summary>
        <ol className="mt-2 space-y-1.5 border-l border-line pl-3">
          {[...current.history].reverse().map((h, i) => (
            <li key={`${h.at}-${i}`} className="text-[11px]">
              <span className="text-ink-dim">{h.action}</span>
              <span className="block text-ink-mute">
                {who(h.by, ctx.me.email)} · {fmt(h.at)}
              </span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/** Follow-ups are stored as 09:00 local time on the chosen day. */
function fromLocalDate(v: string): string {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d, 9, 0, 0).toISOString();
}
function toLocalDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function inDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}
