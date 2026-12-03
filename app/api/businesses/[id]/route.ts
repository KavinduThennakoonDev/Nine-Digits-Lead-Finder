import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { HttpError, withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { collections } from "@/lib/db/collections";
import { toBusinessDTO } from "@/lib/db/dto";
import { ManualContactSchema } from "@/lib/enrich/api-schemas";
import { manualContactPatch } from "@/lib/enrich/manual";

async function load(id: string) {
  requireEnv("MONGODB_URI", "This needs the database.");
  if (!/^[0-9a-f]{24}$/i.test(id)) throw new HttpError(400, "Invalid business id");
  const c = await collections();
  const doc = await c.businesses.findOne({ _id: new ObjectId(id) });
  if (!doc) throw new HttpError(404, "Business not found");
  return { c, doc };
}

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/businesses/[id]">) {
  return withUser(RATE_LIMITS.read, async () => {
    const { doc } = await load((await ctx.params).id);
    return NextResponse.json({ business: toBusinessDTO(doc) });
  });
}

/** PATCH { kind: email|phone|social|website, value } → add a contact found by hand. */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/businesses/[id]">) {
  return withUser(RATE_LIMITS.write, async () => {
    const { c, doc } = await load((await ctx.params).id);
    const input = ManualContactSchema.parse(await request.json());
    const set = await manualContactPatch(doc, input);
    const updated = await c.businesses.findOneAndUpdate({ _id: doc._id }, { $set: set }, { returnDocument: "after" });
    if (!updated) throw new HttpError(404, "Business not found");
    return NextResponse.json({ business: toBusinessDTO(updated) });
  });
}
