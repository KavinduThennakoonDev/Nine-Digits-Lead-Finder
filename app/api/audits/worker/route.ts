import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { after, connection, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { isDbConfigured } from "@/lib/mongodb";
import { processAuditBatch } from "@/lib/audit/runner";
import { kickAuditWorker, workerOrigin } from "@/lib/audit/worker";

export const maxDuration = 60;

function authorized(header: string | null, secret: string): boolean {
  const a = Buffer.from(header ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Background audit worker. Answers at once, works the queue in `after()`, and
 * starts the next call while jobs remain, so audits finish with no page open.
 * Called by the audit routes (POST) and Vercel Cron (GET) with CRON_SECRET.
 */
async function handle(request: NextRequest) {
  await connection();
  const secret = env().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!authorized(request.headers.get("authorization"), secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isDbConfigured()) return NextResponse.json({ error: "MONGODB_URI is not set" }, { status: 503 });
  const origin = workerOrigin(request.nextUrl.origin);
  after(async () => {
    const r = await processAuditBatch({ budgetMs: 50_000 });
    if (r.processed > 0 && r.remaining > 0) await kickAuditWorker(origin);
  });
  return NextResponse.json({ accepted: true }, { status: 202 });
}

export const GET = handle;
export const POST = handle;
