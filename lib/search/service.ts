import { isDbConfigured } from "@/lib/mongodb";
import { env, providerAvailability, userAgent } from "@/lib/env";
import { transientDTO } from "@/lib/db/dto";
import { recordUsage } from "@/lib/usage";
import { getQuotas } from "@/lib/quotas";
import { OverpassUnavailableError, searchOverpass } from "@/lib/providers/overpass";
import { searchGeoapify } from "@/lib/providers/geoapify";
import { searchFoursquare } from "@/lib/providers/foursquare";
import { searchGoogle } from "@/lib/providers/google";
import type { ProviderCallbacks, ProviderSearchInput } from "@/lib/providers/types";
import type { NormalizedBusiness } from "@/types/business";
import { mergeBusinesses } from "./merge";
import { loadCachedSearch, saveSearchCache, upsertBusinesses } from "./persist";
import { PROVIDER_LABELS, type SearchEvent, type SearchProvider, type SearchRequest } from "./types";
import { ObjectId } from "mongodb";

type ProviderFn = (input: ProviderSearchInput, cb: ProviderCallbacks) => Promise<NormalizedBusiness[]>;

/** Provider registry. Keys are read server-side only. */
const PROVIDERS: Record<SearchProvider, ProviderFn> = {
  osm: (input, cb) => searchOverpass(input, cb, { userAgent: userAgent(), endpoints: env().OVERPASS_URLS }),
  geoapify: (input, cb) => searchGeoapify(input, cb, { apiKey: env().GEOAPIFY_API_KEY! }),
  foursquare: (input, cb) => searchFoursquare(input, cb, { apiKey: env().FOURSQUARE_API_KEY! }),
  google: (input, cb) => searchGoogle(input, cb, { apiKey: env().GOOGLE_PLACES_API_KEY! }),
};

/** Minimal async queue so parallel providers can stream events in order of arrival. */
class EventQueue<T> {
  private items: T[] = [];
  private waiters: Array<(r: IteratorResult<T>) => void> = [];
  private closed = false;
  push(item: T) {
    if (this.closed) return;
    const w = this.waiters.shift();
    if (w) w({ value: item, done: false });
    else this.items.push(item);
  }
  close() {
    this.closed = true;
    for (const w of this.waiters.splice(0)) w({ value: undefined as never, done: true });
  }
  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    while (true) {
      if (this.items.length) {
        yield this.items.shift()!;
        continue;
      }
      if (this.closed) return;
      const r = await new Promise<IteratorResult<T>>((resolve) => this.waiters.push(resolve));
      if (r.done) return;
      yield r.value;
    }
  }
}

function placeParts(label: string | undefined): { city: string | null; country: string | null } {
  if (!label) return { city: null, country: null };
  const parts = label.split(",").map((s) => s.trim()).filter(Boolean);
  const city = parts[0] && !/^-?\d/.test(parts[0]) ? parts[0] : null;
  const last = parts.length > 1 ? parts[parts.length - 1].split("·").pop()?.trim() ?? null : null;
  return { city, country: last };
}


/** A short, honest description of why a map-server request is being retried. */
function retryCause(reason: string): string {
  if (/timed out|timeout|aborted/i.test(reason)) return "Map server didn't answer in time";
  if (/HTTP 429/.test(reason)) return "Map server rate-limited us";
  if (/HTTP 5\d\d|busy/i.test(reason)) return "Map server busy";
  return "Couldn't reach the map server";
}

export async function* runSearch(req: SearchRequest, signal: AbortSignal): AsyncGenerator<SearchEvent> {
  const db = isDbConfigured();
  const available = providerAvailability();

  if (db && !req.refresh) {
    const cached = await loadCachedSearch(req).catch((err) => {
      console.warn("[search] cache read failed:", (err as Error).message);
      return null;
    });
    if (cached) {
      yield { type: "merged", businesses: cached };
      yield { type: "done", total: cached.length, cached: true };
      return;
    }
  }

  const { city, country } = placeParts(req.placeLabel);
  const input: ProviderSearchInput = {
    lat: req.lat,
    lon: req.lon,
    radiusKm: req.radiusKm,
    categories: req.categories,
    keyword: req.keyword,
    countryCode: req.countryCode,
    city,
    country,
    richDetails: req.richDetails,
  };

  const queue = new EventQueue<SearchEvent>();
  const all: NormalizedBusiness[] = [];
  const runnable = req.providers.filter((p) => {
    if (!available[p]) {
      queue.push({ type: "provider_error", provider: p, message: "API key not configured" });
      return false;
    }
    return true;
  });

  const quotas = db ? await getQuotas().catch(() => null) : null;

  const runProvider = async (provider: SearchProvider, label?: string): Promise<void> => {
    queue.push({ type: "status", provider, message: label ?? `Searching ${PROVIDER_LABELS[provider]}…` });
    let units = 0;
    try {
      const budget = quotas?.[provider].remaining ?? undefined;
      const found = await PROVIDERS[provider]({ ...input, budget }, {
        signal,
        onRequest: (n = 1) => {
          units += n;
        },
        onBatch: (batch) => queue.push({ type: "results", provider, businesses: batch.map((b) => transientDTO(b)) }),
        onRetry: (info) =>
          queue.push({
            type: "retry",
            provider,
            attempt: info.attempt,
            waitMs: info.waitMs,
            message: `${retryCause(info.reason)}, ${info.switching ? "switching server" : `retrying in ${Math.max(1, Math.round(info.waitMs / 1000))} s`}…`,
            reason: info.reason,
          }),
        onProgress: (message) => queue.push({ type: "status", provider, message }),
      });
      all.push(...found);
      queue.push({ type: "provider_done", provider, count: found.length });
    } catch (err) {
      if (signal.aborted) return;
      queue.push({ type: "provider_error", provider, message: err instanceof Error ? err.message : "Failed" });
      // Overpass down and Geoapify not already running: fall back to it (same OSM data).
      if (provider === "osm" && err instanceof OverpassUnavailableError && available.geoapify && !runnable.includes("geoapify")) {
        await runProvider("geoapify", "Overpass is down, trying Geoapify…");
      }
    } finally {
      void recordUsage(provider, units);
    }
  };

  const tasks = runnable.map((p) => runProvider(p));

  void Promise.all(tasks).then(async () => {
    try {
      if (signal.aborted) return;
      if (!all.length) {
        const anyOk = runnable.length > 0;
        queue.push(anyOk ? { type: "merged", businesses: [] } : { type: "error", message: "No data source could run." });
        queue.push({ type: "done", total: 0, cached: false });
        return;
      }
      queue.push({ type: "status", message: "merging…" });
      const merged = mergeBusinesses(all);
      let businesses;
      if (db) {
        businesses = await upsertBusinesses(merged);
        await saveSearchCache(req, businesses.map((b) => new ObjectId(b.id))).catch((err) =>
          console.warn("[search] cache write failed:", (err as Error).message),
        );
      } else {
        businesses = merged.map((b) => transientDTO(b));
      }
      queue.push({ type: "merged", businesses });
      queue.push({ type: "done", total: businesses.length, cached: false });
    } catch (err) {
      queue.push({ type: "error", message: err instanceof Error ? err.message : "Failed to save results" });
    } finally {
      queue.close();
    }
  });

  for await (const ev of queue) {
    if (signal.aborted) return;
    yield ev;
  }
}
