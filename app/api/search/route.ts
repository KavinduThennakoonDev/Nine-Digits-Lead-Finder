import type { NextRequest } from "next/server";
import { withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { SearchRequestSchema } from "@/lib/search/types";
import { runSearch } from "@/lib/search/service";

// Overpass retries + tiled searches can take a while; results stream as they arrive.
export const maxDuration = 60;

/** POST a search → NDJSON stream of SearchEvent lines. */
export async function POST(request: NextRequest) {
  return withUser(RATE_LIMITS.search, async () => {
    const body = SearchRequestSchema.parse(await request.json());
    const encoder = new TextEncoder();
    const ctrl = new AbortController();
    request.signal.addEventListener("abort", () => ctrl.abort(), { once: true });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const ev of runSearch(body, ctrl.signal)) {
            controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
          }
        } catch (err) {
          if (!ctrl.signal.aborted) {
            const message = err instanceof Error ? err.message : "Search failed";
            controller.enqueue(encoder.encode(`${JSON.stringify({ type: "error", message })}\n`));
          }
        } finally {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      },
      cancel() {
        ctrl.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    });
  });
}
