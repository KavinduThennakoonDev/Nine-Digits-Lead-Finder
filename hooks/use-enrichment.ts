"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import { enrichApi, isEnrichable, type JobCounts } from "@/lib/enrich/client";

export type EnrichmentState = { running: boolean; ids: string[]; counts: JobCounts | null };

const MAX_PER_RUN = 200;

/**
 * Drives enrichment from the browser: queue the jobs, then keep calling the
 * batch endpoint (each call processes a few sites and returns progress) until
 * nothing is pending. Updated businesses are handed to `onUpdate` as they land.
 */
export function useEnrichment(onUpdate: (list: BusinessDTO[]) => void) {
  const [state, setState] = useState<EnrichmentState>({ running: false, ids: [], counts: null });
  const stopRef = useRef(false);
  const runningRef = useRef(false);

  const start = useCallback(
    async (list: BusinessDTO[]) => {
      if (runningRef.current) {
        toast.message("Enrichment is already running");
        return;
      }
      const ids = list.filter(isEnrichable).map((b) => b.id).slice(0, MAX_PER_RUN);
      if (!ids.length) {
        toast.error("Nothing to enrich", { description: "Only saved results can be enriched (the database must be configured)." });
        return;
      }
      runningRef.current = true;
      stopRef.current = false;
      setState({ running: true, ids, counts: null });
      try {
        const q = await enrichApi.enqueue(ids);
        setState((s) => ({ ...s, counts: q.status }));
        let last = q.status;
        let idle = 0;
        while (!stopRef.current) {
          const r = await enrichApi.run(ids);
          if (r.updated.length) onUpdate(r.updated);
          last = r.status;
          setState((s) => ({ ...s, counts: r.status }));
          if (r.status.pending + r.status.running === 0) break;
          // Another worker (e.g. cron) may hold the remaining jobs: back off briefly.
          idle = r.processed === 0 ? idle + 1 : 0;
          if (idle >= 20) throw new Error("Enrichment stalled. Try again later.");
          if (r.processed === 0) await new Promise((res) => setTimeout(res, 3000));
        }
        if (!stopRef.current) {
          toast.success("Enrichment finished", { description: `${last.done} done${last.failed ? `, ${last.failed} failed` : ""}` });
        }
      } catch (err) {
        toast.error("Enrichment stopped", { description: (err as Error).message });
      } finally {
        runningRef.current = false;
        setState((s) => ({ ...s, running: false }));
      }
    },
    [onUpdate],
  );

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);

  return { state, start, stop };
}
