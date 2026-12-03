import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { photonSearch } from "@/lib/geocode";
import { parseLatLon } from "@/lib/geo";

const Query = z.object({ q: z.string().trim().min(2).max(200) });

export async function GET(request: NextRequest) {
  return withUser(RATE_LIMITS.autocomplete, async () => {
    const { q } = Query.parse({ q: request.nextUrl.searchParams.get("q") ?? "" });
    if (parseLatLon(q)) return NextResponse.json({ places: [] }); // client handles raw coordinates
    try {
      const places = await photonSearch(q, request.signal);
      return NextResponse.json({ places }, { headers: { "Cache-Control": "private, max-age=300" } });
    } catch (err) {
      // Autocomplete is best-effort: the client falls back to its offline list.
      console.warn("[autocomplete]", (err as Error).message);
      return NextResponse.json({ places: [] });
    }
  });
}
