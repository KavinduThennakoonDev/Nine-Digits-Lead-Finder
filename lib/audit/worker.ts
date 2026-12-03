import { env } from "@/lib/env";
import { fetchWithTimeout } from "@/lib/http";

/**
 * Starts (best effort) a background worker call so audits keep running when
 * nobody has the page open. The worker answers at once and keeps working in
 * `after()`, then starts the next call while jobs remain. Needs CRON_SECRET;
 * without it audits progress while a page polls, and from the daily cron.
 */
export async function kickAuditWorker(origin: string): Promise<boolean> {
  const secret = env().CRON_SECRET;
  if (!secret) return false;
  try {
    const res = await fetchWithTimeout(`${origin}/api/audits/worker`, { method: "POST", timeoutMs: 8_000, headers: { Authorization: `Bearer ${secret}` } });
    return res.ok;
  } catch {
    return false;
  }
}

/** Base URL for self-calls: the same deployment that received the request (so a preview never kicks production). */
export function workerOrigin(requestOrigin: string): string {
  return requestOrigin.replace(/\/$/, "");
}
