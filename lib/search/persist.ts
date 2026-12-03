import { createHash } from "node:crypto";
import { MongoBulkWriteError, ObjectId, type AnyBulkWriteOperation, type Filter, type WithId } from "mongodb";
import { collections } from "@/lib/db/collections";
import { toBusinessDTO } from "@/lib/db/dto";
import { scoreLead } from "@/lib/scoring/score";
import type { BusinessDoc, BusinessDTO, NormalizedBusiness } from "@/types/business";
import type { SearchRequest } from "./types";
import { matchExisting, type ExistingCandidate } from "./merge";
import { kmToDeg } from "@/lib/geo";

/** Cache key: rounded centre (~110 m) + radius + categories + keyword + providers. */
export function searchCacheKey(req: SearchRequest): string {
  const parts = [
    req.lat.toFixed(3),
    req.lon.toFixed(3),
    req.radiusKm,
    [...req.categories].sort().join(","),
    req.keyword.trim().toLowerCase(),
    [...req.providers].sort().join(","),
    req.richDetails ? "rich" : "basic",
  ];
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

export async function loadCachedSearch(req: SearchRequest): Promise<BusinessDTO[] | null> {
  const c = await collections();
  const hit = await c.searches.findOne({ key: searchCacheKey(req) });
  if (!hit) return null;
  const docs = await c.businesses.find({ _id: { $in: hit.resultIds } }).toArray();
  return docs.map(toBusinessDTO);
}

export async function saveSearchCache(req: SearchRequest, ids: ObjectId[]): Promise<void> {
  const c = await collections();
  const { refresh: _refresh, ...query } = req;
  void _refresh;
  await c.searches.updateOne(
    { key: searchCacheKey(req) },
    { $set: { query, resultIds: ids, createdAt: new Date() } },
    { upsert: true },
  );
}

/**
 * Upserts provider results into `businesses`, keyed by any of their
 * provider references. Provider fields are refreshed; enrichment data
 * (signals, scraped emails, socials found later) is preserved.
 */
export async function upsertBusinesses(list: NormalizedBusiness[]): Promise<BusinessDTO[]> {
  if (!list.length) return [];
  const c = await collections();
  const now = new Date();
  const nearMatches = await matchNearbyExisting(list).catch((err) => {
    console.warn("[search] nearby duplicate lookup failed:", (err as Error).message);
    return new Map<number, string>();
  });

  const ops: AnyBulkWriteOperation<BusinessDoc>[] = list.map((b, i) => {
    const set: Record<string, unknown> = {
      name: b.name,
      location: b.location,
      updatedAt: now,
    };
    // A generic "other" (keyword search, audit lookup) never replaces a real category.
    const known = b.categoryKey !== "other";
    if (known) Object.assign(set, { category: b.category, categoryKey: b.categoryKey });
    for (const k of ["address", "city", "country", "countryCode", "website", "openingHours", "rating", "reviewCount", "googleMapsUri"] as const) {
      if (b[k] !== null && b[k] !== undefined) set[k] = b[k];
    }
    const socialEntries = Object.entries(b.socials).filter(([, v]) => Boolean(v));
    for (const [k, v] of socialEntries) set[`socials.${k}`] = v;
    const onInsert: Record<string, unknown> = { websiteSignals: {}, enrichedAt: null, createdAt: now, leadScore: 0, leadLabel: "cold" };
    if (!known) Object.assign(onInsert, { category: b.category, categoryKey: b.categoryKey });
    if (!socialEntries.length) onInsert.socials = {}; // can't combine with dotted socials.* in $set
    return {
      updateOne: {
        filter: nearMatches.has(i)
          ? ({ _id: new ObjectId(nearMatches.get(i)) } as Filter<BusinessDoc>)
          : { $or: b.sources.map((s) => ({ sources: { $elemMatch: { provider: s.provider, providerId: s.providerId } } })) },
        update: {
          $set: set,
          $addToSet: {
            sources: { $each: b.sources },
            phones: { $each: b.phones },
            emails: { $each: b.emails },
          },
          $setOnInsert: onInsert,
        } as never,
        upsert: true,
      },
    };
  });

  for (let i = 0; i < ops.length; i += 500) {
    try {
      await c.businesses.bulkWrite(ops.slice(i, i + 500), { ordered: false });
    } catch (err) {
      // A merged record may reference a source another document already owns
      // (unique index). The other writes in the batch still succeed.
      if (!(err instanceof MongoBulkWriteError) || !isOnlyDuplicateKeyErrors(err)) throw err;
    }
  }

  // Read back every touched document.
  const providerIds = [...new Set(list.flatMap((b) => b.sources.map((s) => s.providerId)))];
  const docs = await c.businesses.find({ "sources.providerId": { $in: providerIds } }).toArray();
  const byRef = new Map<string, WithId<BusinessDoc>>();
  for (const d of docs) for (const s of d.sources) byRef.set(`${s.provider}:${s.providerId}`, d);

  const result = new Map<string, WithId<BusinessDoc>>();
  for (const b of list) {
    const doc = b.sources.map((s) => byRef.get(`${s.provider}:${s.providerId}`)).find(Boolean);
    if (doc) result.set(doc._id.toHexString(), doc);
  }

  // Re-score with the merged + enriched data.
  const scoreOps: AnyBulkWriteOperation<BusinessDoc>[] = [];
  for (const doc of result.values()) {
    const { score, label } = scoreLead(doc, now);
    if (doc.leadScore !== score || doc.leadLabel !== label) {
      doc.leadScore = score;
      doc.leadLabel = label;
      scoreOps.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { leadScore: score, leadLabel: label } } } });
    }
  }
  if (scoreOps.length) await c.businesses.bulkWrite(scoreOps, { ordered: false });

  return [...result.values()].map(toBusinessDTO);
}

/**
 * Finds existing records for businesses whose provider ids we haven't seen
 * before, e.g. a place already saved from OpenStreetMap now found on Google.
 */
async function matchNearbyExisting(list: NormalizedBusiness[]): Promise<Map<number, string>> {
  const c = await collections();
  const refs = list.flatMap((b) => b.sources.map((s) => ({ provider: s.provider, providerId: s.providerId })));
  const known = await c.businesses
    .find({ "sources.providerId": { $in: refs.map((r) => r.providerId) } }, { projection: { sources: 1 } })
    .toArray();
  const knownRefs = new Set(known.flatMap((d) => d.sources.map((s) => `${s.provider}:${s.providerId}`)));
  const unknownIdx = list.map((b, i) => (b.sources.some((s) => knownRefs.has(`${s.provider}:${s.providerId}`)) ? -1 : i)).filter((i) => i >= 0);
  if (!unknownIdx.length) return new Map();

  const lats = unknownIdx.map((i) => list[i].location.coordinates[1]);
  const lons = unknownIdx.map((i) => list[i].location.coordinates[0]);
  const pad = kmToDeg(2.2);
  const [s, n] = [Math.max(-89.9, Math.min(...lats) - pad), Math.min(89.9, Math.max(...lats) + pad)];
  const padLon = pad / Math.max(0.15, Math.cos(((s + n) / 2) * (Math.PI / 180)));
  const [w, e] = [Math.max(-180, Math.min(...lons) - padLon), Math.min(180, Math.max(...lons) + padLon)];
  const docs = await c.businesses
    .find(
      { location: { $geoWithin: { $geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } } } },
      { projection: { name: 1, location: 1, phones: 1, website: 1 }, limit: 20_000 },
    )
    .toArray();
  if (!docs.length) return new Map();
  const candidates: ExistingCandidate[] = docs.map((d) => ({ id: d._id.toHexString(), name: d.name, location: d.location, phones: d.phones ?? [], website: d.website ?? null }));
  const subset = unknownIdx.map((i) => list[i]);
  const local = matchExisting(subset, candidates);
  return new Map([...local].map(([si, id]) => [unknownIdx[si], id]));
}

function isOnlyDuplicateKeyErrors(err: MongoBulkWriteError): boolean {
  const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors];
  return errors.length > 0 && errors.every((e) => e.code === 11000);
}
