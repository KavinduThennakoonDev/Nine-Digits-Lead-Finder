import type { AuditStep, AuditStepId } from "@/types/audit";

/**
 * Pure planning for the audit job: which steps run next, and whether there is
 * time for them in the current serverless call. Each call has ~55 s; slow
 * independent steps run in parallel so an audit needs as few calls as possible.
 */

/** Steps that don't depend on each other and run together. */
export const PARALLEL_GROUPS: AuditStepId[][] = [
  ["security", "domain", "google"],
  ["psiMobile", "psiDesktop"],
];

/** Time a step may need once started (ms). A step only starts in a call that has this much left, unless the call is fresh. */
export const STEP_ESTIMATE_MS: Record<AuditStepId, number> = {
  resolve: 3_000,
  crawl: 15_000,
  links: 15_000,
  security: 15_000,
  domain: 12_000,
  google: 20_000,
  psiMobile: 52_000,
  psiDesktop: 52_000,
  competitors: 50_000,
  analyse: 5_000,
  summary: 30_000,
};

/** A step that throws this many times is marked failed and the audit moves on (or fails, if the step is critical). */
export const MAX_STEP_ATTEMPTS = 3;
/** Without these the audit can't produce a report. */
export const CRITICAL_STEPS: AuditStepId[] = ["resolve", "analyse"];

export function nextGroup(steps: AuditStep[]): AuditStepId[] {
  const open = steps.filter((s) => s.status === "pending" || s.status === "running");
  if (!open.length) return [];
  const group = PARALLEL_GROUPS.find((g) => g.includes(open[0].id));
  return group ? open.filter((s) => group.includes(s.id)).map((s) => s.id) : [open[0].id];
}

export type StepOutcome = { status: "done" | "skipped" | "more"; note?: string | null };
export type StepHandler<C> = (ctx: C, attempt: number) => Promise<StepOutcome>;

export class CriticalStepError extends Error {
  constructor(
    public step: AuditStepId,
    message: string,
  ) {
    super(message);
    this.name = "CriticalStepError";
  }
}

/**
 * Runs step groups until all are finished or the next group doesn't fit before
 * `deadline`. "more" (crawl/link check not finished) puts the step back without
 * counting an attempt. Errors are retried up to MAX_STEP_ATTEMPTS times, then
 * the step is marked failed; a failed critical step throws CriticalStepError.
 * `persist` is called after every change so progress shows live and a crashed
 * call resumes where it stopped.
 */
export async function runSteps<C>(
  steps: AuditStep[],
  handlers: Record<AuditStepId, StepHandler<C>>,
  ctx: C,
  opts: { deadline: number; now?: () => number; persist: () => Promise<void> },
): Promise<"finished" | "more"> {
  const now = opts.now ?? Date.now;
  let worked = false;
  for (;;) {
    const group = nextGroup(steps);
    if (!group.length) return "finished";
    const need = Math.max(...group.map((id) => STEP_ESTIMATE_MS[id]));
    if (worked && opts.deadline - now() < need) return "more";
    const items = group.map((id) => steps.find((s) => s.id === id)!);
    for (const s of items) {
      s.status = "running";
      s.attempts++;
    }
    await opts.persist();
    const outcomes = await Promise.all(
      items.map(async (s): Promise<StepOutcome | { status: "error"; note: string }> => {
        try {
          return await handlers[s.id](ctx, s.attempts);
        } catch (err) {
          return { status: "error", note: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
        }
      }),
    );
    let critical: CriticalStepError | null = null;
    items.forEach((s, i) => {
      const o = outcomes[i];
      if (o.status === "more") {
        s.status = "pending";
        s.attempts--;
      } else if (o.status === "error") {
        s.error = o.note;
        if (s.attempts >= MAX_STEP_ATTEMPTS) {
          s.status = "failed";
          if (CRITICAL_STEPS.includes(s.id)) critical = new CriticalStepError(s.id, o.note);
        } else s.status = "pending";
      } else {
        s.status = o.status;
        s.error = o.note ?? null;
      }
    });
    await opts.persist();
    if (critical) throw critical;
    worked = true;
  }
}
