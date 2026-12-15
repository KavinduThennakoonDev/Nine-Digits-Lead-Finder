import { z } from "zod";
import { CATEGORY_KEYS } from "@/lib/categories";
import type { BusinessDTO } from "@/types/business";

export const SEARCH_PROVIDERS = ["osm", "geoapify", "foursquare", "google"] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<SearchProvider, string> = {
  osm: "OpenStreetMap",
  geoapify: "Geoapify",
  foursquare: "Foursquare",
  google: "Google",
};

export const SearchRequestSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    placeLabel: z.string().max(200).optional(),
    countryCode: z.string().length(2).toUpperCase().nullable().default(null),
    radiusKm: z.number().min(1).max(50),
    categories: z.array(z.enum(CATEGORY_KEYS)).max(CATEGORY_KEYS.length).default([]),
    keyword: z.string().trim().max(80).default(""),
    providers: z.array(z.enum(SEARCH_PROVIDERS)).min(1),
    richDetails: z.boolean().default(false),
    refresh: z.boolean().default(false),
  })
  .refine((v) => v.categories.length > 0 || v.keyword.length > 0, {
    message: "Pick at least one category or type a keyword",
    path: ["categories"],
  });
export type SearchRequest = z.infer<typeof SearchRequestSchema>;

/** Streamed (NDJSON) events from a search run. */
export type SearchEvent =
  | { type: "status"; provider?: SearchProvider; message: string }
  | { type: "retry"; provider: SearchProvider; attempt: number; waitMs: number; message: string; reason?: string }
  | { type: "results"; provider: SearchProvider; businesses: BusinessDTO[] }
  | { type: "provider_done"; provider: SearchProvider; count: number }
  | { type: "provider_error"; provider: SearchProvider; message: string }
  | { type: "merged"; businesses: BusinessDTO[] }
  | { type: "done"; total: number; cached: boolean }
  | { type: "error"; message: string };

export type SearchRunner = (req: SearchRequest, signal: AbortSignal) => AsyncIterable<SearchEvent>;
