import { z } from "zod";
import { AUDIT_LANGUAGES, AUDIT_STATUSES, GRADES } from "@/types/audit";

const objectId = z.string().regex(/^[0-9a-f]{24}$/i, "Invalid id");

export const CreateAuditSchema = z
  .object({
    businessId: objectId.nullish(),
    url: z.string().trim().max(500).nullish(),
    name: z.string().trim().max(160).nullish(),
    city: z.string().trim().max(120).nullish(),
    competitors: z.boolean().default(false),
    language: z.enum(AUDIT_LANGUAGES).optional(),
    pastedReviews: z.string().max(20_000).nullish(),
    force: z.boolean().default(false),
  })
  .refine((v) => v.businessId || v.url, { message: "Enter a website address or pick a business" });

export const BulkAuditSchema = z.object({
  businessIds: z.array(objectId).min(1).max(200),
  competitors: z.boolean().default(false),
  language: z.enum(AUDIT_LANGUAGES).optional(),
});

export const RunAuditsSchema = z.object({ auditIds: z.array(objectId).max(50).default([]) });

export const LookupSchema = z.object({
  name: z.string().trim().min(2, "Enter the business name").max(160),
  city: z.string().trim().max(120).default(""),
  category: z.string().trim().max(60).nullish(),
});

const csv = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean) : []))
    .pipe(z.array(z.enum(values)));

export const ListAuditsSchema = z.object({
  grade: csv(GRADES),
  status: csv(AUDIT_STATUSES),
  category: z.string().max(60).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  q: z.string().max(120).optional(),
  businessId: objectId.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
