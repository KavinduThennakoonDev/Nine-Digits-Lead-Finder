import { z } from "zod";
import { fetchWithTimeout } from "@/lib/http";

/**
 * Google PageSpeed Insights API v5. One call per strategy returns the
 * performance, accessibility, SEO and best-practices categories, which the
 * performance, mobile and accessibility modules share. The raw response is
 * large (~0.5–1 MB), so it is reduced to a compact `PsiSummary` right away.
 */

export const PSI_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
export const PSI_TIMEOUT_MS = 55_000;
export const PSI_STRATEGIES = ["mobile", "desktop"] as const;
export type PsiStrategy = (typeof PSI_STRATEGIES)[number];

export type FieldCategory = "FAST" | "AVERAGE" | "SLOW";
export type FieldMetric = { p75: number; category: FieldCategory | null };

export type PsiOpportunity = { id: string; title: string; displayValue: string | null; savingsMs: number; savingsBytes: number | null };
export type PsiCheck = { score: number | null; title: string; items: number } | null;

export type PsiSummary = {
  strategy: PsiStrategy;
  finalUrl: string;
  fetchedAt: string;
  lighthouseVersion: string;
  /** 0–100, null when the category didn't run */
  scores: { performance: number | null; accessibility: number | null; seo: number | null; bestPractices: number | null };
  metrics: { lcpMs: number | null; tbtMs: number | null; cls: number | null; fcpMs: number | null; siMs: number | null; ttiMs: number | null };
  pageBytes: number | null;
  requests: number | null;
  /** biggest estimated time savings first */
  opportunities: PsiOpportunity[];
  /** real-user Core Web Vitals (Chrome UX Report): this page, else the whole site */
  field: { scope: "page" | "origin"; overall: FieldCategory | null; lcp: FieldMetric | null; inp: FieldMetric | null; cls: FieldMetric | null; fcp: FieldMetric | null; ttfb: FieldMetric | null } | null;
  checks: { targetSize: PsiCheck; metaViewport: PsiCheck; viewport: PsiCheck };
  a11yFailures: Array<{ id: string; title: string; weight: number; items: number }>;
};

export class PsiError extends Error {
  constructor(
    message: string,
    public status: number,
    /** worth retrying later (quota, Google-side error) */
    public retryable: boolean,
  ) {
    super(message);
  }
}

// Only the parts we read are validated; everything else passes through untouched.
const AuditSchema = z
  .object({
    id: z.string().optional(),
    title: z.string().default(""),
    score: z.number().nullable().optional(),
    scoreDisplayMode: z.string().optional(),
    numericValue: z.number().optional(),
    displayValue: z.string().optional(),
    metricSavings: z.record(z.string(), z.number()).optional(),
    details: z
      .object({
        type: z.string().optional(),
        items: z.unknown().optional(),
        overallSavingsMs: z.number().optional(),
        overallSavingsBytes: z.number().optional(),
        data: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const FieldSchema = z
  .object({
    overall_category: z.string().optional(),
    metrics: z.record(z.string(), z.object({ percentile: z.number(), category: z.string().optional() }).passthrough()).optional(),
  })
  .passthrough();

export const PsiResponseSchema = z.object({
  lighthouseResult: z.object({
    lighthouseVersion: z.string().default(""),
    finalDisplayedUrl: z.string().optional(),
    finalUrl: z.string().optional(),
    fetchTime: z.string().optional(),
    runtimeError: z.object({ code: z.string().optional(), message: z.string().optional() }).passthrough().optional(),
    categories: z.record(z.string(), z.object({ score: z.number().nullable(), auditRefs: z.array(z.object({ id: z.string(), weight: z.number().default(0), group: z.string().optional() }).passthrough()).default([]) }).passthrough()),
    // Audits are validated one by one in parsePsi: one odd audit must not sink the whole report.
    audits: z.record(z.string(), z.unknown()),
  }),
  loadingExperience: FieldSchema.optional(),
  originLoadingExperience: FieldSchema.optional(),
});
export type PsiResponse = z.infer<typeof PsiResponseSchema>;

const pct = (s: number | null | undefined) => (s === null || s === undefined ? null : Math.round(s * 100));
const cat = (c: string | undefined): FieldCategory | null => (c === "FAST" || c === "AVERAGE" || c === "SLOW" ? c : null);

function fieldOf(le: z.infer<typeof FieldSchema> | undefined, scope: "page" | "origin"): PsiSummary["field"] {
  const m = le?.metrics;
  if (!m || !Object.keys(m).length) return null;
  const pick = (k: string, scale = 1): FieldMetric | null => (m[k] ? { p75: m[k].percentile / scale, category: cat(m[k].category) } : null);
  return {
    scope,
    overall: cat(le?.overall_category),
    lcp: pick("LARGEST_CONTENTFUL_PAINT_MS"),
    inp: pick("INTERACTION_TO_NEXT_PAINT"),
    cls: pick("CUMULATIVE_LAYOUT_SHIFT_SCORE", 100), // CrUX reports CLS × 100
    fcp: pick("FIRST_CONTENTFUL_PAINT_MS"),
    ttfb: pick("EXPERIMENTAL_TIME_TO_FIRST_BYTE"),
  };
}

/** Reduces a raw PSI response to what the modules use. Returns the screenshot separately (it is stored as an asset). */
export function parsePsi(json: unknown, strategy: PsiStrategy): { summary: PsiSummary; screenshot: string | null } {
  const data = PsiResponseSchema.parse(json);
  const lr = data.lighthouseResult;
  const a: Record<string, z.infer<typeof AuditSchema>> = {};
  for (const [id, raw] of Object.entries(lr.audits)) {
    const parsed = AuditSchema.safeParse(raw);
    if (parsed.success) a[id] = parsed.data;
  }
  const itemCount = (au: z.infer<typeof AuditSchema> | undefined) => (Array.isArray(au?.details?.items) ? au.details.items.length : 0);
  const num = (id: string) => a[id]?.numericValue ?? null;
  const check = (id: string): PsiCheck =>
    a[id] && a[id].scoreDisplayMode !== "notApplicable" ? { score: a[id].score ?? null, title: a[id].title, items: itemCount(a[id]) } : null;

  const perfRefs = lr.categories.performance?.auditRefs ?? [];
  const candidates = new Set([...perfRefs.filter((r) => r.group === "insights" || r.group === "diagnostics").map((r) => r.id)]);
  for (const [id, au] of Object.entries(a)) if (au.details?.type === "opportunity") candidates.add(id);
  const opportunities: PsiOpportunity[] = [];
  for (const id of candidates) {
    const au = a[id];
    if (!au || au.score === null || au.score === undefined || au.score >= 0.9) continue;
    const savingsMs = Math.max(au.details?.overallSavingsMs ?? 0, ...Object.entries(au.metricSavings ?? {}).filter(([k]) => k === "LCP" || k === "FCP").map(([, v]) => v));
    if (savingsMs <= 0) continue;
    opportunities.push({ id, title: au.title, displayValue: au.displayValue ?? null, savingsMs: Math.round(savingsMs), savingsBytes: au.details?.overallSavingsBytes ?? null });
  }
  opportunities.sort((x, y) => y.savingsMs - x.savingsMs);

  const a11yRefs = lr.categories.accessibility?.auditRefs ?? [];
  const a11yFailures = a11yRefs
    .filter((r) => r.weight > 0 && a[r.id]?.score === 0)
    .map((r) => ({ id: r.id, title: a[r.id].title, weight: r.weight, items: itemCount(a[r.id]) }))
    .sort((x, y) => y.weight - x.weight);

  const shot = a["final-screenshot"]?.details?.data;
  return {
    summary: {
      strategy,
      finalUrl: lr.finalDisplayedUrl ?? lr.finalUrl ?? "",
      fetchedAt: lr.fetchTime ?? new Date().toISOString(),
      lighthouseVersion: lr.lighthouseVersion,
      scores: {
        performance: pct(lr.categories.performance?.score),
        accessibility: pct(lr.categories.accessibility?.score),
        seo: pct(lr.categories.seo?.score),
        bestPractices: pct(lr.categories["best-practices"]?.score),
      },
      metrics: {
        lcpMs: num("largest-contentful-paint"),
        tbtMs: num("total-blocking-time"),
        cls: num("cumulative-layout-shift"),
        fcpMs: num("first-contentful-paint"),
        siMs: num("speed-index"),
        ttiMs: num("interactive"),
      },
      pageBytes: num("total-byte-weight"),
      requests: a["network-requests"] ? itemCount(a["network-requests"]) : null,
      opportunities: opportunities.slice(0, 8),
      field: fieldOf(data.loadingExperience, "page") ?? fieldOf(data.originLoadingExperience, "origin"),
      checks: { targetSize: check("target-size"), metaViewport: check("meta-viewport"), viewport: check("viewport-insight") },
      a11yFailures,
    },
    screenshot: typeof shot === "string" && shot.startsWith("data:image/") ? shot : null,
  };
}

/** Turns PSI/Lighthouse errors into a sentence staff can act on. */
export function psiErrorMessage(status: number, message: string): { message: string; retryable: boolean } {
  if (status === 429 || /quota|rate limit/i.test(message)) return { message: "PageSpeed quota reached for today. Try again later.", retryable: true };
  if (status === 400 && /API key/i.test(message)) return { message: "PageSpeed API key is invalid. Check PAGESPEED_API_KEY.", retryable: false };
  if (status === 403) return { message: "PageSpeed Insights API isn't enabled for this key. Enable it in Google Cloud Console.", retryable: false };
  if (/FAILED_DOCUMENT_REQUEST|ERRORED_DOCUMENT_REQUEST|DNS_FAILURE|NO_FCP|NOT_HTML/i.test(message)) {
    return { message: "Google's speed test couldn't load the page (the site blocked it, timed out or isn't a normal web page).", retryable: false };
  }
  if (status >= 500) return { message: "Google's speed test failed on their side. It will be retried.", retryable: true };
  return { message: `PageSpeed error: ${message.slice(0, 160)}`, retryable: false };
}

export async function runPsi(
  url: string,
  strategy: PsiStrategy,
  opts: { apiKey: string; fetch?: typeof fetch; signal?: AbortSignal; timeoutMs?: number },
): Promise<{ summary: PsiSummary; screenshot: string | null }> {
  const params = new URLSearchParams({ url, strategy });
  for (const c of ["performance", "accessibility", "seo", "best-practices"]) params.append("category", c);
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${PSI_URL}?${params}&key=${encodeURIComponent(opts.apiKey)}`,
      { signal: opts.signal, timeoutMs: opts.timeoutMs ?? PSI_TIMEOUT_MS, headers: { Accept: "application/json" } },
      opts.fetch,
    );
  } catch (err) {
    if ((err as Error).name === "TimeoutError") throw new PsiError("Google's speed test took too long. It will be retried.", 0, true);
    throw new PsiError(`Couldn't reach PageSpeed Insights (${(err as Error).message}).`, 0, true);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (body as { error?: { message?: string } } | null)?.error?.message ?? `HTTP ${res.status}`;
    const e = psiErrorMessage(res.status, msg);
    throw new PsiError(e.message, res.status, e.retryable);
  }
  const runtime = (body as PsiResponse | null)?.lighthouseResult?.runtimeError;
  if (runtime?.code && runtime.code !== "NO_ERROR") {
    const e = psiErrorMessage(200, `${runtime.code} ${runtime.message ?? ""}`);
    throw new PsiError(e.message, 200, e.retryable);
  }
  return parsePsi(body, strategy);
}
