import type { BusinessDTO } from "@/types/business";
import type { LeadDTO, LeadSummary, LeadUpdate } from "@/types/lead";
import type { TemplateDTO } from "@/lib/templates/fill";
import type { TemplateInput } from "@/types/misc";

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(res.status === 401 ? "Your session expired. Please sign in again." : (data?.error ?? `Request failed (HTTP ${res.status})`));
  return data as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export type PipelineItem = { lead: LeadDTO; business: BusinessDTO };

export const leadsApi = {
  list: (owner?: string) => call<{ items: PipelineItem[] }>(`/api/leads${owner ? `?owner=${encodeURIComponent(owner)}` : ""}`),
  save: (ids: string[]) => call<{ created: number; leads: LeadSummary[] }>("/api/leads", json("POST", { ids })),
  lookup: (ids: string[], full?: string) => call<{ leads: LeadSummary[]; lead: LeadDTO | null }>("/api/leads/lookup", json("POST", { ids, full })),
  update: (id: string, patch: LeadUpdate) => call<{ lead: LeadDTO }>(`/api/leads/${id}`, json("PATCH", patch)),
  optOut: (businessId: string) => call<{ lead: LeadSummary }>("/api/leads/opt-out", json("POST", { businessId })),
  /** Fire-and-forget friendly: `keepalive` lets it finish while a mailto:/tel: link takes over. */
  outreach: (businessId: string, channel: "whatsapp" | "email" | "phone", template?: string) =>
    call<{ lead: LeadSummary }>("/api/leads/outreach", { ...json("POST", { businessId, channel, template }), keepalive: true }),
};

export const templatesApi = {
  list: () => call<{ templates: TemplateDTO[] }>("/api/templates"),
  create: (t: TemplateInput) => call<{ template: TemplateDTO }>("/api/templates", json("POST", t)),
  update: (id: string, t: TemplateInput) => call<{ template: TemplateDTO }>(`/api/templates/${id}`, json("PUT", t)),
  remove: (id: string) => call<{ ok: true }>(`/api/templates/${id}`, { method: "DELETE" }),
};

export function summaryOf(l: LeadDTO): LeadSummary {
  return { id: l.id, businessId: l.businessId, status: l.status, doNotContact: l.doNotContact, owner: l.owner, lastContactedAt: l.lastContactedAt };
}
