import type { Place } from "@/lib/places-offline";
import type { SearchEvent, SearchRequest } from "./types";

/** Client runner: POST /api/search and parse the NDJSON stream. */
export async function* apiSearch(req: SearchRequest, signal: AbortSignal): AsyncGenerator<SearchEvent> {
  const res = await fetch("/api/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    const msg = res.status === 401 ? "Your session expired — please sign in again." : (data?.error ?? `Search failed (HTTP ${res.status})`);
    yield { type: "error", message: msg };
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield JSON.parse(line) as SearchEvent;
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer) as SearchEvent;
}

/** Photon autocomplete via our API (offline list is the fallback in the combobox). */
export async function apiSuggest(query: string, signal: AbortSignal): Promise<Place[]> {
  if (query.trim().length < 2) return [];
  const res = await fetch(`/api/autocomplete?q=${encodeURIComponent(query.trim())}`, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as { places?: Place[] };
  return data.places ?? [];
}

/** Full geocode (Nominatim → Photon) for when the user presses Enter on free text. */
export async function apiGeocode(query: string, signal?: AbortSignal): Promise<Place | null> {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}`, { signal });
  if (!res.ok) return null;
  const data = (await res.json()) as { places?: Place[] };
  return data.places?.[0] ?? null;
}
