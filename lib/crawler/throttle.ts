import { Throttle } from "@/lib/http";

// One request per second per host by default, shared by every crawl in this server instance
// (enrichment, audit crawler and link checker), so two jobs never double the rate to one site.
const g = globalThis as unknown as { __hostThrottles?: Map<string, Throttle> };
const throttles = (g.__hostThrottles ??= new Map<string, Throttle>());

export const DEFAULT_HOST_INTERVAL_MS = 1000;

export function throttleFor(host: string, intervalMs = DEFAULT_HOST_INTERVAL_MS): Throttle {
  const key = `${host}|${intervalMs}`;
  let t = throttles.get(key);
  if (!t) {
    t = new Throttle(intervalMs);
    throttles.set(key, t);
    if (throttles.size > 2000) throttles.delete(throttles.keys().next().value!); // bounded
  }
  return t;
}

/** Runs `task` respecting the per-host rate. */
export function throttled<T>(url: string, task: () => Promise<T>, intervalMs = DEFAULT_HOST_INTERVAL_MS): Promise<T> {
  return throttleFor(new URL(url).hostname, intervalMs).run(task);
}
