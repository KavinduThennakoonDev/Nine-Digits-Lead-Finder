import { describe, expect, it } from "vitest";
import { ObjectId, type WithId } from "mongodb";
import { DEFAULT_SETTINGS, type AuditDoc, type Finding, type ModuleResult } from "@/types/audit";
import { compareAudits } from "./compare";
import { isBotUserAgent, SLUG_RE, toPublicReport } from "./public";
import { reportText } from "./report-text";
import { SettingsInputSchema } from "./settings";

const finding = (id: string, severity: Finding["severity"] = "high", urls: string[] = []): Finding => ({
  id,
  severity,
  title: `Problem ${id}`,
  whyItMatters: "why",
  howToFix: "fix",
  affectedUrls: urls,
  evidence: null,
});
const mod = (id: ModuleResult["id"], findings: Finding[], status: ModuleResult["status"] = "warn"): ModuleResult => ({
  id,
  title: id,
  score: status === "skipped" ? null : 60,
  status,
  skippedReason: status === "skipped" ? "No key" : null,
  findings,
  raw: {},
});

function audit(over: Partial<AuditDoc> = {}): WithId<AuditDoc> {
  const now = new Date("2026-12-01T10:00:00Z");
  return {
    _id: new ObjectId(),
    businessId: new ObjectId(),
    subject: { name: "Lotus Bakehouse", category: "Bakery", categoryKey: "bakery", city: "Kandy", website: "https://lotus.example" } as unknown as AuditDoc["subject"],
    input: { url: "https://lotus.example" } as AuditDoc["input"],
    options: { competitors: true, maxPages: 25, language: "en" },
    finalUrl: "https://lotus.example/",
    domain: "lotus.example",
    status: "done",
    modules: {},
    scores: { overall: 58, categories: { performance: 42, seo: 61, mobile: 90, security: 83, accessibility: null, reviews: 70, presence: 35 } },
    grade: "D",
    flags: ["no_ssl"] as AuditDoc["flags"],
    ai: null,
    aiProvider: "groq",
    aiMeta: null,
    pastedReviews: "Nimal P: the cake was dry",
    hasScreenshots: false,
    publicSlug: "a".repeat(22),
    previousAuditId: null,
    error: null,
    createdBy: "staff@example.com",
    createdAt: now,
    updatedAt: now,
    completedAt: now,
    ...over,
  };
}

describe("before/after comparison", () => {
  it("lists fixed and new problems, ignoring info notes and wording changes", () => {
    const prev = audit({ modules: { security: mod("security", [finding("no-ssl", "critical"), finding("hsts", "low")]), onPageSeo: mod("onPageSeo", [finding("meta", "high"), finding("note", "info")]) } });
    const cur = audit({ modules: { security: mod("security", [{ ...finding("hsts", "low"), title: "HSTS reworded" }]), onPageSeo: mod("onPageSeo", [finding("meta"), finding("h1", "medium")]) } });
    const c = compareAudits(prev, cur);
    expect(c.fixed).toEqual(["Problem no-ssl"]);
    expect(c.added).toEqual(["Problem h1"]);
    expect(c).toMatchObject({ id: prev._id.toHexString(), grade: "D", overall: 58 });
  });

  it("doesn't call a section fixed when it wasn't checked this time", () => {
    const prev = audit({ modules: { performance: mod("performance", [finding("slow")]) } });
    const cur = audit({ modules: { performance: mod("performance", [], "skipped") } });
    expect(compareAudits(prev, cur)).toMatchObject({ fixed: [], added: [] });
  });
});

describe("public report", () => {
  it("leaves out everything internal", () => {
    const a = audit({
      modules: {
        security: mod("security", [finding("low-thing", "low"), finding("no-ssl", "critical", ["u1", "u2", "u3", "u4", "u5", "u6", "u7"])]),
        googleProfile: { ...mod("googleProfile", []), raw: { found: true, rating: 4.1, reviewCount: 9, mapsUri: "https://maps.example", reviews: [{ author: "Nimal P", text: "dry" }] } },
      },
    });
    const r = toPublicReport(a, null, { mobile: true, desktop: false });
    const json = JSON.stringify(r);
    for (const secret of ["staff@example.com", "Nimal", "groq", "no_ssl", a._id.toHexString(), a.businessId!.toHexString()]) expect(json).not.toContain(secret);
    expect(r.google).toEqual({ found: true, rating: 4.1, reviewCount: 9, mapsUri: "https://maps.example" });
    const sec = r.sections.find((s) => s.id === "security")!;
    expect(sec.findings.map((f) => f.severity)).toEqual(["critical", "low"]);
    expect(sec.findings[0]).toMatchObject({ pages: ["u1", "u2", "u3", "u4", "u5"], morePages: 2 });
  });

  it("accepts only full-length slugs", () => {
    expect(SLUG_RE.test("aB3_-".padEnd(22, "x"))).toBe(true);
    expect(SLUG_RE.test("short")).toBe(false);
    expect(SLUG_RE.test("$where".padEnd(22, "x"))).toBe(false);
  });

  it("doesn't count link previews and bots as the prospect opening it", () => {
    for (const ua of [null, "", "WhatsApp/2.23.20.0", "facebookexternalhit/1.1", "TelegramBot (like TwitterBot)", "Slackbot-LinkExpanding 1.0", "Mozilla/5.0 (compatible; Googlebot/2.1)", "curl/8.4.0", "Mozilla/5.0 HeadlessChrome/120"]) {
      expect(isBotUserAgent(ua), String(ua)).toBe(true);
    }
    expect(isBotUserAgent("Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")).toBe(false);
    expect(isBotUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1")).toBe(false);
  });

  it("has every label in both languages", () => {
    const en = reportText("en");
    const si = reportText("si");
    expect(Object.keys(si).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as Array<keyof typeof en>) expect(JSON.stringify(si[k]).length, k).toBeGreaterThan(2);
  });
});

describe("settings input", () => {
  it("accepts the defaults and rejects out-of-range values", () => {
    expect(SettingsInputSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(SettingsInputSchema.safeParse({ ...DEFAULT_SETTINGS, audit: { ...DEFAULT_SETTINGS.audit, bulkLimit: 50 } }).success).toBe(false);
    expect(SettingsInputSchema.safeParse({ ...DEFAULT_SETTINGS, aiLanguage: "fr" }).success).toBe(false);
  });

  it("needs at least one weight above zero", () => {
    const zero = Object.fromEntries(Object.keys(DEFAULT_SETTINGS.weights).map((k) => [k, 0]));
    expect(SettingsInputSchema.safeParse({ ...DEFAULT_SETTINGS, weights: zero }).success).toBe(false);
  });
});
