import { z } from "zod";
import type { ObjectId } from "mongodb";
import type { Provider } from "./business";

export const TEMPLATE_CHANNELS = ["whatsapp", "email"] as const;
export const TEMPLATE_VARIANTS = ["no_website", "has_website"] as const;

export const TemplateInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  channel: z.enum(TEMPLATE_CHANNELS),
  variant: z.enum(TEMPLATE_VARIANTS),
  subject: z.string().max(200).nullable().default(null),
  body: z.string().min(1).max(4000),
});
export type TemplateInput = z.infer<typeof TemplateInputSchema>;
export type TemplateDoc = TemplateInput & { createdAt: Date; updatedAt: Date; updatedBy: string | null };

export const TEMPLATE_PLACEHOLDERS = ["{business}", "{category}", "{city}", "{my_name}", "{company}"] as const;

export type SearchCacheDoc = {
  key: string;
  query: Record<string, unknown>;
  resultIds: ObjectId[];
  createdAt: Date;
};

export const JOB_STATUSES = ["pending", "running", "done", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export type EnrichmentJobDoc = {
  businessId: ObjectId;
  status: JobStatus;
  attempts: number;
  lastError: string | null;
  requestedBy: string | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ApiUsageDoc = {
  provider: Provider | "nominatim" | "photon" | "enrich" | "audit" | "audit_crawl" | "pagespeed" | "places_details" | "gemini" | "groq";
  /** YYYY-MM-DD (UTC) */
  date: string;
  count: number;
  /** AI providers: input + output tokens */
  tokens?: number;
  updatedAt: Date;
};
