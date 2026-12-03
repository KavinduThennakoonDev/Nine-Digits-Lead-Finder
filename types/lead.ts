import { z } from "zod";
import type { ObjectId } from "mongodb";

export const LEAD_STATUSES = [
  "New",
  "Contacted",
  "Replied",
  "Meeting",
  "Proposal sent",
  "Won",
  "Lost",
] as const;
export const LeadStatusSchema = z.enum(LEAD_STATUSES);
export type LeadStatus = z.infer<typeof LeadStatusSchema>;

export const CHANNELS = ["whatsapp", "email", "phone", "in_person", "social", "other"] as const;
export const ChannelSchema = z.enum(CHANNELS);
export type Channel = z.infer<typeof ChannelSchema>;

export type LeadNote = { at: Date; by: string; text: string };
export type LeadHistory = { at: Date; by: string; action: string };

export type LeadDoc = {
  businessId: ObjectId;
  status: LeadStatus;
  owner: string | null;
  notes: LeadNote[];
  followUpAt: Date | null;
  lastContactedAt: Date | null;
  channel: Channel | null;
  doNotContact: boolean;
  history: LeadHistory[];
  createdAt: Date;
  updatedAt: Date;
};

/** Lead as sent to the browser, with its business embedded. */
export type LeadDTO = {
  id: string;
  businessId: string;
  status: LeadStatus;
  owner: string | null;
  notes: Array<{ at: string; by: string; text: string }>;
  followUpAt: string | null;
  lastContactedAt: string | null;
  channel: Channel | null;
  doNotContact: boolean;
  history: Array<{ at: string; by: string; action: string }>;
  createdAt: string;
  updatedAt: string;
};

/** Minimal lead info shown next to search results. */
export type LeadSummary = Pick<LeadDTO, "id" | "businessId" | "status" | "doNotContact" | "owner" | "lastContactedAt">;

export const LeadUpdateSchema = z
  .object({
    status: LeadStatusSchema,
    owner: z.string().trim().toLowerCase().email().nullable(),
    followUpAt: z.iso.datetime({ offset: true }).nullable(),
    doNotContact: z.boolean(),
    note: z.string().trim().min(1).max(2000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
export type LeadUpdate = z.infer<typeof LeadUpdateSchema>;

export const OUTREACH_CHANNELS = ["whatsapp", "email", "phone"] as const;
export const OutreachSchema = z.object({
  businessId: z.string().regex(/^[0-9a-f]{24}$/i),
  channel: z.enum(OUTREACH_CHANNELS),
  template: z.string().max(80).optional(),
});
