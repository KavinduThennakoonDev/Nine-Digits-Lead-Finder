"use client";

import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { CATEGORY_TITLES, DEFAULT_SETTINGS, SCORE_CATEGORIES, type AppSettings } from "@/types/audit";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const LIMITS: Array<{ key: keyof AppSettings["audit"]; label: string; hint: string; min: number; max: number }> = [
  { key: "maxPages", label: "Pages crawled per site", hint: "1–100", min: 1, max: 100 },
  { key: "maxLinkChecks", label: "Links checked per site", hint: "0–300", min: 0, max: 300 },
  { key: "bulkLimit", label: "Businesses per bulk audit", hint: "1–20", min: 1, max: 20 },
  { key: "cacheHours", label: "Reuse a recent audit for (hours)", hint: "0 = always re-run", min: 0, max: 168 },
  { key: "dailyAuditLimit", label: "Audits per day (whole team)", hint: "1–1000", min: 1, max: 1000 },
];

const input = "h-9 w-full rounded-lg border border-line-strong bg-white/[0.03] px-2.5 text-sm tabular-nums text-ink outline-none focus-visible:border-signal focus-visible:ring-2 focus-visible:ring-signal/30";

/** Score weights, report language and audit limits (stored in the `settings` collection). */
export function AuditSettingsForm({ initial, canSave }: { initial: AppSettings; canSave: boolean }) {
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const total = SCORE_CATEGORIES.reduce((n, c) => n + (s.weights[c] ?? 0), 0);
  const dirty = JSON.stringify(s) !== JSON.stringify(saved);

  const setWeight = (c: (typeof SCORE_CATEGORIES)[number], v: string) => setS((x) => ({ ...x, weights: { ...x.weights, [c]: clamp(Number(v), 0, 100) } }));
  const setLimit = (k: keyof AppSettings["audit"], v: string, min: number, max: number) => setS((x) => ({ ...x, audit: { ...x.audit, [k]: clamp(Math.round(Number(v)), min, max) } }));

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
      const data = (await res.json().catch(() => null)) as { settings?: AppSettings; error?: string } | null;
      if (!res.ok || !data?.settings) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setS(data.settings);
      setSaved(data.settings);
      toast.success("Audit settings saved", { description: "They apply to audits started from now on." });
    } catch (err) {
      toast.error("Couldn't save the settings", { description: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-6"
    >
      <fieldset>
        <legend className="text-xs font-medium uppercase tracking-wider text-ink-mute">Score weights</legend>
        <p className="mt-1 text-xs text-ink-dim">How much each area counts towards the overall score. They&apos;re rescaled, so they don&apos;t have to add up to 100.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {SCORE_CATEGORIES.map((c) => (
            <label key={c} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-dim">{CATEGORY_TITLES[c]}</span>
              <span className="flex items-center gap-2">
                <input type="number" min={0} max={100} step={1} value={s.weights[c] ?? 0} onChange={(e) => setWeight(c, e.target.value)} className={cn(input, "w-20 text-right")} />
                <span className="w-9 text-right text-xs tabular-nums text-ink-mute">{total ? Math.round(((s.weights[c] ?? 0) / total) * 100) : 0}%</span>
              </span>
            </label>
          ))}
        </div>
        <p className={cn("mt-2 text-xs tabular-nums", total === 0 ? "text-danger" : "text-ink-mute")}>Total {total}{total === 0 && ": at least one weight must be above 0"}</p>
      </fieldset>

      <fieldset>
        <legend className="text-xs font-medium uppercase tracking-wider text-ink-mute">Report language</legend>
        <p className="mt-1 text-xs text-ink-dim">The default for the AI summary and the report the business sees. Each audit can still pick its own.</p>
        <div className="mt-3 inline-flex rounded-lg border border-line-strong p-0.5">
          {(
            [
              ["en", "English"],
              ["si", "සිංහල (Sinhala)"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={s.aiLanguage === v}
              onClick={() => setS((x) => ({ ...x, aiLanguage: v }))}
              className={cn("rounded-md px-3 py-1.5 text-sm", s.aiLanguage === v ? "bg-signal/15 font-medium text-signal-bright" : "text-ink-dim hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-xs font-medium uppercase tracking-wider text-ink-mute">Limits</legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {LIMITS.map((l) => (
            <label key={l.key} className="block text-sm">
              <span className="text-ink-dim">{l.label}</span>
              <input type="number" min={l.min} max={l.max} step={1} value={s.audit[l.key]} onChange={(e) => setLimit(l.key, e.target.value, l.min, l.max)} className={cn(input, "mt-1")} />
              <span className="mt-0.5 block text-[11px] text-ink-mute">{l.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button type="submit" size="sm" disabled={!canSave || saving || !dirty || total === 0}>
          {saving && <Loader2 className="animate-spin" aria-hidden />} Save
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setS(DEFAULT_SETTINGS)}>
          <RotateCcw aria-hidden /> Defaults
        </Button>
        <p className="text-xs text-ink-mute">{canSave ? "Changes apply to new audits only; existing reports keep their scores." : "Settings need MONGODB_URI."}</p>
      </div>
    </form>
  );
}

function clamp(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}
