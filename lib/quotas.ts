import { env } from "@/lib/env";
import { usageThisMonth, usageToday } from "@/lib/usage";
import type { SearchProvider } from "@/lib/search/types";

export type Quota = {
  provider: SearchProvider;
  unit: "credits" | "requests";
  period: "day" | "month";
  /** null = no cap configured */
  limit: number | null;
  used: number;
  remaining: number | null;
  note: string;
};

/** Current usage vs. caps for each provider (OSM is free, just counted). */
export async function getQuotas(): Promise<Record<SearchProvider, Quota>> {
  const e = env();
  const [osm, geo, fsq, googleSearch, googleDetails] = await Promise.all([
    usageToday("osm").catch(() => 0),
    usageToday("geoapify").catch(() => 0),
    usageThisMonth("foursquare").catch(() => 0),
    usageThisMonth("google").catch(() => 0),
    usageThisMonth("places_details").catch(() => 0),
  ]);
  // Audit lookups (Place Details) share the Google monthly cap with search.
  const google = googleSearch + googleDetails;
  const q = (provider: SearchProvider, unit: Quota["unit"], period: Quota["period"], limit: number | null, used: number, note: string): Quota => ({
    provider,
    unit,
    period,
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    note,
  });
  return {
    osm: q("osm", "requests", "day", null, osm, "Free public Overpass servers: keep usage reasonable."),
    geoapify: q("geoapify", "credits", "day", e.GEOAPIFY_DAILY_CREDITS, geo, "1 credit per 20 places. Free plan: 3,000 credits/day."),
    foursquare: q(
      "foursquare",
      "requests",
      "month",
      e.FOURSQUARE_MONTHLY_REQUESTS,
      fsq,
      "Set FOURSQUARE_MONTHLY_REQUESTS to your plan's free allowance to enforce a cap.",
    ),
    google: q("google", "requests", "month", e.GOOGLE_MONTHLY_REQUESTS, google, "Search + audit lookups. Text Search Enterprise: 1,000 free/month, then about $35 per 1,000; Place Details with reviews about $25 per 1,000."),
  };
}

/** Remaining budget for one provider, or undefined when uncapped. */
export async function remainingBudget(provider: SearchProvider): Promise<number | undefined> {
  const quotas = await getQuotas();
  return quotas[provider].remaining ?? undefined;
}
