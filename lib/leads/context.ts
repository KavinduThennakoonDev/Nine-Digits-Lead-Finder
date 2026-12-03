import type { BusinessDTO } from "@/types/business";
import type { Channel, LeadSummary } from "@/types/lead";
import type { TemplateDTO } from "@/lib/templates/fill";

/** Everything the drawer / rows need for pipeline + outreach. Null when no database is configured. */
export type OutreachContext = {
  me: { email: string; name: string | null };
  team: string[];
  templates: TemplateDTO[];
  leadFor: (businessId: string) => LeadSummary | undefined;
  /** Logs the click (moves New → Contacted). Call from the link's onClick. */
  logOutreach: (b: BusinessDTO, channel: Extract<Channel, "whatsapp" | "email" | "phone">, template?: string) => void;
  save: (list: BusinessDTO[]) => Promise<void>;
  optOut: (b: BusinessDTO) => Promise<void>;
  setLead: (l: LeadSummary) => void;
};
