import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { isDbConfigured } from "@/lib/mongodb";
import { parseObjectIds } from "@/lib/enrich/queue";
import { getLeadByBusiness, leadsForBusinesses } from "@/lib/leads/service";

const Body = z.object({ ids: z.array(z.string()).max(5000), full: z.string().optional() });

/** POST { ids, full? } → pipeline status for search results (+ the full lead for `full`). */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.read, async () => {
    if (!isDbConfigured()) return NextResponse.json({ leads: [], lead: null });
    const { ids, full } = Body.parse(await request.json());
    const [fullId] = full ? parseObjectIds([full]) : [];
    const [leads, lead] = await Promise.all([leadsForBusinesses(parseObjectIds(ids)), fullId ? getLeadByBusiness(fullId) : null]);
    return NextResponse.json({ leads, lead });
  });
}
