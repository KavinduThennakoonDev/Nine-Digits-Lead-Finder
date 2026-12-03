import { describe, expect, it } from "vitest";
import { scoreLead, type ScoreInput } from "./score";

const now = new Date("2026-12-01");
const base: ScoreInput = { categoryKey: "florist", phones: [], emails: [], website: null, socials: {}, websiteSignals: {}, rating: null, reviewCount: null };
const checked = { checkedAt: now, reachable: true, hasSsl: true, mobileViewport: true, hasGoogleAnalytics: true, hasGtm: true, hasFacebookPixel: true, copyrightYear: 2026 };

describe("scoreLead", () => {
  it("hot: no website but has a phone", () => {
    const r = scoreLead({ ...base, phones: ["+94112000001"] }, now);
    expect(r.label).toBe("hot");
    expect(r.score).toBeGreaterThanOrEqual(65);
  });
  it("warm: social only", () => {
    expect(scoreLead({ ...base, socials: { instagram: "https://instagram.com/x" } }, now).label).toBe("warm");
  });
  it("warm: weak website (no SSL, not mobile, old)", () => {
    const r = scoreLead({ ...base, website: "http://x.lk", websiteSignals: { ...checked, hasSsl: false, mobileViewport: false, copyrightYear: 2018 } }, now);
    expect(r.label).toBe("warm");
    expect(r.weaknesses).toContain("No SSL (not https)");
  });
  it("marketing: decent website (a missing pixel alone doesn't make it weak)", () => {
    expect(scoreLead({ ...base, website: "https://x.lk", websiteSignals: checked }, now).label).toBe("marketing");
    expect(scoreLead({ ...base, website: "https://x.lk", websiteSignals: { ...checked, hasFacebookPixel: false } }, now).label).toBe("marketing");
  });
  it("cold: no contact details, capped at 20", () => {
    const r = scoreLead({ ...base, categoryKey: "restaurant", rating: 4.9, reviewCount: 900 }, now);
    expect(r.label).toBe("cold");
    expect(r.score).toBeLessThanOrEqual(20);
  });
  it("bonuses: email, busy business, past-win category", () => {
    const plain = scoreLead({ ...base, phones: ["+94112000001"] }, now).score;
    const rich = scoreLead(
      { ...base, categoryKey: "real_estate", phones: ["+94112000001"], emails: [{ value: "a@b.lk", status: "valid_mx", source: "x" }], rating: 4.6, reviewCount: 250 },
      now,
    ).score;
    expect(rich).toBeGreaterThan(plain + 20);
    expect(rich).toBeLessThanOrEqual(100);
  });
  it("warm: email only says so (not 'social-only')", () => {
    const r = scoreLead({ ...base, emails: [{ value: "a@b.lk", status: "valid_mx", source: "x" }] }, now);
    expect(r.label).toBe("warm");
    expect(r.reasons[0]).toMatch(/^Email only/);
    expect(scoreLead({ ...base, socials: { facebook: "https://facebook.com/x" } }, now).reasons[0]).toMatch(/^Social-only/);
  });
  it("audit: a D/F grade turns a decent website into a warm lead, worth more the worse it is", () => {
    const site = { ...base, website: "https://x.lk", websiteSignals: checked, phones: ["+94112000001"] };
    expect(scoreLead(site, now).label).toBe("marketing");
    const d = scoreLead({ ...site, auditGrade: "D", auditScore: 58, auditFlags: [] }, now);
    const f = scoreLead({ ...site, auditGrade: "F", auditScore: 31, auditFlags: ["slow", "meta_missing_most"] }, now);
    expect([d.label, f.label]).toEqual(["warm", "warm"]);
    expect(d.reasons[0]).toContain("Audit grade D (58/100)");
    expect(f.score).toBeGreaterThan(d.score);
    expect(f.weaknesses).toEqual(["Very slow website", "Meta descriptions missing on most pages"]);
  });
  it("audit: problems found make it warm even with a C grade; a good grade stays marketing", () => {
    const site = { ...base, website: "https://x.lk", websiteSignals: checked };
    expect(scoreLead({ ...site, auditGrade: "C", auditFlags: ["mobile_fail"] }, now).label).toBe("warm");
    const a = scoreLead({ ...site, auditGrade: "A", auditFlags: [] }, now);
    expect(a.label).toBe("marketing");
    expect(a.reasons[0]).toContain("Audit grade A");
  });
  it("audit: doesn't repeat what enrichment already found", () => {
    const r = scoreLead({ ...base, website: "http://x.lk", websiteSignals: { ...checked, hasSsl: false }, auditGrade: "D", auditFlags: ["no_ssl", "no_gbp"] }, now);
    expect(r.weaknesses).toEqual(["No SSL (not https)", "No Google Business Profile"]);
  });
  it("audit flags are ignored for businesses without a website", () => {
    expect(scoreLead({ ...base, phones: ["+94112000001"], auditGrade: "F", auditFlags: ["no_gbp"] }, now)).toEqual(scoreLead({ ...base, phones: ["+94112000001"] }, now));
  });
});
