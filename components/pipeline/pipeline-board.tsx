"use client";

import { useCallback, useMemo, useState } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { AnimatePresence } from "motion/react";
import { AlarmClock, Ban, Columns3, Download, Eye, Inbox, Search, Table2 } from "lucide-react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import { LEAD_STATUSES, type LeadDTO, type LeadStatus, type LeadSummary } from "@/types/lead";
import { leadsApi, summaryOf, type PipelineItem } from "@/lib/leads/client";
import type { OutreachContext } from "@/lib/leads/context";
import type { TemplateDTO } from "@/lib/templates/fill";
import { downloadBlob, tableToCsv } from "@/lib/export/csv";
import { pipelineTable } from "@/lib/export/table";
import { tableToXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import { LeadBadge } from "@/components/brand/lead-badge";
import { CategoryIcon } from "@/components/brand/category-icon";
import { GradeBadge } from "@/components/audit/grade-badge";
import { EmptyState, Panel } from "@/components/ui/primitives";
import { BusinessDrawer } from "@/components/results/business-drawer";
import { useAuditRunner } from "@/hooks/use-audit-runner";
import { cn } from "@/lib/utils";
import { isOverdue, STATUS_META } from "./status";

type Props = { initialItems: PipelineItem[]; templates: TemplateDTO[]; me: { email: string; name: string | null }; team: string[] };
type View = "board" | "table";

const OPEN: LeadStatus[] = ["New", "Contacted", "Replied", "Meeting", "Proposal sent"];
const REPLIED_OR_LATER: LeadStatus[] = ["Replied", "Meeting", "Proposal sent", "Won"];

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const ownerName = (email: string | null, me: string) => (!email ? "Unassigned" : email === me ? "You" : email.split("@")[0]);

export function PipelineBoard({ initialItems, templates, me, team }: Props) {
  const [items, setItems] = useState(initialItems);
  const [view, setView] = useState<View>("board");
  const [owner, setOwner] = useState<string>("all");
  const [q, setQ] = useState("");
  const [onlyDue, setOnlyDue] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const patchLead = useCallback((l: LeadDTO) => setItems((list) => list.map((it) => (it.lead.id === l.id ? { ...it, lead: l } : it))), []);
  const patchSummary = useCallback(
    (s: LeadSummary) => setItems((list) => list.map((it) => (it.lead.id === s.id ? { ...it, lead: { ...it.lead, ...s } } : it))),
    [],
  );
  const patchBusiness = useCallback((b: BusinessDTO) => setItems((list) => list.map((it) => (it.business.id === b.id ? { ...it, business: b } : it))), []);
  const patchBusinesses = useCallback((bs: BusinessDTO[]) => {
    const byId = new Map(bs.map((b) => [b.id, b]));
    setItems((list) => list.map((it) => (byId.has(it.business.id) ? { ...it, business: byId.get(it.business.id)! } : it)));
  }, []);
  const audits = useAuditRunner(patchBusinesses);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(({ lead, business }) => {
      if (owner === "me" && lead.owner !== me.email) return false;
      if (owner === "unassigned" && lead.owner) return false;
      if (owner !== "all" && owner !== "me" && owner !== "unassigned" && lead.owner !== owner) return false;
      if (onlyDue && !isOverdue(lead.followUpAt, lead.status)) return false;
      if (needle && !`${business.name} ${business.city ?? ""} ${business.category}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [items, owner, q, onlyDue, me.email]);

  const stats = useMemo(() => {
    const contacted = filtered.filter((i) => i.lead.status !== "New").length;
    const replied = filtered.filter((i) => REPLIED_OR_LATER.includes(i.lead.status)).length;
    const won = filtered.filter((i) => i.lead.status === "Won").length;
    const due = filtered.filter((i) => isOverdue(i.lead.followUpAt, i.lead.status)).length;
    const open = filtered.filter((i) => OPEN.includes(i.lead.status)).length;
    return { contacted, replied, won, due, open, total: filtered.length };
  }, [filtered]);

  const owners = useMemo(() => [...new Set([...team, ...items.map((i) => i.lead.owner).filter((o): o is string => Boolean(o))])], [team, items]);

  async function move(id: string, status: LeadStatus) {
    const item = items.find((i) => i.lead.id === id);
    if (!item || item.lead.status === status) return;
    const before = item.lead;
    patchLead({ ...before, status }); // optimistic
    try {
      const { lead } = await leadsApi.update(id, { status });
      patchLead(lead);
      toast.success(`${item.business.name} → ${status}`);
    } catch (err) {
      patchLead(before);
      toast.error("Couldn't move the lead", { description: (err as Error).message });
    }
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const onDragStart = (e: DragStartEvent) => setDragId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    if (e.over) void move(String(e.active.id), e.over.id as LeadStatus);
  };

  const open = items.find((i) => i.lead.id === openId) ?? null;
  const ctx: OutreachContext = useMemo(
    () => ({
      me,
      team,
      templates,
      leadFor: (businessId) => {
        const it = items.find((i) => i.business.id === businessId);
        return it ? summaryOf(it.lead) : undefined;
      },
      setLead: patchSummary,
      logOutreach: (b, channel, template) => {
        leadsApi
          .outreach(b.id, channel, template)
          .then(({ lead }) => patchSummary(lead))
          .catch((err: Error) => toast.error("Couldn't log the contact", { description: err.message }));
      },
      save: async () => undefined, // everything here is already in the pipeline
      optOut: async (b) => {
        const { lead } = await leadsApi.optOut(b.id);
        patchSummary(lead);
      },
    }),
    [me, team, templates, items, patchSummary],
  );

  const exportName = `pipeline-${new Date().toISOString().slice(0, 10)}`;
  const dragItem = dragId ? items.find((i) => i.lead.id === dragId) : null;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Pipeline</h1>
          <p className="mt-1 text-sm text-ink-dim">
            {stats.open} open · {stats.total} total{owner !== "all" || q || onlyDue ? " (filtered)" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search leads"
              aria-label="Search leads"
              className="h-9 w-44 rounded-xl border border-line bg-navy/60 pl-8 pr-3 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
            />
          </div>
          <select
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            aria-label="Filter by owner"
            className="h-9 rounded-xl border border-line bg-navy px-2.5 text-xs text-ink focus:border-signal/50 focus:outline-none"
          >
            <option value="all">All owners</option>
            <option value="me">Mine</option>
            <option value="unassigned">Unassigned</option>
            {owners.filter((o) => o !== me.email).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <div className="flex rounded-xl border border-line p-0.5" role="tablist" aria-label="View">
            {(
              [
                ["board", Columns3, "Board"],
                ["table", Table2, "Table"],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn("flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium", view === v ? "bg-white/[0.08] text-ink" : "text-ink-mute hover:text-ink")}
              >
                <Icon className="size-3.5" aria-hidden /> {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!filtered.length}
            onClick={() => downloadBlob(`${exportName}.xlsx`, tableToXlsx(pipelineTable(filtered), "Pipeline") as BlobPart, XLSX_MIME)}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-xs text-ink-dim hover:text-ink disabled:opacity-40"
          >
            <Download className="size-3.5" aria-hidden /> XLSX
          </button>
          <button
            type="button"
            disabled={!filtered.length}
            onClick={() => downloadBlob(`${exportName}.csv`, tableToCsv(pipelineTable(filtered)), "text/csv;charset=utf-8")}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-xs text-ink-dim hover:text-ink disabled:opacity-40"
          >
            <Download className="size-3.5" aria-hidden /> CSV
          </button>
        </div>
      </header>

      {/* Conversion: one series (leads reaching each stage), single hue, counts in text ink. */}
      <section aria-label="Conversion" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FunnelTile label="Contacted" value={stats.contacted} of={stats.total} hint={`${stats.contacted} of ${stats.total} leads have been contacted`} />
        <FunnelTile label="Replied" value={stats.replied} of={stats.contacted} hint={`${stats.replied} of ${stats.contacted} contacted leads replied or went further`} />
        <FunnelTile label="Won" value={stats.won} of={stats.contacted} hint={`${stats.won} of ${stats.contacted} contacted leads were won`} />
        <button
          type="button"
          onClick={() => setOnlyDue((v) => !v)}
          aria-pressed={onlyDue}
          className={cn(
            "glass rounded-panel p-4 text-left transition-colors",
            stats.due ? "hover:border-danger/40" : "",
            onlyDue && "border-danger/50 bg-danger/[0.08]",
          )}
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-mute">
            <AlarmClock className={cn("size-3.5", stats.due ? "text-danger" : "")} aria-hidden /> Follow-ups due
          </p>
          <p className={cn("mt-1 font-display text-3xl font-semibold tabular-nums", stats.due ? "text-danger" : "text-ink")}>{stats.due}</p>
          <p className="text-[11px] text-ink-mute">{onlyDue ? "Showing due only · click to show all" : stats.due ? "Click to show only these" : "Nothing overdue"}</p>
        </button>
      </section>

      {items.length === 0 ? (
        <Panel>
          <EmptyState icon={<Inbox className="size-5" />} title="No leads yet">
            Search for businesses, then use <strong>Save</strong> or contact one: it lands here as New or Contacted.
          </EmptyState>
        </Panel>
      ) : view === "board" ? (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6">
            {LEAD_STATUSES.map((status) => (
              <Column key={status} status={status} items={filtered.filter((i) => i.lead.status === status)} me={me.email} onOpen={setOpenId} dragId={dragId} />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>{dragItem ? <Card item={dragItem} me={me.email} overlay /> : null}</DragOverlay>
        </DndContext>
      ) : (
        <LeadTable items={filtered} me={me.email} onOpen={setOpenId} onMove={move} />
      )}

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex justify-end bg-space/60 backdrop-blur-[2px]" onClick={() => setOpenId(null)}>
            <div className="h-full w-full max-w-[460px] p-0 sm:p-3" onClick={(e) => e.stopPropagation()}>
              <BusinessDrawer
                key={open.business.id}
                business={open.business}
                onClose={() => setOpenId(null)}
                editable
                outreach={ctx}
                onLead={patchLead}
                onUpdated={patchBusiness}
                audits={audits}
                className="h-full max-sm:rounded-none max-sm:bg-space"
              />
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function FunnelTile({ label, value, of, hint }: { label: string; value: number; of: number; hint: string }) {
  const pct = of ? Math.round((value / of) * 100) : 0;
  return (
    <div className="glass rounded-panel p-4" title={hint}>
      <p className="text-[11px] font-medium uppercase tracking-wider text-ink-mute">{label}</p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="font-display text-3xl font-semibold tabular-nums">{value}</span>
        <span className="text-xs tabular-nums text-ink-dim">{of ? `${pct}%` : "–"}</span>
      </p>
      <div className="mt-2 h-1.5 rounded-full bg-white/[0.06]" role="img" aria-label={hint}>
        <div className="h-full rounded-full bg-signal" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Column({
  status, items, me, onOpen, dragId,
}: { status: LeadStatus; items: PipelineItem[]; me: string; onOpen: (id: string) => void; dragId: string | null }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-label={`${status}: ${items.length}`}
      className={cn(
        "glass flex max-h-[calc(100dvh-300px)] min-h-64 w-72 shrink-0 flex-col rounded-panel bg-gradient-to-b to-transparent transition-colors",
        STATUS_META[status].column,
        isOver && dragId && "border-signal/50 bg-signal/[0.05]",
      )}
    >
      <header className="flex items-center justify-between border-b border-line px-3 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className={cn("size-2 rounded-full", STATUS_META[status].dot)} aria-hidden /> {status}
        </h2>
        <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] tabular-nums text-ink-dim">{items.length}</span>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
        {items.map((it) => (
          <DraggableCard key={it.lead.id} item={it} me={me} onOpen={onOpen} />
        ))}
        {!items.length && <p className="px-2 py-6 text-center text-xs text-ink-mute">Drop leads here</p>}
      </div>
    </section>
  );
}

function DraggableCard({ item, me, onOpen }: { item: PipelineItem; me: string; onOpen: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: item.lead.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(item.lead.id)}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented) onOpen(item.lead.id);
      }}
      aria-roledescription="Draggable lead. Press space to pick up, arrows to move, space to drop."
      className={cn("cursor-grab touch-manipulation rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-signal/60 active:cursor-grabbing", isDragging && "opacity-30")}
    >
      <Card item={item} me={me} />
    </div>
  );
}

function Card({ item: { lead, business: b }, me, overlay }: { item: PipelineItem; me: string; overlay?: boolean }) {
  const overdue = isOverdue(lead.followUpAt, lead.status);
  return (
    <article
      className={cn(
        "rounded-xl border border-line bg-navy/80 p-3 text-left transition-colors hover:border-line-strong",
        overdue && "border-danger/45",
        overlay && "rotate-2 shadow-2xl ring-1 ring-signal/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium leading-tight">{b.name}</p>
        <span className="flex shrink-0 items-center gap-1">
          {b.auditGrade && <GradeBadge grade={b.auditGrade} score={b.auditScore} />}
          <LeadBadge label={b.leadLabel} className="px-1.5 text-[9px]" />
        </span>
      </div>
      <p className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-ink-mute">
        <CategoryIcon categoryKey={b.categoryKey} className="size-3" /> {b.category}
        {b.city ? ` · ${b.city}` : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
        <span className="text-ink-dim">{ownerName(lead.owner, me)}</span>
        {lead.followUpAt && (
          <span className={cn("flex items-center gap-1", overdue ? "font-medium text-danger" : "text-ink-mute")}>
            <AlarmClock className="size-3" aria-hidden />
            {overdue ? "Due " : ""}
            {shortDate(lead.followUpAt)}
          </span>
        )}
        {lead.doNotContact && (
          <span className="flex items-center gap-1 text-danger">
            <Ban className="size-3" aria-hidden /> Opted out
          </span>
        )}
        {b.reportOpenedAt && (
          <span className="flex items-center gap-1 font-medium text-signal-bright" title={`Audit report last opened ${new Date(b.reportOpenedAt).toLocaleString()}`}>
            <Eye className="size-3" aria-hidden /> Report opened
          </span>
        )}
      </div>
    </article>
  );
}

function LeadTable({ items, me, onOpen, onMove }: { items: PipelineItem[]; me: string; onOpen: (id: string) => void; onMove: (id: string, s: LeadStatus) => void }) {
  const [sort, setSort] = useState<"followUp" | "updated" | "score" | "name">("followUp");
  const sorted = useMemo(() => {
    const list = [...items];
    const t = (iso: string | null) => (iso ? new Date(iso).getTime() : Infinity);
    if (sort === "followUp") list.sort((a, b) => t(a.lead.followUpAt) - t(b.lead.followUpAt));
    if (sort === "updated") list.sort((a, b) => b.lead.updatedAt.localeCompare(a.lead.updatedAt));
    if (sort === "score") list.sort((a, b) => b.business.leadScore - a.business.leadScore);
    if (sort === "name") list.sort((a, b) => a.business.name.localeCompare(b.business.name));
    return list;
  }, [items, sort]);
  const th = (key: typeof sort, label: string) => (
    <th scope="col" className="px-3 py-2 font-medium">
      <button type="button" onClick={() => setSort(key)} className={cn("hover:text-ink", sort === key && "text-ink")} aria-pressed={sort === key}>
        {label}
        {sort === key ? " ↓" : ""}
      </button>
    </th>
  );
  return (
    <Panel className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-ink-mute">
            {th("name", "Business")}
            <th scope="col" className="px-3 py-2 font-medium">Status</th>
            {th("score", "Lead")}
            <th scope="col" className="px-3 py-2 font-medium">Owner</th>
            {th("followUp", "Follow-up")}
            {th("updated", "Last activity")}
          </tr>
        </thead>
        <tbody>
          {sorted.map(({ lead, business: b }) => {
            const overdue = isOverdue(lead.followUpAt, lead.status);
            return (
              <tr key={lead.id} className="border-b border-line/60 hover:bg-white/[0.03]">
                <td className="px-3 py-2.5">
                  <button type="button" onClick={() => onOpen(lead.id)} className="text-left font-medium hover:text-signal-bright">
                    {b.name}
                  </button>
                  <p className="text-[11px] text-ink-mute">
                    {b.category}
                    {b.city ? ` · ${b.city}` : ""}
                    {lead.doNotContact && <span className="text-danger"> · opted out</span>}
                  </p>
                </td>
                <td className="px-3 py-2.5">
                  <label className="sr-only" htmlFor={`st-${lead.id}`}>
                    Status for {b.name}
                  </label>
                  <select
                    id={`st-${lead.id}`}
                    value={lead.status}
                    onChange={(e) => onMove(lead.id, e.target.value as LeadStatus)}
                    className="h-7 rounded-lg border border-line bg-navy px-1.5 text-xs text-ink focus:border-signal/50 focus:outline-none"
                  >
                    {LEAD_STATUSES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <LeadBadge label={b.leadLabel} className="px-1.5 text-[9px]" />
                    <span className="tabular-nums text-xs text-ink-dim">{b.leadScore}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-dim">{ownerName(lead.owner, me)}</td>
                <td className={cn("px-3 py-2.5 text-xs", overdue ? "font-medium text-danger" : "text-ink-dim")}>
                  {lead.followUpAt ? `${overdue ? "Due · " : ""}${shortDate(lead.followUpAt)}` : "–"}
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-mute">
                  {shortDate(lead.updatedAt)}
                  {lead.lastContactedAt && <span className="block">contacted {shortDate(lead.lastContactedAt)}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!sorted.length && <p className="p-6 text-center text-sm text-ink-mute">No leads match these filters.</p>}
    </Panel>
  );
}

