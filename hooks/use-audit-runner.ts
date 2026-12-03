"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import type { AuditDTO, AuditProgress } from "@/types/audit";
import { auditApi, type StartAuditOptions } from "@/lib/audit/client";

const isOpen = (p: Pick<AuditProgress, "status">) => p.status === "queued" || p.status === "running";

function progressOf(a: AuditDTO): AuditProgress {
  return { auditId: a.id, businessId: a.businessId, status: a.status, steps: a.steps ?? [], grade: a.grade, overall: a.scores?.overall ?? null, error: a.error };
}

/**
 * Starts audits and keeps them moving: while any tracked audit is open it calls
 * /api/audits/run (each call does up to ~50 s of work and returns progress),
 * hands updated businesses (new grade + lead label) to `onBusinesses`, and
 * exposes progress by audit and by business for the drawer and results list.
 */
export function useAuditRunner(onBusinesses?: (list: BusinessDTO[]) => void) {
  const [progress, setProgress] = useState<Record<string, AuditProgress>>({});
  const progressRef = useRef(progress);
  const loopRef = useRef(false);
  const onBizRef = useRef(onBusinesses);
  useEffect(() => {
    onBizRef.current = onBusinesses;
  });

  const merge = useCallback((list: AuditProgress[]) => {
    if (!list.length) return;
    const prev = progressRef.current;
    const next = { ...prev };
    for (const p of list) {
      const was = prev[p.auditId];
      next[p.auditId] = p;
      if (was && isOpen(was) && p.status === "done") toast.success("Audit finished", { description: p.grade ? `Grade ${p.grade} (${p.overall}/100)` : undefined });
      if (was && isOpen(was) && p.status === "failed") toast.error("Audit failed", { description: p.error ?? undefined });
    }
    progressRef.current = next;
    setProgress(next);
  }, []);

  const loop = useCallback(async () => {
    if (loopRef.current) return;
    loopRef.current = true;
    let idle = 0;
    try {
      for (;;) {
        const open = Object.values(progressRef.current).filter(isOpen).map((p) => p.auditId);
        if (!open.length) break;
        const r = await auditApi.run(open.slice(0, 50));
        merge(r.progress);
        if (r.businesses.length) onBizRef.current?.(r.businesses);
        idle = r.processed === 0 ? idle + 1 : 0;
        // Another worker may be running these jobs: check back shortly.
        if (r.processed === 0) await new Promise((res) => setTimeout(res, Math.min(10_000, 2_000 + idle * 1_000)));
      }
    } catch (err) {
      toast.error("Lost contact with the audit queue", { description: `${(err as Error).message} Audits keep running in the background; reopen to check.` });
    } finally {
      loopRef.current = false;
    }
  }, [merge]);

  /** Follow an audit created elsewhere (e.g. loaded in the drawer while still running). */
  const track = useCallback(
    (a: AuditDTO) => {
      merge([progressOf(a)]);
      if (isOpen(a)) void loop();
    },
    [merge, loop],
  );

  const startOne = useCallback(
    async (target: { businessId?: string; url?: string; name?: string; city?: string }, opts: StartAuditOptions = {}): Promise<AuditDTO | null> => {
      try {
        const { audit, reused } = await auditApi.create({ ...target, ...opts });
        if (reused === "cached") toast.message("Showing the audit from earlier today", { description: "Use “Re-run” to audit again." });
        if (reused === "running") toast.message("This business is already being audited");
        track(audit);
        return audit;
      } catch (err) {
        toast.error("Couldn't start the audit", { description: (err as Error).message });
        return null;
      }
    },
    [track],
  );

  const startMany = useCallback(
    async (businessIds: string[], opts: { competitors?: boolean } = {}) => {
      try {
        const r = await auditApi.bulk(businessIds, opts);
        r.audits.forEach((a) => merge([progressOf(a)]));
        if (r.audits.some(isOpen)) void loop();
        toast.success(`${r.created} audit${r.created === 1 ? "" : "s"} queued`, {
          description: [r.reused && `${r.reused} already audited recently`, r.errors.length && `${r.errors.length} couldn't start: ${r.errors[0].error}`].filter(Boolean).join(" · ") || undefined,
        });
      } catch (err) {
        toast.error("Couldn't queue the audits", { description: (err as Error).message });
      }
    },
    [merge, loop],
  );

  const forBusiness = useCallback(
    (businessId: string): AuditProgress | null => {
      let best: AuditProgress | null = null;
      for (const p of Object.values(progress)) if (p.businessId === businessId && (!best || isOpen(p))) best = p;
      return best;
    },
    [progress],
  );

  const all = Object.values(progress);
  return {
    progress,
    forBusiness,
    track,
    startOne,
    startMany,
    running: all.filter(isOpen).length,
    finished: all.filter((p) => !isOpen(p)).length,
    total: all.length,
  };
}

export type AuditRunner = ReturnType<typeof useAuditRunner>;
