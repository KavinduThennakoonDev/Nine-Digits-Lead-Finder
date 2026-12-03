import Image from "next/image";
import { ArrowRight, CheckCircle2, ChevronDown, Download, ExternalLink, Sparkles, Star, TriangleAlert } from "lucide-react";
import type { PublicReport } from "@/lib/audit/public";
import { reportText } from "@/lib/audit/report-text";
import type { Severity } from "@/types/audit";
import { cn } from "@/lib/utils";
import { GRADE_META, scoreTone } from "@/components/audit/grade-badge";
import wordmark from "@/public/brand/wordmark-reversed.png";

const SEVERITY_CHIP: Record<Severity, string> = {
  critical: "border-danger/45 bg-danger/12 text-danger",
  high: "border-danger/30 bg-danger/[0.07] text-danger",
  medium: "border-amber/40 bg-amber/10 text-amber-bright",
  low: "border-sky/30 bg-sky/10 text-sky",
  info: "border-line-strong bg-white/5 text-ink-dim",
};

function Meter({ label, score, notChecked }: { label: string; score: number | null; notChecked: string }) {
  const tone = score === null ? null : GRADE_META[scoreTone(score)];
  return (
    <div className="grid grid-cols-[minmax(0,11rem)_1fr_5rem] items-center gap-3 text-sm">
      <span className="truncate text-ink-dim" title={label}>
        {label}
      </span>
      <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]" role="meter" aria-valuenow={score ?? undefined} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        {score !== null && <div className={cn("h-full rounded-full", tone!.bar)} style={{ width: `${Math.max(2, score)}%` }} />}
      </div>
      <span className="text-right font-display tabular-nums text-ink">{score === null ? <span className="text-xs text-ink-mute">{notChecked}</span> : score}</span>
    </div>
  );
}

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-panel border border-line bg-white/[0.02] p-5 sm:p-6", className)}>
      <h2 className="mb-4 font-display text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const fmtDate = (iso: string, lang: string) => new Date(iso).toLocaleDateString(lang === "si" ? "si-LK" : "en-GB", { day: "numeric", month: "long", year: "numeric" });

/** The prospect-facing audit report (/r/[slug]). Same content as the PDF. */
export function PublicReportView({ r }: { r: PublicReport }) {
  const t = reportText(r.language);
  const grade = r.grade ? GRADE_META[r.grade] : null;
  const host = r.website?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? null;
  const sections = r.sections.filter((s) => s.checked || s.findings.length > 0);
  const issueCount = sections.reduce((n, s) => n + s.findings.filter((f) => f.severity !== "info").length, 0);

  return (
    <main lang={r.language} className="mx-auto w-full max-w-3xl flex-1 px-4 pb-16 pt-6 sm:px-6" style={r.language === "si" ? { fontFamily: "var(--font-inter), var(--font-sinhala), ui-sans-serif, sans-serif" } : undefined}>
      <header className="flex items-center justify-between gap-4 border-b-2 border-brand/80 pb-4">
        <Image src={wordmark} alt="Nine Digits" priority className="h-8 w-auto" sizes="180px" />
        <a
          href={`/api/r/${r.slug}/pdf`}
          className="inline-flex items-center gap-2 rounded-xl border border-line-strong bg-white/5 px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
        >
          <Download className="size-4" aria-hidden /> {t.downloadPdf}
        </a>
      </header>

      <div className="mt-8 flex items-start gap-5">
        <div className={cn("grid size-20 shrink-0 place-items-center rounded-2xl border-2", grade?.badge ?? "border-line text-ink-mute")} aria-label={r.grade ? `Grade ${r.grade}` : undefined}>
          <span className="font-display text-4xl font-bold leading-none">{r.grade ?? "–"}</span>
        </div>
        <div className="min-w-0">
          <p className={cn("text-xs font-semibold text-ink-mute", r.language === "en" && "uppercase tracking-[0.18em]")}>{t.title}</p>
          <h1 className="mt-1 font-display text-3xl font-semibold leading-tight">{r.name}</h1>
          <p className="mt-1 text-sm text-ink-dim">
            {[r.category, r.city].filter(Boolean).join(" · ")}
            {host && (
              <>
                {" · "}
                <a href={r.website!} target="_blank" rel="noopener noreferrer nofollow" className="text-signal-bright hover:underline">
                  {host}
                </a>
              </>
            )}
          </p>
          <p className="mt-2 text-sm text-ink-dim">
            {t.overall}:{" "}
            <span className={cn("font-display text-lg font-semibold tabular-nums", grade?.text ?? "text-ink")}>{r.overall ?? "–"}</span>/100
            {r.grade && <> · {t.grade[r.grade]}</>} · {fmtDate(r.completedAt, r.language)}
          </p>
        </div>
      </div>

      <div className="mt-8 space-y-5">
        {r.ai && (
          <Section title={t.summary}>
            <p className="flex gap-2 font-medium leading-snug text-ink">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-signal-bright" aria-hidden />
              {r.ai.headline}
            </p>
            <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-dim">{r.ai.summary}</div>
          </Section>
        )}

        <Section title={t.scores}>
          <div className={cn("grid gap-6", r.screenshots.mobile && "sm:grid-cols-[1fr_150px]")}>
            <div className="space-y-2.5">
              {r.categories.map((c) => (
                <Meter key={c.key} label={t.category[c.key]} score={c.score} notChecked={t.notChecked} />
              ))}
              {r.google && (
                <p className="flex items-center gap-1.5 pt-2 text-sm text-ink-dim">
                  <Star className="size-4 fill-amber text-amber" aria-hidden />
                  {r.google.found && r.google.rating != null ? (
                    <>
                      {t.google}: <span className="font-semibold text-ink">{r.google.rating}</span> ({r.google.reviewCount ?? 0})
                      {r.google.mapsUri && (
                        <a href={r.google.mapsUri} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 text-signal-bright hover:underline">
                          <ExternalLink className="size-3" aria-hidden /> Google Maps
                        </a>
                      )}
                    </>
                  ) : (
                    t.googleMissing
                  )}
                </p>
              )}
            </div>
            {r.screenshots.mobile && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element -- stored report image served by the API */}
                <img src={`/api/r/${r.slug}/assets/mobile`} alt={t.screenshot} className="max-h-80 w-full rounded-xl border border-line object-cover object-top" loading="lazy" />
                <figcaption className="mt-1.5 text-center text-[11px] text-ink-mute">{t.screenshot}</figcaption>
              </figure>
            )}
          </div>
        </Section>

        {r.previous && (
          <Section title={t.progress}>
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-dim">
              {t.previously}:
              <span className="font-display font-semibold tabular-nums text-ink">
                {r.previous.overall ?? "–"}/100 {r.previous.grade && `(${r.previous.grade})`}
              </span>
              <ArrowRight className="size-4 text-ink-mute" aria-hidden />
              <span className={cn("font-display font-semibold tabular-nums", grade?.text ?? "text-ink")}>
                {r.overall ?? "–"}/100 {r.grade && `(${r.grade})`}
              </span>
            </p>
            {r.previous.fixed.length > 0 && (
              <div className="mt-3">
                <h3 className="text-sm font-semibold text-signal-bright">{t.fixedSince}</h3>
                <ul className="mt-1 space-y-1 text-sm text-ink-dim">
                  {r.previous.fixed.map((f) => (
                    <li key={f} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-signal-bright" aria-hidden /> {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {r.previous.added.length > 0 && (
              <div className="mt-3">
                <h3 className="text-sm font-semibold text-amber-bright">{t.newSince}</h3>
                <ul className="mt-1 space-y-1 text-sm text-ink-dim">
                  {r.previous.added.map((f) => (
                    <li key={f} className="flex gap-2">
                      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-bright" aria-hidden /> {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>
        )}

        {r.ai && r.ai.topPriorities.length > 0 && (
          <Section title={t.priorities}>
            <ol className="space-y-4">
              {r.ai.topPriorities.map((p, i) => (
                <li key={i} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-signal/15 font-display text-sm font-semibold text-signal-bright">{i + 1}</span>
                  <div className="min-w-0 text-sm leading-relaxed">
                    <p className="font-semibold text-ink">{p.title}</p>
                    <p className="text-ink-dim">{p.why}</p>
                    <p className="mt-1 text-ink">
                      <span className="font-semibold">{t.fix}: </span>
                      {p.fix}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {r.ai?.reviewInsights && (
          <Section title={t.reviews}>
            <p className="text-sm leading-relaxed text-ink-dim">{r.ai.reviewInsights}</p>
          </Section>
        )}

        <Section title={`${t.found}${issueCount ? ` (${issueCount})` : ""}`}>
          <div className="space-y-5">
            {sections.map((s) => (
              <div key={s.id}>
                <h3 className="flex items-baseline gap-2 text-sm font-semibold text-ink">
                  {s.title}
                  <span className={cn("font-display tabular-nums", s.score === null ? "text-ink-mute" : GRADE_META[scoreTone(s.score)].text)}>{s.score ?? "–"}/100</span>
                  {!s.checked && <span className="text-xs font-normal text-ink-mute">· {t.notChecked}</span>}
                </h3>
                {s.findings.length === 0 ? (
                  <p className="mt-1 text-sm text-ink-mute">{s.checked ? t.noProblems : s.note}</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {s.findings.map((f, i) => (
                      <li key={i}>
                        <details className="group rounded-xl border border-line bg-white/[0.02] open:bg-white/[0.04]">
                          <summary className="flex cursor-pointer list-none items-start gap-2 p-3 text-sm [&::-webkit-details-marker]:hidden">
                            <span className={cn("mt-0.5 shrink-0 rounded border px-1.5 py-px text-[10px] font-semibold", SEVERITY_CHIP[f.severity])}>{t.severity[f.severity]}</span>
                            <span className="min-w-0 flex-1 text-ink">{f.title}</span>
                            <ChevronDown className="mt-0.5 size-4 shrink-0 text-ink-mute transition-transform group-open:rotate-180" aria-hidden />
                          </summary>
                          <div className="space-y-2 px-3 pb-3 text-sm leading-relaxed">
                            <p className="text-ink-dim">
                              <span className="font-semibold text-ink">{t.why}: </span>
                              {f.why}
                            </p>
                            <p className="text-ink-dim">
                              <span className="font-semibold text-ink">{t.fix}: </span>
                              {f.fix}
                            </p>
                            {f.evidence && <pre className="whitespace-pre-wrap break-words rounded-lg bg-black/30 p-2 font-mono text-xs text-ink-dim">{f.evidence}</pre>}
                            {f.pages.length > 0 && (
                              <div className="text-xs text-ink-mute">
                                {t.pages}:
                                <ul className="mt-0.5 space-y-0.5">
                                  {f.pages.map((u) => (
                                    <li key={u} className="truncate">
                                      {u}
                                    </li>
                                  ))}
                                  {f.morePages > 0 && <li>+{f.morePages}</li>}
                                </ul>
                              </div>
                            )}
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>

        {r.competitors.length > 0 && (
          <Section title={t.competitors}>
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="text-xs text-ink-mute">
                  <tr>
                    {t.competitorCols.map((c, i) => (
                      <th key={c} scope="col" className={cn("px-2 py-2 font-medium", i > 0 && "text-right")}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  <tr className="bg-brand/[0.06]">
                    <th scope="row" className="px-2 py-2 font-semibold text-ink">
                      {r.name}
                    </th>
                    <td className="px-2 py-2 text-right tabular-nums">{r.google?.rating ?? "–"}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.google?.reviewCount ?? "–"}</td>
                    <td className="px-2 py-2 text-right">{r.website ? "✓" : "–"}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.categories.find((c) => c.key === "performance")?.score ?? "–"}</td>
                  </tr>
                  {r.competitors.map((c) => (
                    <tr key={c.name}>
                      <th scope="row" className="px-2 py-2 font-normal text-ink-dim">
                        {c.name} <span className="text-xs text-ink-mute">· {c.distanceKm.toFixed(1)} km</span>
                      </th>
                      <td className="px-2 py-2 text-right tabular-nums text-ink-dim">{c.rating ?? "–"}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-ink-dim">{c.reviewCount ?? "–"}</td>
                      <td className="px-2 py-2 text-right text-ink-dim">{c.hasWebsite ? "✓" : "–"}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-ink-dim">{c.mobileSpeed ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        )}
      </div>

      <footer className="mt-10 border-t border-line pt-5 text-xs leading-relaxed text-ink-mute">
        <p className="font-medium text-ink-dim">{t.preparedBy}</p>
        <p className="mt-1">{t.footer}</p>
      </footer>
    </main>
  );
}
