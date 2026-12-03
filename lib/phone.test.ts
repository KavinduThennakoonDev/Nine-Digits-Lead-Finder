import { describe, expect, it } from "vitest";
import { normalizePhones, toE164, whatsappDigits } from "./phone";

describe("phone normalisation", () => {
  it("normalises local numbers with the business's country", () => {
    expect(toE164("011 234 5678", "LK")).toBe("+94112345678");
    expect(toE164("077-123-4567", "LK")).toBe("+94771234567");
    expect(toE164("020 7946 0123", "GB")).toBe("+442079460123");
  });
  it("keeps international numbers and handles 00 prefix", () => {
    expect(toE164("+971 4 123 4567", "LK")).toBe("+97141234567");
    expect(toE164("0094 77 123 4567")).toBe("+94771234567");
  });
  it("rejects junk", () => {
    expect(toE164("12", "LK")).toBeNull();
    expect(toE164("call us", "LK")).toBeNull();
  });
  it("splits multi-value fields and de-duplicates", () => {
    expect(normalizePhones(["011 234 5678; +94112345678", "077 123 4567"], "LK")).toEqual(["+94112345678", "+94771234567"]);
  });
  it("formats wa.me digits", () => {
    expect(whatsappDigits("+94771234567")).toBe("94771234567");
  });
});
