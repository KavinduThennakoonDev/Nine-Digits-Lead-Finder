import type { BusinessDTO } from "@/types/business";
import type { LeadDTO } from "@/types/lead";

export type Cell = string | number | null;
export type Table = { headers: string[]; rows: Cell[][] };

const BUSINESS_COLUMNS: Array<[string, (b: BusinessDTO) => Cell]> = [
  ["Name", (b) => b.name],
  ["Category", (b) => b.category],
  ["Lead label", (b) => b.leadLabel],
  ["Lead score", (b) => b.leadScore],
  ["Phones", (b) => b.phones.join(" ; ")],
  ["WhatsApp", (b) => b.socials.whatsapp ?? ""],
  ["Emails", (b) => b.emails.map((e) => e.value).join(" ; ")],
  ["Email status", (b) => b.emails.map((e) => e.status).join(" ; ")],
  ["Website", (b) => b.website],
  ["Facebook", (b) => b.socials.facebook ?? ""],
  ["Instagram", (b) => b.socials.instagram ?? ""],
  ["LinkedIn", (b) => b.socials.linkedin ?? ""],
  ["Address", (b) => b.address],
  ["City", (b) => b.city],
  ["Country", (b) => b.countryCode ?? b.country],
  ["Rating", (b) => b.rating],
  ["Reviews", (b) => b.reviewCount],
  ["Latitude", (b) => b.location.coordinates[1]],
  ["Longitude", (b) => b.location.coordinates[0]],
  ["Sources", (b) => [...new Set(b.sources.map((s) => s.provider))].join(" ; ")],
];

const date = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

const LEAD_COLUMNS: Array<[string, (l: LeadDTO) => Cell]> = [
  ["Status", (l) => l.status],
  ["Owner", (l) => l.owner ?? ""],
  ["Follow-up", (l) => date(l.followUpAt)],
  ["Last contacted", (l) => date(l.lastContactedAt)],
  ["Channel", (l) => l.channel ?? ""],
  ["Do not contact", (l) => (l.doNotContact ? "yes" : "")],
  ["Latest note", (l) => l.notes.at(-1)?.text ?? ""],
];

export function businessTable(list: BusinessDTO[]): Table {
  return { headers: BUSINESS_COLUMNS.map(([h]) => h), rows: list.map((b) => BUSINESS_COLUMNS.map(([, f]) => f(b))) };
}

export function pipelineTable(items: Array<{ lead: LeadDTO; business: BusinessDTO }>): Table {
  return {
    headers: [...LEAD_COLUMNS.map(([h]) => h), ...BUSINESS_COLUMNS.map(([h]) => h)],
    rows: items.map(({ lead, business }) => [...LEAD_COLUMNS.map(([, f]) => f(lead)), ...BUSINESS_COLUMNS.map(([, f]) => f(business))]),
  };
}
