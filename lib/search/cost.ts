import { textQueries } from "@/lib/providers/text-queries";
import type { CategoryKey } from "@/lib/categories";

/** Google Text Search Enterprise SKU (phone/website/rating fields), lowest paid tier. */
export const GOOGLE_PRICE_PER_1000_USD = 35;
export const GOOGLE_FREE_PER_MONTH = 1000;
export const GOOGLE_PAGES_PER_QUERY = 3;
/** Ask for confirmation above this many Google requests. */
export const GOOGLE_CONFIRM_THRESHOLD = 15;

export type GoogleCostEstimate = { queries: number; maxRequests: number; maxUsd: number };

/** Worst case: every query follows all 3 pages (20 results each). Pure, safe on the client. */
export function estimateGoogleCost(input: { categories: CategoryKey[]; keyword: string }): GoogleCostEstimate {
  const queries = textQueries(input, "google").length;
  const maxRequests = queries * GOOGLE_PAGES_PER_QUERY;
  return { queries, maxRequests, maxUsd: Math.round(((maxRequests * GOOGLE_PRICE_PER_1000_USD) / 1000) * 100) / 100 };
}
