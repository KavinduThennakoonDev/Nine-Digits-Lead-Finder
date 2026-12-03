import { z } from "zod";
import type { ObjectId } from "mongodb";
import type { AuditFlag, Grade } from "./audit";

export const PROVIDERS = ["osm", "geoapify", "foursquare", "google", "manual"] as const;
export const ProviderSchema = z.enum(PROVIDERS);
export type Provider = z.infer<typeof ProviderSchema>;

export const LEAD_LABELS = ["hot", "warm", "marketing", "cold"] as const;
export const LeadLabelSchema = z.enum(LEAD_LABELS);
export type LeadLabel = z.infer<typeof LeadLabelSchema>;

export const EMAIL_STATUSES = ["valid_mx", "no_mx", "unknown"] as const;
export const EmailStatusSchema = z.enum(EMAIL_STATUSES);
export type EmailStatus = z.infer<typeof EmailStatusSchema>;

export const GeoPointSchema = z.object({
  type: z.literal("Point"),
  /** [longitude, latitude] — GeoJSON order */
  coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
});
export type GeoPoint = z.infer<typeof GeoPointSchema>;

export const EmailEntrySchema = z.object({
  value: z.string().toLowerCase(),
  status: EmailStatusSchema.default("unknown"),
  /** where it was found: provider id, a page URL, or "manual" */
  source: z.string(),
});
export type EmailEntry = z.infer<typeof EmailEntrySchema>;

export const SocialsSchema = z
  .object({
    facebook: z.string(),
    instagram: z.string(),
    linkedin: z.string(),
    tiktok: z.string(),
    youtube: z.string(),
    x: z.string(),
    whatsapp: z.string(),
  })
  .partial();
export type Socials = z.infer<typeof SocialsSchema>;

export const WebsiteSignalsSchema = z
  .object({
    hasSsl: z.boolean(),
    mobileViewport: z.boolean(),
    hasFacebookPixel: z.boolean(),
    hasGoogleAnalytics: z.boolean(),
    hasGtm: z.boolean(),
    copyrightYear: z.number().int().nullable(),
    title: z.string().nullable(),
    reachable: z.boolean(),
    checkedAt: z.coerce.date(),
  })
  .partial();
export type WebsiteSignals = z.infer<typeof WebsiteSignalsSchema>;

export const SourceRefSchema = z.object({
  provider: ProviderSchema,
  providerId: z.string(),
});
export type SourceRef = z.infer<typeof SourceRefSchema>;

/** Normalized business as every provider adapter returns it (no DB fields). */
export const NormalizedBusinessSchema = z.object({
  name: z.string().min(1),
  category: z.string(),
  categoryKey: z.string(),
  location: GeoPointSchema,
  address: z.string().nullable().default(null),
  city: z.string().nullable().default(null),
  country: z.string().nullable().default(null),
  countryCode: z.string().length(2).toUpperCase().nullable().default(null),
  phones: z.array(z.string()).default([]),
  emails: z.array(EmailEntrySchema).default([]),
  website: z.string().nullable().default(null),
  socials: SocialsSchema.default({}),
  openingHours: z.string().nullable().default(null),
  rating: z.number().min(0).max(5).nullable().default(null),
  reviewCount: z.number().int().min(0).nullable().default(null),
  googleMapsUri: z.string().nullable().default(null),
  sources: z.array(SourceRefSchema).min(1),
});
export type NormalizedBusiness = z.infer<typeof NormalizedBusinessSchema>;

/** Stored document in the `businesses` collection. */
export type BusinessDoc = NormalizedBusiness & {
  websiteSignals: WebsiteSignals;
  /** latest finished website audit (absent on businesses never audited) */
  latestAuditId?: ObjectId | null;
  auditGrade?: Grade | null;
  auditScore?: number | null;
  auditFlags?: AuditFlag[];
  auditedAt?: Date | null;
  /** when the prospect last opened their audit report */
  reportOpenedAt?: Date | null;
  leadScore: number;
  leadLabel: LeadLabel;
  enrichedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Business as sent to the browser (ObjectId → string, dates → ISO). */
export type BusinessDTO = Omit<BusinessDoc, "createdAt" | "updatedAt" | "enrichedAt" | "websiteSignals" | "latestAuditId" | "auditGrade" | "auditScore" | "auditFlags" | "auditedAt" | "reportOpenedAt"> & {
  id: string;
  latestAuditId: string | null;
  auditGrade: Grade | null;
  auditScore: number | null;
  auditFlags: AuditFlag[];
  auditedAt: string | null;
  reportOpenedAt: string | null;
  websiteSignals: Omit<WebsiteSignals, "checkedAt"> & { checkedAt?: string };
  enrichedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
