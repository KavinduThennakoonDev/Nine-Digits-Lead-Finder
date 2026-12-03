"use client";

import { useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { BookmarkPlus, Download, Filter, Globe2, Loader2, Mail, MessageCircle, Phone, ScanSearch, Search, Sparkles, Square, Star, X } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import type { BusinessDTO, LeadLabel } from "@/types/business";
import { LEAD_LABELS } from "@/types/business";
import { LEAD_META, LeadBadge, ScoreBar } from "@/components/brand/lead-badge";
import { CategoryIcon } from "@/components/brand/category-icon";
import { AnimatedNumber } from "@/components/search/animated-number";
import { EmptyState, Skeleton } from "@/components/ui/primitives";
import { businessesToCsv, downloadBlob, downloadText } from "@/lib/export/csv";
import { businessTable } from "@/lib/export/table";
import { tableToXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import type { OutreachContext } from "@/lib/leads/context";
import { StatusChip } from "@/components/pipeline/status";
import { cn } from "@/lib/utils";
import { QuickActions } from "./quick-actions";
import type { useEnrichment } from "@/hooks/use-enrichment";
import { isEnrichable } from "@/lib/enrich/client";
import { DEFAULT_FILTERS, type AuditGradeFilter, type ResultFilters, type SortKey } from "./use-result-filters";
import { GradeBadge } from "@/components/audit/grade-badge";
import type { AuditRunner } from "@/hooks/use-audit-runner";

/** Max businesses per "Audit selected" (the server also enforces the Settings limit). */
const BULK_AUDIT_MAX = 20;

type Props = {
  filtered: BusinessDTO[];
  stats: { total: number; hot: number; noWebsite: number; withEmail: number };
  filters: ResultFilters;
  setFilters: React.Dispatch<React.SetStateAction<ResultFilters>>;
  categories: Array<[string, { label: string; count: number }]>;
  activeCount: number;
  loading: boolean;
  selectedId: string | null;
  onSelect: (b: BusinessDTO) => void;
  onClose?: () => void;
  /** Omitted when nothing can be enriched. */
  enrichment?: ReturnType<typeof useEnrichment>;
  outreach?: OutreachContext | null;
  /** Website audits; omitted when no database is configured. */
  audits?: AuditRunner | null;
  exportName: string;
  className?: string;
};

const SORTS: Array<[SortKey, string]> = [
  ["score", "Best leads"],
  ["distance", "Nearest"],
  ["rating", "Top rated"],
  ["name", "Name A–Z"],
  ["audit", "Weakest website"],
];

export function ResultsPanel(p: Props) {
  const { filtered, stats, filters, setFilters } = p;
  const [showMore, setShowMore] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual is designed for this usage
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 108,
    overscan: 8,
  });

  const set = (patch: Partial<ResultFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const toggleLabel = (l: LeadLabel) =>
    set({ labels: filters.labels.includes(l) ? filters.labels.filter((x) => x !== l) : [...filters.labels, l] });
  const allSelected = filtered.length > 0 && filtered.every((b) => selected.has(b.id));
  const selectedList = filtered.filter((b) => selected.has(b.id));

  const enrich = p.enrichment;
  const enrichRunning = Boolean(enrich?.state.running);
  /** Selected rows, or the 50 best not-yet-enriched leads that have something to check. */
  const enrichTargets = (): BusinessDTO[] => {
    if (selectedList.length) return selectedList;
    const fresh = filtered.filter((b) => isEnrichable(b) && !b.enrichedAt);
    const useful = fresh.filter((b) => b.website || b.emails.length);
    return (useful.length ? useful : fresh).slice(0, 50);
  };
  const audits = p.audits;
  const auditTargets = selectedList.filter(isEnrichable);
  const counts = enrich?.state.counts;
  const finished = counts ? counts.done + counts.failed : 0;

  function exportXlsx(list: BusinessDTO[]) {
    downloadBlob(`${p.exportName}.xlsx`, tableToXlsx(businessTable(list)) as BlobPart, XLSX_MIME);
  }

  function exportCsv(list: BusinessDTO[]) {
    downloadText(`${p.exportName}-${new Date().toISOString().slice(0, 10)}.csv`, businessesToCsv(list));
  }

  return (
    <motion.section
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }}
      className={cn("glass flex min-h-0 flex-col overflow-hidden rounded-panel", p.className)}
      aria-label="Search results"
    >
      {/* Stats */}
      <dl className="grid grid-cols-4 gap-1 border-b border-line p-2">
        {[
          { k: "Total", v: stats.total, c: "text-ink", on: () => set({ labels: [], website: "any", hasEmail: false }) },
          { k: "Hot", v: stats.hot, c: "text-signal-bright text-glow", on: () => set({ labels: ["hot"] }) },
          { k: "No website", v: stats.noWebsite, c: "text-amber-bright", on: () => set({ website: "no" }) },
          { k: "With email", v: stats.withEmail, c: "text-sky", on: () => set({ hasEmail: true }) },
        ].map((s) => (
          <button key={s.k} type="button" onClick={s.on} className="rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-mute">{s.k}</dt>
            <dd className={cn("font-display text-2xl font-semibold tabular-nums", s.c)}>
              <AnimatedNumber value={s.v} />
            </dd>
          </button>
        ))}
      </dl>

      {/* Filters */}
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" aria-hidden />
            <input
              value={filters.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="Search by name or address"
              aria-label="Search results by name"
              className="h-8 w-full rounded-lg border border-line bg-navy/60 pl-8 pr-2 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
            />
          </div>
          <select
            value={filters.sort}
            onChange={(e) => set({ sort: e.target.value as SortKey })}
            aria-label="Sort results"
            className="h-8 rounded-lg border border-line bg-navy px-2 text-xs text-ink focus:border-signal/50 focus:outline-none"
          >
            {SORTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          {p.onClose && (
            <button type="button" onClick={p.onClose} className="grid size-8 place-items-center rounded-lg text-ink-mute hover:bg-white/5 hover:text-ink" aria-label="Hide results">
              <X className="size-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {LEAD_LABELS.map((l) => {
            const on = filters.labels.includes(l);
            return (
              <button
                key={l}
                type="button"
                aria-pressed={on}
                onClick={() => toggleLabel(l)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  on ? LEAD_META[l].badge : "border-line text-ink-dim hover:border-line-strong hover:text-ink",
                )}
              >
                <span className={cn("size-1.5 rounded-full", LEAD_META[l].dot)} aria-hidden />
                {l === "marketing" ? "Marketing" : LEAD_META[l].label}
              </button>
            );
          })}
          <span className="mx-1 h-4 w-px bg-line" aria-hidden />
          <Toggle on={filters.hasPhone} onClick={() => set({ hasPhone: !filters.hasPhone })} icon={Phone} label="Phone" />
          <Toggle on={filters.hasEmail} onClick={() => set({ hasEmail: !filters.hasEmail })} icon={Mail} label="Email" />
          <button
            type="button"
            onClick={() => setShowMore((s) => !s)}
            aria-expanded={showMore}
            className={cn("ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]", showMore ? "text-ink" : "text-ink-mute hover:text-ink")}
          >
            <Filter className="size-3" aria-hidden /> More
          </button>
        </div>
        {showMore && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Select label="Website" value={filters.website} onChange={(v) => set({ website: v as ResultFilters["website"] })} options={[["any", "Any"], ["no", "No website"], ["yes", "Has website"]]} />
            <Select label="Rating" value={String(filters.minRating)} onChange={(v) => set({ minRating: Number(v) })} options={[["0", "Any"], ["3.5", "3.5+"], ["4", "4.0+"], ["4.5", "4.5+"]]} />
            <Select
              label="Category"
              value={filters.category}
              onChange={(v) => set({ category: v })}
              options={[["all", "All"], ...p.categories.map(([k, v]) => [k, `${v.label} (${v.count})`] as [string, string])]}
            />
            <Select
              label="Audit grade"
              value={filters.auditGrade}
              onChange={(v) => set({ auditGrade: v as AuditGradeFilter })}
              options={[["any", "Any"], ["none", "Not audited"], ["DF", "D or F"], ["A", "A"], ["B", "B"], ["C", "C"], ["D", "D"], ["F", "F"]]}
            />
          </div>
        )}
        <div className="flex items-center gap-2 text-[11px] text-ink-mute">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(filtered.map((b) => b.id)))}
              className="size-3.5 accent-[#00a862]"
              aria-label="Select all shown results"
            />
            {selected.size ? `${selectedList.length} selected` : `${filtered.length} shown`}
          </label>
          {p.activeCount > 0 && (
            <button type="button" onClick={() => setFilters({ ...DEFAULT_FILTERS, sort: filters.sort })} className="hover:text-ink">
              · Clear filters
            </button>
          )}
          {enrich && (
            <button
              type="button"
              onClick={() => (enrichRunning ? enrich.stop() : enrich.start(enrichTargets()))}
              disabled={!enrichRunning && !filtered.length}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-signal-bright hover:bg-white/5 disabled:opacity-40"
              title={enrichRunning ? "Stop after the current batch" : "Look up emails, phones, socials and website signals"}
            >
              {enrichRunning ? <Square className="size-3" aria-hidden /> : <Sparkles className="size-3" aria-hidden />}
              {enrichRunning ? "Stop" : selectedList.length ? `Enrich (${selectedList.length})` : "Enrich 50"}
            </button>
          )}
          {audits && auditTargets.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (auditTargets.length > BULK_AUDIT_MAX) {
                  toast.error(`Audit at most ${BULK_AUDIT_MAX} businesses at a time`, { description: `${auditTargets.length} are selected.` });
                  return;
                }
                void audits.startMany(auditTargets.map((b) => b.id));
              }}
              className={cn(!enrich && "ml-auto", "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sky hover:bg-white/5")}
              title={`Run website audits for the selected businesses (max ${BULK_AUDIT_MAX})`}
            >
              <ScanSearch className="size-3" aria-hidden /> Audit ({auditTargets.length})
            </button>
          )}
          {p.outreach && (
            <button
              type="button"
              onClick={() => p.outreach?.save((selectedList.length ? selectedList : filtered).slice(0, 200))}
              disabled={!filtered.length}
              className={cn(!enrich && "ml-auto", "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-white/5 hover:text-ink disabled:opacity-40")}
              title={selectedList.length ? "Save the selected businesses to the pipeline" : "Save the shown businesses (up to 200) to the pipeline"}
            >
              <BookmarkPlus className="size-3" aria-hidden /> Save{selectedList.length ? ` (${selectedList.length})` : ""}
            </button>
          )}
          <button
            type="button"
            onClick={() => exportXlsx(selectedList.length ? selectedList : filtered)}
            disabled={!filtered.length}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-white/5 hover:text-ink disabled:opacity-40"
          >
            <Download className="size-3" aria-hidden /> XLSX
          </button>
          <button
            type="button"
            onClick={() => exportCsv(selectedList.length ? selectedList : filtered)}
            disabled={!filtered.length}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-white/5 hover:text-ink disabled:opacity-40"
          >
            <Download className="size-3" aria-hidden /> CSV{selectedList.length ? ` (${selectedList.length})` : ""}
          </button>
        </div>
      </div>

      {enrich && counts && (enrichRunning || finished > 0) && (
        <div className="border-b border-line px-4 py-2" aria-live="polite">
          <div className="flex items-center justify-between text-[11px] text-ink-dim">
            <span className="flex items-center gap-1.5">
              {enrichRunning && <Loader2 className="size-3 animate-spin text-signal-bright" aria-hidden />}
              {enrichRunning ? "Enriching" : "Enriched"} {finished}/{counts.total}
              {counts.failed > 0 && <span className="text-danger"> · {counts.failed} failed</span>}
            </span>
            {enrichRunning && <span className="text-ink-mute">1 request/s per site · robots.txt respected</span>}
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${counts.total ? (finished / counts.total) * 100 : 0}%` }} />
          </div>
        </div>
      )}

      {audits && audits.total > 0 && (audits.running > 0 || audits.finished > 0) && (
        <div className="border-b border-line px-4 py-2" aria-live="polite">
          <div className="flex items-center justify-between text-[11px] text-ink-dim">
            <span className="flex items-center gap-1.5">
              {audits.running > 0 && <Loader2 className="size-3 animate-spin text-sky" aria-hidden />}
              {audits.running > 0 ? "Auditing" : "Audited"} {audits.finished}/{audits.total}
            </span>
            {audits.running > 0 && <span className="text-ink-mute">Keeps running if you close the drawer</span>}
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-sky transition-[width] duration-500" style={{ width: `${(audits.finished / audits.total) * 100}%` }} />
          </div>
        </div>
      )}

      {/* List */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto" role="list">
        {p.loading && filtered.length === 0 ? (
          <div className="space-y-3 p-4" aria-busy>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState title={stats.total ? "No results match these filters" : "No businesses found"}>
            {stats.total ? "Try clearing a filter." : "Try a bigger radius, more categories, or another data source."}
          </EmptyState>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((vi) => {
              const b = filtered[vi.index];
              return (
                <div
                  key={b.id}
                  data-index={vi.index}
                  ref={virtualizer.measureElement}
                  className="absolute inset-x-0"
                  style={{ transform: `translateY(${vi.start}px)` }}
                  role="listitem"
                >
                  <ResultRow
                    b={b}
                    active={b.id === p.selectedId}
                    checked={selected.has(b.id)}
                    onCheck={() =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (n.has(b.id)) n.delete(b.id);
                        else n.add(b.id);
                        return n;
                      })
                    }
                    onOpen={() => p.onSelect(b)}
                    onEnrich={enrich && isEnrichable(b) && !enrichRunning ? () => enrich.start([b]) : undefined}
                    onAudit={audits && isEnrichable(b) ? () => void audits.startOne({ businessId: b.id }) : undefined}
                    auditing={Boolean(audits?.forBusiness(b.id) && ["queued", "running"].includes(audits.forBusiness(b.id)!.status))}
                    outreach={p.outreach}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </motion.section>
  );
}

function ResultRow({
  b, active, checked, onCheck, onOpen, onEnrich, onAudit, auditing,
  outreach,
}: { b: BusinessDTO; active: boolean; checked: boolean; onCheck: () => void; onOpen: () => void; onEnrich?: () => void; onAudit?: () => void; auditing?: boolean; outreach?: OutreachContext | null }) {
  const lead = outreach?.leadFor(b.id);
  const has = { phone: b.phones.length > 0, wa: Boolean(b.socials.whatsapp), email: b.emails.length > 0, web: Boolean(b.website) };
  return (
    <div
      className={cn(
        "group flex cursor-pointer gap-3 border-b border-line px-3 py-3 transition-colors hover:bg-white/[0.035]",
        active && "bg-white/[0.06] shadow-[inset_2px_0_0_var(--color-signal-bright)]",
      )}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      tabIndex={0}
      aria-label={`${b.name}, ${LEAD_META[b.leadLabel].label} lead, score ${b.leadScore}`}
    >
      <div className="flex flex-col items-center gap-2 pt-0.5">
        <input
          type="checkbox"
          checked={checked}
          onChange={onCheck}
          onClick={(e) => e.stopPropagation()}
          className="size-3.5 accent-[#00a862]"
          aria-label={`Select ${b.name}`}
        />
        <CategoryIcon categoryKey={b.categoryKey} className="size-4 text-ink-mute" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate font-medium leading-tight">{b.name}</p>
          <span className="flex shrink-0 items-center gap-1">
            {lead &&
              (lead.doNotContact ? (
                <span className="rounded-full border border-danger/35 bg-danger/10 px-2 py-0.5 text-[10px] font-semibold text-danger">Opted out</span>
              ) : (
                <StatusChip status={lead.status} />
              ))}
            {auditing ? (
              <Loader2 className="size-3.5 animate-spin text-sky" aria-label="Audit running" />
            ) : (
              b.auditGrade && <GradeBadge grade={b.auditGrade} />
            )}
            <LeadBadge label={b.leadLabel} className="px-2 text-[10px]" />
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-ink-mute">
          {b.category}
          {b.address ? ` · ${b.address}` : ""}
        </p>
        <div className="mt-2 flex items-center gap-3">
          <ScoreBar score={b.leadScore} label={b.leadLabel} />
          <span className="flex items-center gap-1.5 text-ink-mute" aria-hidden>
            <Phone className={cn("size-3.5", has.phone ? "text-ink-dim" : "opacity-25")} />
            <MessageCircle className={cn("size-3.5", has.wa ? "text-signal-bright" : "opacity-25")} />
            <Mail className={cn("size-3.5", has.email ? "text-sky" : "opacity-25")} />
            <Globe2 className={cn("size-3.5", has.web ? "text-ink-dim" : "opacity-25")} />
          </span>
          {b.rating !== null && (
            <span className="flex items-center gap-0.5 text-[11px] text-ink-dim">
              <Star className="size-3 fill-amber text-amber" aria-hidden />
              {b.rating}
            </span>
          )}
          <QuickActions business={b} onEnrich={onEnrich} onAudit={auditing ? undefined : onAudit} outreach={outreach} className="ml-auto -my-1 opacity-70 transition-opacity group-hover:opacity-100" />
        </div>
      </div>
    </div>
  );
}

function Toggle({ on, onClick, icon: Icon, label }: { on: boolean; onClick: () => void; icon: typeof Phone; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
        on ? "border-signal/50 bg-signal/15 text-signal-bright" : "border-line text-ink-dim hover:border-line-strong hover:text-ink",
      )}
    >
      <Icon className="size-3" aria-hidden /> {label}
    </button>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="flex flex-col gap-1 text-[10px] font-semibold uppercase tracking-wider text-ink-mute">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 rounded-lg border border-line bg-navy px-2 text-xs font-normal normal-case tracking-normal text-ink focus:border-signal/50 focus:outline-none"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
