import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { connection, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { isDbConfigured } from "@/lib/mongodb";
import { enqueueUnenriched, processEnrichmentBatch } from "@/lib/enrich/queue";

export const maxDuration = 60;

function authorized(header: string | null, secret: string): boolean {
  const a = Buffer.from(header ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Vercel Cron (see vercel.json) calls this with `Authorization: Bearer $CRON_SECRET`.
 * Queues up to 25 saved-but-never-enriched businesses, then works the queue.
 */
export async function GET(request: NextRequest) {
  await connection(); // never prerender
  const secret = env().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!authorized(request.headers.get("authorization"), secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isDbConfigured()) return NextResponse.json({ error: "MONGODB_URI is not set" }, { status: 503 });

  const queued = await enqueueUnenriched(25);
  const { processed } = await processEnrichmentBatch({ maxJobs: 15, budgetMs: 50_000 });
  return NextResponse.json({ queued, processed });
}
