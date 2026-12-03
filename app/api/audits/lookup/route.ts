import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withUser, HttpError } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { env, requireEnv } from "@/lib/env";
import { LookupSchema } from "@/lib/audit/api-schemas";
import { lookupGoogleBusinesses } from "@/lib/providers/google";
import { remainingBudget } from "@/lib/quotas";
import { recordUsage } from "@/lib/usage";
import { mergeBusinesses } from "@/lib/search/merge";
import { upsertBusinesses } from "@/lib/search/persist";
import { getCategory } from "@/lib/categories";

/**
 * POST { name, city, category? } → up to 5 matching Google listings, saved to
 * `businesses` like normal search results, for staff to confirm on /audit.
 * 1 Google request (counted against the monthly cap).
 */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.search, async () => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const key = requireEnv("GOOGLE_PLACES_API_KEY", "Finding a business by name uses Google Places. Enter the website address instead.");
    const { name, city, category } = LookupSchema.parse(await request.json());
    const budget = await remainingBudget("google");
    if (budget !== undefined && budget < 1) throw new HttpError(429, "Google monthly request limit reached (see Settings). Enter the website address instead.");
    const found = await lookupGoogleBusinesses([name, city].filter(Boolean).join(" "), {
      apiKey: key,
      categoryKey: category && getCategory(category) ? category : null,
      city: city || null,
      countryCode: env().DEFAULT_COUNTRY_CODE ?? null,
      max: 5,
    });
    void recordUsage("google", 1);
    const businesses = await upsertBusinesses(mergeBusinesses(found));
    return NextResponse.json({ businesses });
  });
}
