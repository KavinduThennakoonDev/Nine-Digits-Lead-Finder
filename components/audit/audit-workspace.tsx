"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Globe2, Loader2, MapPin, RefreshCw, ScanSearch, Search, Star, X } from "lucide-react";
import { toast } from "sonner";
import { useSearchParams } from "next/navigation";
import type { BusinessDTO } from "@/types/business";
import { AUDIT_STATUSES, GRADES, type AuditDTO, type AuditLanguage, type AuditStatus, type Grade } from "@/types/audit";
import { CATEGORIES } from "@/lib/categories";
import { auditApi } from "@/lib/audit/client";
import { useAuditRunner } from "@/hooks/use-audit-runner";
import { EmptyState, Panel } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { GradeBadge } from "./grade-badge";
import { AuditProgressView } from "./audit-progress";
import { AuditReport } from "./audit-report";
import { AuditActions } from "./audit-tab";

const STATUS_LABEL: Record<AuditStatus, string> = { queued: "Queued", running: "Running", done: "Done", failed: "Failed" };
const inputCls = "h-9 w-full rounded-lg border border-line bg-navy/60 px-3 text-sm text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none";

export function AuditWorkspace({ initial, canLookup }: { initial: AuditDTO[]; canLookup: boolean }) {
  const [audits, setAudits] = useState(initial);
  const [current, setCurrent] = useState<AuditDTO | null>(null);
  const runner = useAuditRunner();
  const live = current ? runner.progress[current.id] : undefined;

  // Filters for the list
  const [grades, setGrades] = useState<Grade[]>([]);
  const [status, setStatus] = useState<AuditStatus | "">("");
  const [category, setCategory] = useState("");
  const [days, setDays] = useState("");
  const [q, setQ] = useState("");
  const [listLoading, setListLoading] = useState(false);
  const params = useMemo(() => {
    const p: Record<string, string> = { limit: "100" };
    if (grades.length) p.grade = grades.join(",");
    if (status) p.status = status;
    if (category) p.category = category;
    if (days) p.days = days;
    if (q.trim()) p.q = q.trim();
    return p;
  }, [grades, status, category, days, q]);

  const reload = useCallback(async () => {
    setListLoading(true);
    try {
      setAudits((await auditApi.list(params)).audits);
    } catch (err) {
      toast.error("Couldn't load audits", { description: (err as Error).message });
    } finally {
      setListLoading(false);
    }
  }, [params]);

  const filtersKey = JSON.stringify(params);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false; // the server already rendered the unfiltered list
      return;
    }
    const t = setTimeout(reload, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the filters change
  }, [filtersKey]);

  // When the open audit finishes, load the full result and refresh the list.
  const liveStatus = live?.status;
  useEffect(() => {
    if (!current || (liveStatus !== "done" && liveStatus !== "failed")) return;
    let cancelled = false;
    auditApi
      .get(current.id)
      .then(({ audit }) => {
        if (cancelled) return;
        setCurrent(audit);
        void reload();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the live status changes
  }, [liveStatus]);

  // /audit?open=<id> (from a "report opened" notification)
  const openParam = useSearchParams().get("open");
  useEffect(() => {
    if (openParam && /^[a-f0-9]{24}$/.test(openParam)) void open(openParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the link changes
  }, [openParam]);

  async function open(id: string) {
    try {
      const { audit } = await auditApi.get(id);
      setCurrent(audit);
      if (audit.status === "queued" || audit.status === "running") runner.track(audit);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.error("Couldn't open the audit", { description: (err as Error).message });
    }
  }

  async function started(a: AuditDTO | null) {
    if (!a) return;
    if (a.status === "done") await open(a.id);
    else setCurrent(a);
    void reload();
  }

  async function rerun(a: AuditDTO) {
    await started(
      await runner.startOne(a.businessId ? { businessId: a.businessId } : { url: a.input.url ?? undefined, name: a.input.name ?? undefined, city: a.input.city ?? undefined }, {
        competitors: a.options.competitors,
        language: a.options.language,
        force: true,
      }),
    );
  }

  const running = live && (live.status === "queued" || live.status === "running") ? live : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
        <NewAudit canLookup={canLookup} onStart={(target, opts) => runner.startOne(target, opts).then(started)} />
        <Panel className="min-h-[320px] p-5">
          {current ? (
            <div>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold">{current.subject.name}</h2>
                  <p className="text-xs text-ink-mute">{[current.subject.category, current.subject.city, current.domain].filter(Boolean).join(" · ")}</p>
                </div>
                <button type="button" onClick={() => setCurrent(null)} className="grid size-8 place-items-center rounded-lg text-ink-mute hover:bg-white/5 hover:text-ink" aria-label="Close audit">
                  <X className="size-4" />
                </button>
              </div>
              {running ? (
                <AuditProgressView progress={running} />
              ) : current.status === "done" ? (
                <AuditReport
                  audit={current}
                  actions={
                    <div className="flex flex-wrap gap-2">
                      <AuditActions audit={current} />
                      <RerunButton onClick={() => rerun(current)} />
                    </div>
                  }
                />
              ) : current.status === "failed" ? (
                <div className="space-y-3">
                  <p className="rounded-xl border border-danger/35 bg-danger/10 p-3 text-sm text-danger">This audit failed: {current.error ?? "unknown error"}</p>
                  <RerunButton onClick={() => rerun(current)} />
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-ink-mute">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> Starting…
                </p>
              )}
            </div>
          ) : (
            <EmptyState icon={<ScanSearch className="size-5" />} title="No audit open">
              Start a new audit, or open one from the list below.
            </EmptyState>
          )}
        </Panel>
      </div>

      <Panel className="p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <h2 className="mr-auto text-base font-semibold">Past audits</h2>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or domain" aria-label="Search audits" className="h-8 w-44 rounded-lg border border-line bg-navy/60 pl-8 pr-2 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none" />
          </div>
          <div className="flex gap-1" role="group" aria-label="Filter by grade">
            {GRADES.map((g) => {
              const on = grades.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setGrades(on ? grades.filter((x) => x !== g) : [...grades, g])}
                  className={cn("size-8 rounded-lg border font-display text-xs font-bold", on ? "border-signal/50 bg-signal/15 text-ink" : "border-line text-ink-mute hover:text-ink")}
                >
                  {g}
                </button>
              );
            })}
          </div>
          <SmallSelect label="Status" value={status} onChange={(v) => setStatus(v as AuditStatus | "")} options={[["", "Any status"], ...AUDIT_STATUSES.map((s) => [s, STATUS_LABEL[s]] as [string, string])]} />
          <SmallSelect label="Category" value={category} onChange={setCategory} options={[["", "All categories"], ...CATEGORIES.map((c) => [c.key, c.label] as [string, string]), ["other", "Other"]]} />
          <SmallSelect label="Date" value={days} onChange={setDays} options={[["", "Any time"], ["1", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]]} />
          {listLoading && <Loader2 className="size-4 animate-spin text-ink-mute" aria-label="Loading" />}
        </div>
        {audits.length === 0 ? (
          <EmptyState title="No audits yet">{grades.length || status || category || days || q ? "No audits match these filters." : "Audits you run appear here."}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-ink-mute">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 font-semibold">Grade</th>
                  <th className="px-2 py-2 font-semibold">Business</th>
                  <th className="hidden px-2 py-2 font-semibold md:table-cell">Category</th>
                  <th className="hidden px-2 py-2 font-semibold sm:table-cell">Date</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {audits.map((a) => {
                  const p = runner.progress[a.id];
                  const st = p?.status ?? a.status;
                  return (
                    <tr key={a.id} className={cn("border-b border-line last:border-0 hover:bg-white/[0.03]", current?.id === a.id && "bg-white/[0.05]")}>
                      <td className="px-4 py-2.5">{(p?.grade ?? a.grade) ? <GradeBadge grade={(p?.grade ?? a.grade)!} score={p?.overall ?? a.scores?.overall} /> : <span className="text-ink-mute">–</span>}</td>
                      <td className="max-w-[260px] px-2 py-2.5">
                        <button type="button" onClick={() => open(a.id)} className="block max-w-full truncate text-left font-medium text-ink hover:text-signal-bright">
                          {a.subject.name}
                        </button>
                        <span className="block truncate text-xs text-ink-mute">{a.domain ?? "no website"}</span>
                      </td>
                      <td className="hidden px-2 py-2.5 text-xs text-ink-dim md:table-cell">{a.subject.category}</td>
                      <td className="hidden whitespace-nowrap px-2 py-2.5 text-xs text-ink-dim sm:table-cell">{new Date(a.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td className="px-2 py-2.5 text-xs">
                        <span className={cn("inline-flex items-center gap-1", st === "failed" ? "text-danger" : st === "done" ? "text-ink-dim" : "text-sky")}>
                          {(st === "running" || st === "queued") && <Loader2 className="size-3 animate-spin" aria-hidden />}
                          {STATUS_LABEL[st]}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <button type="button" onClick={() => open(a.id)} className="rounded-md px-2 py-1 text-xs text-ink-dim hover:bg-white/5 hover:text-ink">
                          View
                        </button>
                        <button type="button" onClick={() => rerun(a)} disabled={st === "queued" || st === "running"} className="rounded-md px-2 py-1 text-xs text-signal-bright hover:bg-white/5 disabled:opacity-40">
                          Re-run
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function RerunButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-3 py-1.5 text-xs font-medium text-ink-dim hover:bg-white/5 hover:text-ink">
      <RefreshCw className="size-3.5" aria-hidden /> Re-run
    </button>
  );
}

function SmallSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="h-8 rounded-lg border border-line bg-navy px-2 text-xs text-ink focus:border-signal/50 focus:outline-none">
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

type Target = { businessId?: string; url?: string; name?: string; city?: string };
type Opts = { competitors: boolean; language?: AuditLanguage };

/** Enter a URL and/or name + city. With a name, Google finds the listing to confirm (and saves it like a search result). */
function NewAudit({ canLookup, onStart }: { canLookup: boolean; onStart: (t: Target, o: Opts) => Promise<void> }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [competitors, setCompetitors] = useState(false);
  const [language, setLanguage] = useState<AuditLanguage | "">("");
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<BusinessDTO[] | null>(null);
  const opts = (): Opts => ({ competitors, language: language || undefined });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!url.trim() && !name.trim()) {
      toast.error("Enter a website address or a business name");
      return;
    }
    setBusy(true);
    try {
      if (name.trim() && canLookup) {
        const { businesses } = await auditApi.lookup({ name: name.trim(), city: city.trim(), category: category || null });
        setCandidates(businesses);
        if (!businesses.length && !url.trim()) toast.message("No Google listing found", { description: "Add the website address to audit it anyway." });
      } else {
        await onStart({ url: url.trim(), name: name.trim() || undefined, city: city.trim() || undefined }, opts());
      }
    } catch (err) {
      toast.error("Lookup failed", { description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function pick(b: BusinessDTO) {
    setBusy(true);
    try {
      // A website typed in wins over the one on the listing.
      await onStart({ businessId: b.id, url: url.trim() || undefined }, opts());
      setCandidates(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="space-y-4 p-5">
      <h2 className="text-base font-semibold">New audit</h2>
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1 text-xs font-medium text-ink-dim">
          Website
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="business.lk" className={inputCls} inputMode="url" autoComplete="off" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1 text-xs font-medium text-ink-dim">
            Business name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Lotus Bakehouse" className={inputCls} autoComplete="off" />
          </label>
          <label className="block space-y-1 text-xs font-medium text-ink-dim">
            City
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Kandy" className={inputCls} autoComplete="off" />
          </label>
        </div>
        <label className="block space-y-1 text-xs font-medium text-ink-dim">
          Category <span className="font-normal text-ink-mute">(for competitors)</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={cn(inputCls, "bg-navy")}>
            <option value="">Not sure</option>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-dim">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={competitors} onChange={(e) => setCompetitors(e.target.checked)} className="size-3.5 accent-[#00a862]" />
            Compare with competitors
          </label>
          <label className="flex items-center gap-1.5">
            Language
            <select value={language} onChange={(e) => setLanguage(e.target.value as AuditLanguage | "")} className="h-7 rounded-md border border-line bg-navy px-1.5 text-xs text-ink">
              <option value="">Default</option>
              <option value="en">English</option>
              <option value="si">සිංහල</option>
            </select>
          </label>
        </div>
        <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-signal px-3 py-2 text-sm font-semibold text-space hover:bg-signal-bright disabled:opacity-50">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : name.trim() && canLookup ? <Search className="size-4" aria-hidden /> : <ScanSearch className="size-4" aria-hidden />}
          {name.trim() && canLookup ? "Find on Google" : "Run audit"}
        </button>
        <p className="text-[11px] leading-snug text-ink-mute">
          {canLookup ? "With a name, we find the Google listing for you to confirm (1 Google request) and save it like a search result." : "Google Places isn't configured: audits use the website only."}
        </p>
      </form>

      {candidates && (
        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-xs font-semibold text-ink-dim">{candidates.length ? "Which one is it?" : "No matching Google listing."}</p>
          <ul className="space-y-2">
            {candidates.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => pick(b)} disabled={busy} className="w-full rounded-lg border border-line p-2.5 text-left hover:border-signal/40 hover:bg-white/[0.03] disabled:opacity-50">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-ink">{b.name}</span>
                    {b.rating !== null && (
                      <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-ink-dim">
                        <Star className="size-3 fill-amber text-amber" aria-hidden /> {b.rating} ({b.reviewCount ?? 0})
                      </span>
                    )}
                  </span>
                  {b.address && (
                    <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-mute">
                      <MapPin className="size-3 shrink-0" aria-hidden /> {b.address}
                    </span>
                  )}
                  <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-mute">
                    <Globe2 className="size-3 shrink-0" aria-hidden /> {b.website?.replace(/^https?:\/\//, "") ?? "no website on the listing"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {url.trim() && (
            <button type="button" onClick={() => onStart({ url: url.trim(), name: name.trim(), city: city.trim() || undefined }, opts()).then(() => setCandidates(null))} className="text-xs font-medium text-signal-bright hover:underline">
              None of these: audit {url.trim()} only
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}
