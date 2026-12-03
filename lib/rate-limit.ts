/**
 * In-memory sliding-window rate limiter (per server instance). Good enough to
 * stop runaway clicks on a small internal team; swap for Redis/Upstash if the
 * app ever runs on many instances.
 */
export type RateLimitRule = { name: string; limit: number; windowMs: number };

export const RATE_LIMITS = {
  search: { name: "search", limit: 20, windowMs: 60_000 },
  autocomplete: { name: "autocomplete", limit: 90, windowMs: 60_000 },
  geocode: { name: "geocode", limit: 30, windowMs: 60_000 },
  read: { name: "read", limit: 240, windowMs: 60_000 },
  write: { name: "write", limit: 120, windowMs: 60_000 },
  enrich: { name: "enrich", limit: 30, windowMs: 60_000 },
  audit: { name: "audit", limit: 30, windowMs: 60_000 },
  auditRun: { name: "audit-run", limit: 60, windowMs: 60_000 },
  // Public report pages, keyed by IP (never stored)
  publicReport: { name: "public-report", limit: 60, windowMs: 60_000 },
  publicPdf: { name: "public-pdf", limit: 6, windowMs: 60_000 },
  reportView: { name: "report-view", limit: 10, windowMs: 60_000 },
  notifications: { name: "notifications", limit: 30, windowMs: 60_000 },
} satisfies Record<string, RateLimitRule>;

const hits = new Map<string, number[]>();

export function checkRateLimit(key: string, rule: RateLimitRule, now = Date.now()): { ok: true } | { ok: false; retryAfterMs: number } {
  const since = now - rule.windowMs;
  const list = (hits.get(key) ?? []).filter((t) => t > since);
  if (list.length >= rule.limit) {
    hits.set(key, list);
    return { ok: false, retryAfterMs: list[0] + rule.windowMs - now };
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => t > since)) hits.delete(k);
  }
  return { ok: true };
}
