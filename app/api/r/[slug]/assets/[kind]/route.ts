import type { NextRequest } from "next/server";
import { HttpError } from "@/lib/api";
import { withPublic } from "@/lib/public-api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { findPublicAudit } from "@/lib/audit/public";
import { getAsset } from "@/lib/audit/assets";
import type { AuditAssetKind } from "@/types/audit";

const KINDS: Record<string, AuditAssetKind> = { mobile: "screenshot-mobile", desktop: "screenshot-desktop" };

/** GET → a report screenshot (mobile | desktop), for the public page. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/r/[slug]/assets/[kind]">) {
  return withPublic(req, RATE_LIMITS.publicReport, async () => {
    requireEnv("MONGODB_URI", "Reports need the database.");
    const { slug, kind } = await ctx.params;
    const assetKind = KINDS[kind];
    const audit = assetKind ? await findPublicAudit(slug) : null;
    const asset = audit ? await getAsset(audit._id, assetKind) : null;
    if (!asset) throw new HttpError(404, "Not found");
    return new Response(new Uint8Array(asset.body), { headers: { "Content-Type": asset.mime, "Cache-Control": "public, max-age=86400, immutable", "X-Robots-Tag": "noindex" } });
  });
}
