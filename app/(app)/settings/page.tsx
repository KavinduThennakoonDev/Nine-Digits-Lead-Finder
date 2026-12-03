import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, CircleDashed, Database, Globe2, ScanSearch, Sparkles, Users } from "lucide-react";
import { requireUser } from "@/lib/auth-guard";
import { env, providerAvailability } from "@/lib/env";
import { isDbConfigured } from "@/lib/mongodb";
import { getQuotas, type Quota } from "@/lib/quotas";
import { usageHistory, usageToday } from "@/lib/usage";
import { PROVIDER_LABELS, SEARCH_PROVIDERS, type SearchProvider } from "@/lib/search/types";
import { Panel, Skeleton } from "@/components/ui/primitives";
import { getSettings } from "@/lib/audit/settings";
import { AuditSettingsForm } from "@/components/settings/audit-settings-form";
import { cn } from "@/lib/utils";
import { DEFAULT_SETTINGS } from "@/types/audit";

export const metadata: Metadata = { title: "Settings" };

const KEY_NAMES: Record<SearchProvider, string | null> = {
  osm: null,
  geoapify: "GEOAPIFY_API_KEY",
  foursquare: "FOURSQUARE_API_KEY",
  google: "GOOGLE_PLACES_API_KEY",
};

function UsageBar({ q }: { q: Quota }) {
  const pct = q.limit ? Math.min(100, (q.used / q.limit) * 100) : 0;
  const tone = pct >= 90 ? "bg-danger" : pct >= 70 ? "bg-amber" : "bg-signal";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-ink-dim">
          {q.used.toLocaleString()} {q.unit}
          {q.limit !== null && <span className="text-ink-mute"> / {q.limit.toLocaleString()}</span>} this {q.period}
        </span>
        {q.remaining !== null && <span className="tabular-nums text-ink-mute">{q.remaining.toLocaleString()} left</span>}
      </div>
      {q.limit !== null && (
        <div
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={q.limit}
          aria-valuenow={q.used}
          aria-label={`${PROVIDER_LABELS[q.provider]} usage`}
        >
          <div className={cn("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="mt-1.5 text-[11px] leading-snug text-ink-mute">{q.note}</p>
    </div>
  );
}

async function SettingsContent() {
  await requireUser();
  const e = env();
  const available = providerAvailability();
  const db = isDbConfigured();
  const [quotas, history, nominatim, photon, settings] = await Promise.all([
    getQuotas(),
    usageHistory(14).catch(() => []),
    usageToday("nominatim").catch(() => 0),
    usageToday("photon").catch(() => 0),
    getSettings().catch(() => DEFAULT_SETTINGS),
  ]);

  // 14-day table: date → provider → count
  const dates = [...new Set(history.map((h) => h.date))].sort().reverse();
  const cell = (date: string, p: string) => history.find((h) => h.date === date && h.provider === p)?.count ?? 0;
  const historyCols = ["osm", "geoapify", "foursquare", "google", "nominatim", "photon"] as const;

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel className="p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            <Globe2 className="size-4 text-signal-bright" aria-hidden /> Data providers
          </h2>
          <p className="mt-1 text-sm text-ink-dim">
            Keys stay on the server and are never shown. A provider stops being called when its cap is reached.
          </p>
          <ul className="mt-5 divide-y divide-line">
            {SEARCH_PROVIDERS.map((p) => (
              <li key={p} className="grid gap-3 py-4 sm:grid-cols-[180px_1fr]">
                <div>
                  <p className="font-medium">{PROVIDER_LABELS[p]}</p>
                  <p className={cn("mt-1 flex items-center gap-1.5 text-xs", available[p] ? "text-signal-bright" : "text-ink-mute")}>
                    {available[p] ? <CheckCircle2 className="size-3.5" aria-hidden /> : <CircleDashed className="size-3.5" aria-hidden />}
                    {KEY_NAMES[p] === null ? "No key needed" : available[p] ? "Key set" : "Key missing"}
                  </p>
                  {KEY_NAMES[p] && !available[p] && <code className="mt-1 block text-[10px] text-ink-mute">{KEY_NAMES[p]}</code>}
                </div>
                {db ? <UsageBar q={quotas[p]} /> : <p className="text-xs text-ink-mute">Usage tracking needs MONGODB_URI.</p>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-mute">
            Geocoding today: Nominatim {nominatim.toLocaleString()} · Photon {photon.toLocaleString()} requests. Caps are set with{" "}
            <code>GEOAPIFY_DAILY_CREDITS</code>, <code>GOOGLE_MONTHLY_REQUESTS</code> and <code>FOURSQUARE_MONTHLY_REQUESTS</code>.
          </p>

          {db && (
            <div className="mt-6">
              <h3 className="text-xs font-medium uppercase tracking-wider text-ink-mute">Last 14 days</h3>
              {dates.length ? (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[480px] text-xs">
                    <thead>
                      <tr className="text-left text-ink-mute">
                        <th className="py-1.5 pr-3 font-medium">Date (UTC)</th>
                        {historyCols.map((p) => (
                          <th key={p} className="py-1.5 pr-3 text-right font-medium">
                            {p in PROVIDER_LABELS ? PROVIDER_LABELS[p as SearchProvider] : p.charAt(0).toUpperCase() + p.slice(1)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {dates.map((d) => (
                        <tr key={d} className="border-t border-line">
                          <td className="py-1.5 pr-3 text-ink-dim">{d}</td>
                          {historyCols.map((p) => {
                            const n = cell(d, p);
                            return (
                              <td key={p} className={cn("py-1.5 pr-3 text-right", n ? "text-ink" : "text-ink-mute")}>
                                {n ? n.toLocaleString() : "·"}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-[11px] text-ink-mute">Geoapify is counted in credits, the rest in requests.</p>
                </div>
              ) : (
                <p className="mt-2 text-sm text-ink-dim">No API calls recorded yet.</p>
              )}
            </div>
          )}
        </Panel>

        <div className="grid content-start gap-5">
          <Panel className="p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <Users className="size-4 text-signal-bright" aria-hidden /> Team members
            </h2>
            <p className="mt-1 text-sm text-ink-dim">
              People who can sign in. Edit <code>ALLOWED_EMAILS</code> to add or remove someone.
            </p>
            {e.ALLOWED_EMAILS.length ? (
              <ul className="mt-4 space-y-2">
                {e.ALLOWED_EMAILS.map((m) => (
                  <li key={m} className="flex items-center gap-3 text-sm">
                    <span className="grid size-7 place-items-center rounded-full bg-signal/15 text-xs font-semibold uppercase text-signal-bright">
                      {m[0]}
                    </span>
                    <span className="truncate">{m}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-amber-bright">The allowlist is empty, so nobody can sign in.</p>
            )}
          </Panel>

          <Panel className="p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <Database className="size-4 text-signal-bright" aria-hidden /> Defaults
            </h2>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-mute">Default country</dt>
              <dd>
                {e.DEFAULT_COUNTRY_CODE} <span className="text-xs text-ink-mute">(phone numbers without a country; <code>DEFAULT_COUNTRY_CODE</code>)</span>
              </dd>
              <dt className="text-ink-mute">Database</dt>
              <dd>{db ? `Connected (${e.MONGODB_DB})` : "Not configured: results aren't saved"}</dd>
              <dt className="text-ink-mute">OSM contact</dt>
              <dd>{e.CONTACT_EMAIL ? "Set" : <span className="text-amber-bright">Missing CONTACT_EMAIL</span>}</dd>
            </dl>
          </Panel>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel className="p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            <ScanSearch className="size-4 text-signal-bright" aria-hidden /> Website audits
          </h2>
          <p className="mt-1 text-sm text-ink-dim">Shared by the whole team.</p>
          <div className="mt-5">
            <AuditSettingsForm initial={settings} canSave={db} />
          </div>
        </Panel>
        <AuditUsage history={history} db={db} />
      </div>
    </div>
  );
}

const AUDIT_USAGE: Array<{ key: "audit" | "audit_crawl" | "pagespeed" | "places_details" | "gemini" | "groq"; label: string; unit: string; tokens?: boolean }> = [
  { key: "audit", label: "Audits", unit: "audits" },
  { key: "audit_crawl", label: "Pages crawled", unit: "pages" },
  { key: "pagespeed", label: "PageSpeed", unit: "tests" },
  { key: "places_details", label: "Google Place Details", unit: "requests" },
  { key: "gemini", label: "Gemini", unit: "calls", tokens: true },
  { key: "groq", label: "Groq", unit: "calls", tokens: true },
];

function compact(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString();
}

function AuditUsage({ history, db }: { history: Array<{ provider: string; date: string; count: number; tokens: number }>; db: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const row = (date: string, p: string) => history.find((h) => h.date === date && h.provider === p);
  const dates = [...new Set(history.filter((h) => AUDIT_USAGE.some((u) => u.key === h.provider)).map((h) => h.date))].sort().reverse();
  return (
    <Panel className="p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
        <Sparkles className="size-4 text-signal-bright" aria-hidden /> Audit &amp; AI usage
      </h2>
      {!db ? (
        <p className="mt-2 text-sm text-ink-dim">Usage tracking needs MONGODB_URI.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-ink-dim">Today (UTC). PageSpeed allows 25,000 tests a day; Gemini and Groq free tiers have daily limits too.</p>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            {AUDIT_USAGE.map((u) => {
              const r = row(today, u.key);
              return (
                <div key={u.key} className="rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                  <dt className="text-[11px] text-ink-mute">{u.label}</dt>
                  <dd className="font-display text-lg font-semibold tabular-nums">
                    {(r?.count ?? 0).toLocaleString()} <span className="text-xs font-normal text-ink-mute">{u.unit}</span>
                    {u.tokens && <span className="block text-[11px] font-normal text-ink-mute">{compact(r?.tokens ?? 0)} tokens</span>}
                  </dd>
                </div>
              );
            })}
          </dl>
          <h3 className="mt-6 text-xs font-medium uppercase tracking-wider text-ink-mute">Last 14 days</h3>
          {dates.length ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs">
                <thead>
                  <tr className="text-left text-ink-mute">
                    <th className="py-1.5 pr-2 font-medium">Date</th>
                    {AUDIT_USAGE.map((u) => (
                      <th key={u.key} className="py-1.5 pr-2 text-right font-medium">
                        {u.label.replace("Google Place Details", "Details").replace("Pages crawled", "Pages")}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {dates.map((d) => (
                    <tr key={d} className="border-t border-line">
                      <td className="py-1.5 pr-2 text-ink-dim">{d.slice(5)}</td>
                      {AUDIT_USAGE.map((u) => {
                        const r = row(d, u.key);
                        return (
                          <td key={u.key} className={cn("py-1.5 pr-2 text-right", r?.count ? "text-ink" : "text-ink-mute")} title={u.tokens && r ? `${r.tokens.toLocaleString()} tokens` : undefined}>
                            {r?.count ? r.count.toLocaleString() : "·"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink-dim">No audits run yet.</p>
          )}
        </>
      )}
    </Panel>
  );
}

function SettingsSkeleton() {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]" aria-busy>
      <Skeleton className="h-[480px] rounded-panel" />
      <div className="grid content-start gap-5">
        <Skeleton className="h-48 rounded-panel" />
        <Skeleton className="h-40 rounded-panel" />
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-24 sm:px-6">
      <h1 className="font-display text-3xl font-semibold">Settings</h1>
      <p className="mt-1 text-sm text-ink-dim">Providers, usage against free limits, website audits, and your team.</p>
      <div className="mt-6">
        <Suspense fallback={<SettingsSkeleton />}>
          <SettingsContent />
        </Suspense>
      </div>
    </main>
  );
}
