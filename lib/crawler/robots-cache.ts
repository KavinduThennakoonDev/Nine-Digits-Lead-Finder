import type { FetchedPage } from "@/lib/security/safe-fetch";
import { robotsFromResponse, sitemapsFromRobots, type Robots } from "./robots";

export type RobotsInfo = { robots: Robots; status: number; sitemaps: string[]; body: string };

const g = globalThis as unknown as { __robotsCache?: Map<string, { info: RobotsInfo; at: number }> };
const cache = (g.__robotsCache ??= new Map());
const TTL_MS = 6 * 60 * 60 * 1000;

/**
 * robots.txt for an origin, cached for 6 h per server instance. A DNS or
 * connection failure propagates: callers treat the site as unreachable and
 * crawl nothing (RFC 9309 treats an unreachable robots.txt as "disallow all").
 */
export async function robotsFor(origin: string, get: (url: string, accept: string) => Promise<FetchedPage>): Promise<RobotsInfo> {
  const hit = cache.get(origin);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.info;
  const r = await get(`${origin}/robots.txt`, "text/plain,*/*;q=0.1");
  const ok = r.status >= 200 && r.status < 300;
  const info: RobotsInfo = {
    robots: robotsFromResponse(r.status, r.body),
    status: r.status,
    sitemaps: ok ? sitemapsFromRobots(r.body) : [],
    body: ok ? r.body.slice(0, 20_000) : "",
  };
  cache.set(origin, { info, at: Date.now() });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return info;
}

/** Tests only. */
export function clearRobotsCache(): void {
  cache.clear();
}
