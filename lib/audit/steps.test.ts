import { describe, expect, it, vi } from "vitest";
import { AUDIT_STEPS, type AuditStep, type AuditStepId } from "@/types/audit";
import { CriticalStepError, MAX_STEP_ATTEMPTS, nextGroup, runSteps, type StepHandler, type StepOutcome } from "./steps";
import { initialSteps, startOfUtcDay } from "./service";
import { CreateAuditSchema, ListAuditsSchema } from "./api-schemas";

const fresh = (competitors = true) => initialSteps({ competitors });
const set = (steps: AuditStep[], ids: AuditStepId[], status: AuditStep["status"]) => steps.forEach((s) => ids.includes(s.id) && (s.status = status));

function handlers(over: Partial<Record<AuditStepId, StepHandler<null>>> = {}) {
  const calls: AuditStepId[] = [];
  const all = Object.fromEntries(
    AUDIT_STEPS.map((id) => [
      id,
      vi.fn(async (): Promise<StepOutcome> => {
        calls.push(id);
        return over[id] ? over[id]!(null, 1) : { status: "done" };
      }),
    ]),
  ) as unknown as Record<AuditStepId, StepHandler<null>>;
  return { all, calls };
}

describe("audit step planning", () => {
  it("starts with all steps pending, competitors only when asked", () => {
    expect(fresh(false).find((s) => s.id === "competitors")?.status).toBe("skipped");
    expect(fresh(true).every((s) => s.status === "pending" && s.attempts === 0)).toBe(true);
  });

  it("runs independent steps together", () => {
    const steps = fresh();
    expect(nextGroup(steps)).toEqual(["resolve"]);
    set(steps, ["resolve", "crawl", "links"], "done");
    expect(nextGroup(steps)).toEqual(["security", "domain", "google"]);
    set(steps, ["security", "domain"], "done");
    set(steps, ["google"], "failed");
    expect(nextGroup(steps)).toEqual(["psiMobile", "psiDesktop"]);
    set(steps, ["psiMobile", "psiDesktop", "competitors", "analyse", "summary"], "done");
    expect(nextGroup(steps)).toEqual([]);
  });

  it("resumes a step left 'running' by a call that died", () => {
    const steps = fresh();
    set(steps, ["resolve"], "done");
    set(steps, ["crawl"], "running");
    expect(nextGroup(steps)).toEqual(["crawl"]);
  });
});

describe("runSteps", () => {
  it("runs everything when there's time, persisting progress along the way", async () => {
    const steps = fresh(false);
    const { all, calls } = handlers();
    const persist = vi.fn(async () => {});
    expect(await runSteps(steps, all, null, { deadline: Date.now() + 600_000, persist })).toBe("finished");
    expect(calls).toEqual(["resolve", "crawl", "links", "security", "domain", "google", "psiMobile", "psiDesktop", "analyse", "summary"]);
    expect(steps.every((s) => s.status === "done" || s.id === "competitors")).toBe(true);
    expect(persist.mock.calls.length).toBeGreaterThanOrEqual(14);
  });

  it("stops before a step that won't fit, but always does one step in a fresh call", async () => {
    let t = 0;
    const steps = fresh(false);
    set(steps, ["resolve", "crawl", "links", "security", "domain", "google"], "done");
    const { all, calls } = handlers();
    // 40 s left: PageSpeed (52 s) still starts because nothing ran yet in this call
    expect(await runSteps(steps, all, null, { deadline: 40_000, now: () => t, persist: async () => {} })).toBe("finished");
    expect(calls[0]).toBe("psiMobile");

    const s2 = fresh(false);
    t = 0;
    const h2 = handlers({
      resolve: async () => {
        t = 30_000; // resolve took long
        return { status: "done" };
      },
    });
    expect(await runSteps(s2, h2.all, null, { deadline: 40_000, now: () => t, persist: async () => {} })).toBe("more");
    expect(h2.calls).toEqual(["resolve"]); // crawl needs 15 s, only 10 s left
    expect(s2.find((s) => s.id === "crawl")?.status).toBe("pending");
  });

  it("'more' re-queues a step without using an attempt", async () => {
    const steps = fresh(false);
    let rounds = 0;
    const { all } = handlers({ crawl: async () => (++rounds < 4 ? { status: "more" } : { status: "done" }) });
    await runSteps(steps, all, null, { deadline: Date.now() + 600_000, persist: async () => {} });
    expect(rounds).toBe(4);
    expect(steps.find((s) => s.id === "crawl")).toMatchObject({ status: "done", attempts: 1 });
  });

  it("retries a throwing step, then marks it failed and carries on", async () => {
    const steps = fresh(false);
    const { all, calls } = handlers({
      domain: async () => {
        throw new Error("DNS timeout");
      },
    });
    expect(await runSteps(steps, all, null, { deadline: Date.now() + 600_000, persist: async () => {} })).toBe("finished");
    expect(calls.filter((c) => c === "domain")).toHaveLength(MAX_STEP_ATTEMPTS);
    expect(steps.find((s) => s.id === "domain")).toMatchObject({ status: "failed", error: "DNS timeout" });
    expect(steps.find((s) => s.id === "summary")?.status).toBe("done");
  });

  it("a failing critical step fails the audit", async () => {
    const steps = fresh(false);
    const { all } = handlers({
      resolve: async () => {
        throw new Error("The business was deleted");
      },
    });
    await expect(runSteps(steps, all, null, { deadline: Date.now() + 600_000, persist: async () => {} })).rejects.toBeInstanceOf(CriticalStepError);
  });

  it("keeps step notes (e.g. why PageSpeed was skipped)", async () => {
    const steps = fresh(false);
    const { all } = handlers({ psiMobile: async () => ({ status: "skipped", note: "PageSpeed isn't configured" }) });
    await runSteps(steps, all, null, { deadline: Date.now() + 600_000, persist: async () => {} });
    expect(steps.find((s) => s.id === "psiMobile")).toMatchObject({ status: "skipped", error: "PageSpeed isn't configured" });
  });
});

describe("audit API input", () => {
  it("needs a business or a URL", () => {
    expect(CreateAuditSchema.safeParse({}).success).toBe(false);
    expect(CreateAuditSchema.safeParse({ url: "shop.lk" }).success).toBe(true);
    expect(CreateAuditSchema.safeParse({ businessId: "nope" }).success).toBe(false);
    expect(CreateAuditSchema.parse({ businessId: "a".repeat(24) })).toMatchObject({ competitors: false, force: false });
  });

  it("parses list filters from the query string", () => {
    expect(ListAuditsSchema.parse({ grade: "D,F", status: "done", days: "30" })).toMatchObject({ grade: ["D", "F"], status: ["done"], days: 30, limit: 50 });
    expect(ListAuditsSchema.safeParse({ grade: "Z" }).success).toBe(false);
  });

  it("counts the daily limit from UTC midnight", () => {
    expect(startOfUtcDay(new Date("2026-12-03T22:15:00+05:30")).toISOString()).toBe("2026-12-03T00:00:00.000Z");
  });
});
