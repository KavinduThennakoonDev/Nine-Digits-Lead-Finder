import type { NextRequest } from "next/server";
import { ObjectId } from "mongodb";
import { withUser, HttpError } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { getAsset } from "@/lib/audit/assets";
import { assertObjectId } from "@/lib/leads/route-helpers";
import type { AuditAssetKind } from "@/types/audit";

const KINDS: AuditAssetKind[] = ["screenshot-mobile", "screenshot-desktop"];

/** GET → a stored screenshot (compressed WebP/JPEG). */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/audits/[id]/assets/[kind]">) {
  return withUser(RATE_LIMITS.read, async () => {
    requireEnv("MONGODB_URI", "Audits need the database.");
    const { id, kind } = await ctx.params;
    if (!KINDS.includes(kind as AuditAssetKind)) throw new HttpError(404, "Not found");
    const asset = await getAsset(new ObjectId(assertObjectId(id)), kind as AuditAssetKind);
    if (!asset) throw new HttpError(404, "Not found");
    return new Response(new Uint8Array(asset.body), { headers: { "Content-Type": asset.mime, "Cache-Control": "private, max-age=86400, immutable" } });
  });
}
