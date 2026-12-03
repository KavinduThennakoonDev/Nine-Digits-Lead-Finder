import { haversineKm } from "@/lib/geo";
import { runPsi } from "../psi";
import type { AuditBusiness } from "../business";

export type CompetitorCandidate = {
  id: string | null;
  name: string;
  lat: number;
  lon: number;
  rating: number | null;
  reviewCount: number | null;
  website: string | null;
};

export type CompetitorEntry = Omit<CompetitorCandidate, "lat" | "lon"> & { distanceKm: number; psiMobile: number | null; psiError: string | null };

export type CompetitorProbe = {
  status: "done" | "skipped";
  reason: string | null;
  source: "database" | "database+google";
  competitors: CompetitorEntry[];
};

export const COMPETITOR_RADIUS_KM = 5;

/** The most established nearby businesses: rated ones first, then by review count, then distance. */
export function pickCompetitors(b: Pick<AuditBusiness, "id" | "name" | "lat" | "lon">, list: CompetitorCandidate[], n = 3): Array<CompetitorCandidate & { distanceKm: number }> {
  if (b.lat === null || b.lon === null) return [];
  const self = b.name.trim().toLowerCase();
  const seen = new Set<string>();
  return list
    .filter((c) => c.id !== b.id && c.name.trim().toLowerCase() !== self)
    .map((c) => ({ ...c, distanceKm: Math.round(haversineKm({ lat: b.lat!, lon: b.lon! }, { lat: c.lat, lon: c.lon }) * 10) / 10 }))
    .filter((c) => c.distanceKm <= COMPETITOR_RADIUS_KM)
    .filter((c) => {
      const k = c.name.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((x, y) => Number(y.rating !== null) - Number(x.rating !== null) || (y.reviewCount ?? 0) - (x.reviewCount ?? 0) || x.distanceKm - y.distanceKm)
    .slice(0, n);
}

/**
 * Top 3 businesses of the same category nearby. Uses businesses already in the
 * database first (no API cost); `searchMore` (one Google search) only runs
 * when fewer than 3 are known. PageSpeed (mobile) runs for those with a website.
 */
export async function probeCompetitors(
  b: AuditBusiness,
  deps: {
    findNearby: () => Promise<CompetitorCandidate[]>;
    searchMore?: () => Promise<CompetitorCandidate[]>;
    psiKey?: string;
    /** per PageSpeed run (they run in parallel); keep inside the serverless time limit */
    psiTimeoutMs?: number;
    fetch?: typeof fetch;
  },
): Promise<CompetitorProbe> {
  if (b.lat === null || b.lon === null) return { status: "skipped", reason: "The business has no map location.", source: "database", competitors: [] };
  let source: CompetitorProbe["source"] = "database";
  let list = await deps.findNearby();
  if (pickCompetitors(b, list).length < 3 && deps.searchMore) {
    try {
      list = [...list, ...(await deps.searchMore())];
      source = "database+google";
    } catch {
      // keep what the database had
    }
  }
  const picked = pickCompetitors(b, list);
  if (!picked.length) return { status: "skipped", reason: `No other ${b.category.toLowerCase()} found within ${COMPETITOR_RADIUS_KM} km.`, source, competitors: [] };
  const competitors = await Promise.all(
    picked.map(async (p): Promise<CompetitorEntry> => {
      const c = { id: p.id, name: p.name, rating: p.rating, reviewCount: p.reviewCount, website: p.website, distanceKm: p.distanceKm };
      if (!c.website || !deps.psiKey) return { ...c, psiMobile: null, psiError: c.website ? "PageSpeed isn't configured" : null };
      try {
        const r = await runPsi(c.website, "mobile", { apiKey: deps.psiKey, fetch: deps.fetch, timeoutMs: deps.psiTimeoutMs });
        return { ...c, psiMobile: r.summary.scores.performance, psiError: null };
      } catch (err) {
        return { ...c, psiMobile: null, psiError: (err as Error).message };
      }
    }),
  );
  return { status: "done", reason: null, source, competitors };
}
