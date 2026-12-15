import type { BusinessDTO } from "@/types/business";
import type { AuditDTO, AuditLanguage, AuditProgress } from "@/types/audit";

async function call<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, init?.body !== undefined ? { method: init.method ?? "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) } : undefined);
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(res.status === 401 ? "Your session expired. Please sign in again." : (data?.error ?? `Request failed (HTTP ${res.status})`));
  return data as T;
}

export type StartAuditOptions = { competitors?: boolean; language?: AuditLanguage; pastedReviews?: string | null; force?: boolean };

export const auditApi = {
  create: (body: { businessId?: string; url?: string; name?: string; city?: string } & StartAuditOptions) =>
    call<{ audit: AuditDTO; reused: "running" | "cached" | null }>("/api/audits", { body }),
  bulk: (businessIds: string[], opts: { competitors?: boolean; language?: AuditLanguage } = {}) =>
    call<{ audits: AuditDTO[]; created: number; reused: number; errors: Array<{ businessId: string; error: string }> }>("/api/audits/bulk", { body: { businessIds, ...opts } }),
  run: (auditIds: string[]) => call<{ processed: number; progress: AuditProgress[]; businesses: BusinessDTO[] }>("/api/audits/run", { body: { auditIds } }),
  get: (id: string) => call<{ audit: AuditDTO }>(`/api/audits/${id}`),
  latestFor: (businessId: string) => call<{ audit: AuditDTO | null }>(`/api/audits?businessId=${businessId}`),
  list: (params: Record<string, string>) => call<{ audits: AuditDTO[] }>(`/api/audits?${new URLSearchParams(params)}`),
  lookup: (body: { name: string; city: string; category?: string | null }) => call<{ businesses: BusinessDTO[] }>("/api/audits/lookup", { body }),
};

/**
 * The link sent to the business. NEXT_PUBLIC_SITE_URL (the production address) comes
 * first, so a link copied on a preview deployment or localhost still works for them.
 */
export function reportUrl(slug: string): string {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") || (typeof window === "undefined" ? "" : window.location.origin);
  return `${base}/r/${slug}`;
}

export function screenshotUrl(auditId: string, kind: "mobile" | "desktop"): string {
  return `/api/audits/${auditId}/assets/screenshot-${kind}`;
}
