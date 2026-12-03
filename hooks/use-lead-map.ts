"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import type { LeadSummary } from "@/types/lead";
import { isEnrichable } from "@/lib/enrich/client";
import { leadsApi } from "@/lib/leads/client";
import type { OutreachContext } from "@/lib/leads/context";

/**
 * Pipeline status for the businesses on screen, plus the outreach actions.
 * Lookups are batched per result set; actions update the map optimistically.
 */
export function useLeadMap(
  businesses: BusinessDTO[],
  base: Pick<OutreachContext, "me" | "team" | "templates"> | null,
): OutreachContext | null {
  const [map, setMap] = useState<Map<string, LeadSummary>>(new Map());
  const asked = useRef(new Set<string>());

  const ids = useMemo(() => businesses.filter(isEnrichable).map((b) => b.id), [businesses]);
  useEffect(() => {
    if (!base) return;
    const missing = ids.filter((id) => !asked.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => asked.current.add(id));
    let cancelled = false;
    (async () => {
      for (let i = 0; i < missing.length; i += 2000) {
        try {
          const { leads } = await leadsApi.lookup(missing.slice(i, i + 2000));
          if (cancelled) return;
          setMap((m) => {
            const next = new Map(m);
            for (const l of leads) next.set(l.businessId, l);
            return next;
          });
        } catch {
          /* status chips are a nicety: ignore lookup errors */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids, base]);

  const setLead = useCallback((l: LeadSummary) => setMap((m) => new Map(m).set(l.businessId, l)), []);

  return useMemo(() => {
    if (!base) return null;
    return {
      ...base,
      leadFor: (id) => map.get(id),
      setLead,
      logOutreach: (b, channel, template) => {
        if (!isEnrichable(b)) return;
        leadsApi
          .outreach(b.id, channel, template)
          .then(({ lead }) => setLead(lead))
          .catch((err: Error) => toast.error("Couldn't log the contact", { description: err.message }));
      },
      save: async (list) => {
        const targets = list.filter(isEnrichable);
        if (!targets.length) return void toast.error("Only saved results can go into the pipeline");
        try {
          const { created, leads } = await leadsApi.save(targets.map((b) => b.id));
          leads.forEach(setLead);
          toast.success(created ? `${created} saved to the pipeline` : "Already in the pipeline", {
            description: created && created < targets.length ? `${targets.length - created} were already there` : undefined,
          });
        } catch (err) {
          toast.error("Couldn't save", { description: (err as Error).message });
        }
      },
      optOut: async (b) => {
        try {
          const { lead } = await leadsApi.optOut(b.id);
          setLead(lead);
          toast.success(`${b.name} marked do not contact`);
        } catch (err) {
          toast.error("Couldn't mark opt-out", { description: (err as Error).message });
        }
      },
    };
  }, [base, map, setLead]);
}
