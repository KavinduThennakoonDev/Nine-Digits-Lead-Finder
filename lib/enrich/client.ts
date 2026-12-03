import type { BusinessDTO } from "@/types/business";
import type { ManualContact } from "./api-schemas";

export type JobCounts = { pending: number; running: number; done: number; failed: number; total: number };

async function post<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) {
    throw new Error(res.status === 401 ? "Your session expired. Please sign in again." : (data?.error ?? `Request failed (HTTP ${res.status})`));
  }
  return data as T;
}

export const enrichApi = {
  enqueue: (ids: string[]) => post<{ queued: number; alreadyQueued: number; missing: number; status: JobCounts }>("/api/enrich", { ids }),
  run: (ids: string[]) => post<{ processed: number; updated: BusinessDTO[]; status: JobCounts }>("/api/enrich/run", { ids }),
  addContact: (id: string, contact: ManualContact) => post<{ business: BusinessDTO }>(`/api/businesses/${id}`, contact, "PATCH"),
};

/** Only database records (ObjectId ids) can be enriched. */
export function isEnrichable(b: BusinessDTO): boolean {
  return /^[0-9a-f]{24}$/i.test(b.id);
}
