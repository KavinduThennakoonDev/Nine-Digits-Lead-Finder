"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, ExternalLink, Sparkles, Star, TriangleAlert } from "lucide-react";
import { CATEGORY_TITLES, MODULE_TITLES, SCORE_CATEGORIES, type AuditDTO, type AuditModuleId, type Finding, type Severity } from "@/types/audit";
import { cn } from "@/lib/utils";
import { screenshotUrl } from "@/lib/audit/client";
import { GradeBadge, GRADE_META, ScoreMeter, scoreTone } from "./grade-badge";

const SEVERITY_META: Record<Severity, { label: string; chip: string; rank: number }> = {
  critical: { label: "Critical", chip: "border-danger/45 bg-danger/12 text-danger", rank: 0 },
  high: { label: "High", chip: "border-danger/30 bg-danger/[0.07] text-danger", rank: 1 },
  medium: { label: "Medium", chip: "border-amber/40 bg-amber/10 text-amber-bright", rank: 2 },
  low: { label: "Low", chip: "border-sky/30 bg-sky/10 text-sky", rank: 3 },
  info: { label: "Info", chip: "border-line-strong bg-white/5 text-ink-dim", rank: 4 },
};

const PROVIDER_LABEL = { gemini: "Gemini", groq: "Groq", rules: "rule-based (AI unavailable)" } as const;

type Item = { module: AuditModuleId; f: Finding };

/** The full audit for staff: grade, category scores, AI summary, issues and sections. */
export function AuditReport({ audit, actions, compact = false }: { audit: AuditDTO; actions?: React.ReactNode; compact?: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const modules = Object.values(audit.modules ?? {}).filter(Boolean);
  const items: Item[] = modules
    .flatMap((m) => m!.findings.map((f) => ({ module: m!.id, f })))
    .filter((x) => x.f.severity !== "info")
    .sort((a, b) => SEVERITY_META[a.f.severity].rank - SEVERITY_META[b.f.severity].rank);
  const shown = showAll ? items : items.slice(0, compact ? 5 : 8);
  const ai = audit.ai;
  const google = audit.modules?.googleProfile?.raw as { found?: boolean; rating?: number | null; reviewCount?: number | null; mapsUri?: string | null } | undefined;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        {audit.grade ? <GradeBadge grade={audit.grade} score={audit.scores?.overall} size="lg" /> : <div className="grid size-16 place-items-center rounded-2xl border border-line text-ink-mute">–</div>}
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-mute">
            {audit.scores?.overall != null ? (
              <>
                <span className={cn("font-display text-base font-semibold tabular-nums", audit.grade ? GRADE_META[audit.grade].text : "text-ink")}>{audit.scores.overall}</span>/100
                {audit.grade && <> · {GRADE_META[audit.grade].label}</>}
              </>
            ) : (
              "No score"
            )}
            {" · "}
            {new Date(audit.completedAt ?? audit.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          </p>
          {ai && <p className="mt-1 font-medium leading-snug text-ink">{ai.headline}</p>}
          {audit.finalUrl && (
            <a href={audit.finalUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[11px] text-signal-bright hover:underline">
              <ExternalLink className="size-3 shrink-0" aria-hidden /> {audit.finalUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </a>
          )}
        </div>
      </div>

      {actions}

      <div className={cn("grid gap-4", audit.hasScreenshots && !compact && "sm:grid-cols-[1fr_140px]")}>
        <div className="space-y-1.5">
          {SCORE_CATEGORIES.map((c) => (
            <ScoreMeter key={c} label={CATEGORY_TITLES[c]} score={audit.scores?.categories[c] ?? null} />
          ))}
        </div>
        {audit.hasScreenshots && !compact && (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated API image, not a static asset
          <img src={screenshotUrl(audit.id, "mobile")} alt="The homepage on a phone, as Google's test saw it" className="max-h-64 w-full rounded-lg border border-line object-cover object-top" loading="lazy" />
        )}
      </div>

      {google?.found && google.rating != null && (
        <p className="flex items-center gap-1.5 text-xs text-ink-dim">
          <Star className="size-3.5 fill-amber text-amber" aria-hidden /> Google: {google.rating}★ from {google.reviewCount ?? 0} reviews
          {google.mapsUri && (
            <a href={google.mapsUri} target="_blank" rel="noopener noreferrer" className="text-signal-bright hover:underline">
              open listing
            </a>
          )}
        </p>
      )}

      {audit.previous && <Comparison audit={audit} />}

      {ai && (
        <section className="rounded-xl border border-line bg-white/[0.02] p-3">
          <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-mute">
            <Sparkles className="size-3.5" aria-hidden /> Summary
            <span className="ml-auto font-normal normal-case tracking-normal">{audit.aiProvider ? PROVIDER_LABEL[audit.aiProvider] : ""}</span>
          </h4>
          <div className="mt-2 space-y-2 whitespace-pre-line text-sm leading-relaxed text-ink-dim">{ai.summary}</div>
          <ol className="mt-3 space-y-2">
            {ai.topPriorities.map((p, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-signal/15 font-display text-[11px] font-semibold text-signal-bright">{i + 1}</span>
                <span className="min-w-0">
                  <span className="font-medium text-ink">{p.title}</span>
                  <span className="block text-xs text-ink-dim">{p.why}</span>
                  <span className="block text-xs text-ink-mute">Fix: {p.fix}</span>
                </span>
              </li>
            ))}
          </ol>
          {ai.reviewInsights && (
            <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-ink-dim">
              <span className="font-semibold text-ink">Reviews: </span>
              {ai.reviewInsights}
            </p>
          )}
        </section>
      )}

      <section>
        <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-mute">
          Issues found <span className="font-normal">({items.length})</span>
        </h4>
        {items.length === 0 ? (
          <p className="text-xs text-ink-mute">No problems found in the sections that were checked.</p>
        ) : (
          <ul className="space-y-1.5">
            {shown.map(({ module, f }) => (
              <li key={`${module}:${f.id}`}>
                <details className="group rounded-lg border border-line bg-white/[0.02] open:bg-white/[0.04]">
                  <summary className="flex cursor-pointer list-none items-start gap-2 p-2.5 text-sm [&::-webkit-details-marker]:hidden">
                    <span className={cn("mt-0.5 shrink-0 rounded border px-1.5 py-px text-[10px] font-semibold", SEVERITY_META[f.severity].chip)}>{SEVERITY_META[f.severity].label}</span>
                    <span className="min-w-0 flex-1 text-ink">
                      {f.title}
                      <span className="block text-[11px] text-ink-mute">{MODULE_TITLES[module]}</span>
                    </span>
                    <ChevronDown className="mt-0.5 size-4 shrink-0 text-ink-mute transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="space-y-1.5 px-2.5 pb-2.5 text-xs leading-relaxed">
                    <p className="text-ink-dim">{f.whyItMatters}</p>
                    <p className="text-ink">
                      <span className="font-semibold">Fix: </span>
                      {f.howToFix}
                    </p>
                    {f.evidence && <pre className="whitespace-pre-wrap break-words rounded bg-black/30 p-2 font-mono text-[11px] text-ink-dim">{f.evidence}</pre>}
                    {f.affectedUrls.length > 0 && (
                      <ul className="space-y-0.5">
                        {f.affectedUrls.slice(0, 5).map((u) => (
                          <li key={u} className="truncate text-[11px] text-ink-mute">
                            {u}
                          </li>
                        ))}
                        {f.affectedUrls.length > 5 && <li className="text-[11px] text-ink-mute">+{f.affectedUrls.length - 5} more</li>}
                      </ul>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        {items.length > shown.length && (
          <button type="button" onClick={() => setShowAll(true)} className="mt-2 text-xs font-medium text-signal-bright hover:underline">
            Show all {items.length} issues
          </button>
        )}
      </section>

      <section>
        <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-mute">Sections</h4>
        <ul className="grid gap-1 text-xs sm:grid-cols-2">
          {modules.map((m) => (
            <li key={m!.id} className="flex items-center gap-2 rounded-md px-1.5 py-1" title={m!.skippedReason ?? undefined}>
              <span className={cn("w-8 text-right font-display tabular-nums", m!.score === null ? "text-ink-mute" : GRADE_META[scoreTone(m!.score)].text)}>{m!.score ?? "–"}</span>
              <span className="min-w-0 truncate text-ink-dim">{m!.title}</span>
              {m!.status === "skipped" && <span className="ml-auto shrink-0 text-[10px] text-ink-mute">not checked</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Before/after against the previous completed audit of the same business. */
function Comparison({ audit }: { audit: AuditDTO }) {
  const p = audit.previous!;
  const delta = audit.scores?.overall != null && p.overall != null ? audit.scores.overall - p.overall : null;
  const moved = SCORE_CATEGORIES.map((c) => ({ c, before: p.categories[c] ?? null, after: audit.scores?.categories[c] ?? null }))
    .filter((x) => x.before != null && x.after != null && x.before !== x.after)
    .map((x) => ({ ...x, d: x.after! - x.before! }));
  return (
    <section className="rounded-xl border border-line bg-white/[0.02] p-3 text-xs">
      <h4 className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-mute">
        Since the last audit
        {p.completedAt && <span className="font-normal normal-case tracking-normal">({new Date(p.completedAt).toLocaleDateString(undefined, { dateStyle: "medium" })})</span>}
      </h4>
      <p className="mt-2 flex items-center gap-2 text-sm">
        <span className="font-display tabular-nums text-ink-dim">
          {p.overall ?? "–"} {p.grade && `(${p.grade})`}
        </span>
        <ArrowRight className="size-3.5 text-ink-mute" aria-hidden />
        <span className="font-display font-semibold tabular-nums text-ink">
          {audit.scores?.overall ?? "–"} {audit.grade && `(${audit.grade})`}
        </span>
        {delta != null && delta !== 0 && <span className={cn("font-display font-semibold tabular-nums", delta > 0 ? "text-signal-bright" : "text-danger")}>{delta > 0 ? `+${delta}` : delta}</span>}
      </p>
      {moved.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-ink-dim">
          {moved.map((m) => (
            <span key={m.c}>
              {CATEGORY_TITLES[m.c]} <span className={cn("font-semibold tabular-nums", m.d > 0 ? "text-signal-bright" : "text-danger")}>{m.d > 0 ? `+${m.d}` : m.d}</span>
            </span>
          ))}
        </p>
      )}
      {p.fixed.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {p.fixed.map((f) => (
            <li key={f} className="flex gap-1.5 text-ink-dim">
              <CheckCircle2 className="mt-px size-3.5 shrink-0 text-signal-bright" aria-hidden /> Fixed: {f}
            </li>
          ))}
        </ul>
      )}
      {p.added.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {p.added.map((f) => (
            <li key={f} className="flex gap-1.5 text-ink-dim">
              <TriangleAlert className="mt-px size-3.5 shrink-0 text-amber-bright" aria-hidden /> New: {f}
            </li>
          ))}
        </ul>
      )}
      {p.fixed.length === 0 && p.added.length === 0 && <p className="mt-1.5 text-ink-mute">No issues fixed or added.</p>}
    </section>
  );
}
