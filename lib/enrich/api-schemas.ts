import { z } from "zod";

export const EnrichIdsSchema = z.object({
  ids: z.array(z.string().regex(/^[0-9a-f]{24}$/i, "Invalid business id")).min(1).max(200),
});

export const ManualContactSchema = z.object({
  kind: z.enum(["email", "phone", "social", "website"]),
  value: z.string().trim().min(3).max(300),
});
export type ManualContact = z.infer<typeof ManualContactSchema>;
