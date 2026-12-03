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
});
