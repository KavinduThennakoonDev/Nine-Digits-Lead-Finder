import { describe, expect, it } from "vitest";
import type { AuditModuleId, ModuleResult } from "@/types/audit";
import { auditFlags, computeScores, gradeFor } from "./score";

const m = (id: AuditModuleId, score: number | null, findings: string[] = [], raw: Record<string, unknown> = {}): ModuleResult => ({
  id,
  title: id,
  score,
  status: score === null ? "skipped" : score >= 80 ? "pass" : score >= 50 ? "warn" : "fail",
  skippedReason: score === null ? "x" : null,
  raw,
  findings: findings.map((f) => ({ id: f, severity: "high", title: f, whyItMatters: "", howToFix: "", affectedUrls: [], evidence: null })),
});
const byId = (...list: ModuleResult[]) => Object.fromEntries(list.map((r) => [r.id, r])) as Partial<Record<AuditModuleId, ModuleResult>>;

describe("grades", () => {
  it("uses the A–F bands", () => {
    expect([90, 89, 80, 79, 65, 64, 50, 49, 0].map(gradeFor)).toEqual(["A", "B", "B", "C", "C", "D", "D", "F", "F"]);
    expect(gradeFor(null)).toBeNull();
  });
});

describe("computeScores", () => {
  const full = byId(
    m("performance", 60),
    m("onPageSeo", 80),
    m("technicalSeo", 60),
    m("brokenLinks", 100),
    m("mobile", 90),
    m("security", 100),
    m("domainTrust", 50),
    m("accessibility", 70),
    m("googleProfile", 75),
    m("reviewSites", 100),
    m("presence", 40),
    m("competitors", 0),
  );

  it("weights modules into categories and categories into the overall score", () => {
    const s = computeScores(full);
    expect(s.categories).toEqual({ performance: 60, seo: 76, mobile: 90, security: 85, accessibility: 70, reviews: 80, presence: 40 });
    // 60·20 + 76·25 + 90·10 + 85·10 + 70·10 + 80·15 + 40·10 = 7150 / 100
    expect([s.overall, s.grade, s.coverage]).toEqual([72, "C", 1]);
  });

  it("leaves out categories that weren't checked and rescales the rest", () => {
    const s = computeScores({ ...full, performance: m("performance", null), accessibility: m("accessibility", null), googleProfile: m("googleProfile", null) });
    expect([s.categories.performance, s.categories.accessibility, s.categories.reviews]).toEqual([null, null, null]); // reviewSites alone doesn't count
    expect(s.coverage).toBe(0.55);
    expect(s.overall).toBe(Math.round((76 * 25 + 90 * 10 + 85 * 10 + 40 * 10) / 55));
  });

  it("uses custom weights", () => {
    const s = computeScores(full, { weights: { performance: 0, seo: 0, mobile: 0, security: 0, accessibility: 0, reviews: 0, presence: 100 } });
    expect(s.overall).toBe(40);
  });

  it("scores website categories 0 when there is no working website", () => {
    const s = computeScores(byId(m("googleProfile", 90), m("presence", 30)), { websiteMissing: true });
    expect(s.categories).toMatchObject({ performance: 0, seo: 0, mobile: 0, security: 0, accessibility: 0, reviews: 90, presence: 30 });
    expect(s.grade).toBe("F");
    expect(s.coverage).toBe(1);
  });

  it("has no overall score when nothing was checked", () => {
    expect(computeScores({})).toMatchObject({ overall: null, grade: null, coverage: 0 });
  });
});

describe("audit flags", () => {
  it("turns findings into lead-scoring flags", () => {
    const flags = auditFlags(
      byId(
        m("security", 40, ["ssl-missing"]),
        m("mobile", 30),
        m("performance", 45),
        m("onPageSeo", 70, [], { missingMetaDescriptionPct: 60 }),
        m("brokenLinks", 90),
        m("presence", 50, ["no-analytics"]),
        m("googleProfile", 0, ["gbp-missing"]),
        m("domainTrust", 70, ["dmarc-missing"]),
      ),
    );
    expect(flags).toEqual(["no_ssl", "mobile_fail", "slow", "meta_missing_most", "no_analytics", "no_gbp", "email_auth_missing"]);
  });

  it("reports only a down site (not every website check) when the site doesn't load", () => {
    expect(auditFlags(byId(m("presence", 10, ["website-down"]), m("security", null)), true)).toEqual(["site_down"]);
    expect(auditFlags(byId(m("security", 100), m("onPageSeo", 95, [], { missingMetaDescriptionPct: 10 })))).toEqual([]);
  });
});
