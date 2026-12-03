import { isDbConfigured } from "@/lib/mongodb";
import { collections } from "@/lib/db/collections";
import type { ApiUsageDoc } from "@/types/misc";

export type UsageProvider = ApiUsageDoc["provider"];

export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Counts external API calls (and AI tokens) per provider per UTC day. Never throws. */
export async function recordUsage(provider: UsageProvider, count = 1, tokens = 0): Promise<void> {
  if (!isDbConfigured() || count <= 0) return;
  try {
    const c = await collections();
    await c.apiUsage.updateOne(
      { provider, date: todayUtc() },
      { $inc: { count, ...(tokens > 0 ? { tokens } : {}) }, $set: { updatedAt: new Date() } },
      { upsert: true },
    );
  } catch (err) {
    console.warn("[usage] failed to record", provider, (err as Error).message);
  }
}

export async function usageToday(provider: UsageProvider): Promise<number> {
  if (!isDbConfigured()) return 0;
  const c = await collections();
  const doc = await c.apiUsage.findOne({ provider, date: todayUtc() });
  return doc?.count ?? 0;
}

/** Sum for the current UTC month (YYYY-MM). */
export async function usageThisMonth(provider: UsageProvider, now = new Date()): Promise<number> {
  if (!isDbConfigured()) return 0;
  const c = await collections();
  const month = todayUtc(now).slice(0, 7);
  const [row] = await c.apiUsage
    .aggregate<{ total: number }>([
      { $match: { provider, date: { $regex: `^${month}` } } },
      { $group: { _id: null, total: { $sum: "$count" } } },
    ])
    .toArray();
  return row?.total ?? 0;
}

/** Daily counts for the last `days` days (oldest first), all providers. */
export async function usageHistory(days = 14, now = new Date()): Promise<Array<{ provider: UsageProvider; date: string; count: number; tokens: number }>> {
  if (!isDbConfigured()) return [];
  const c = await collections();
  const from = todayUtc(new Date(now.getTime() - (days - 1) * 86_400_000));
  const rows = await c.apiUsage.find({ date: { $gte: from } }, { projection: { _id: 0, provider: 1, date: 1, count: 1, tokens: 1 } }).sort({ date: 1 }).toArray();
  return rows.map((r) => ({ provider: r.provider, date: r.date, count: r.count, tokens: r.tokens ?? 0 }));
}
