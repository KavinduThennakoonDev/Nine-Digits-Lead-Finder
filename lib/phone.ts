import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

/**
 * Normalises a raw phone string to E.164 (e.g. "+94112000101") using the
 * business's country as the default region. Returns null if it isn't valid.
 */
export function toE164(raw: string, countryCode?: string | null): string | null {
  const cleaned = raw.replace(/[^\d+()\-.\s]/g, " ").trim();
  if (cleaned.replace(/\D/g, "").length < 6) return null;
  const region = (countryCode?.toUpperCase() || undefined) as CountryCode | undefined;
  const parsed = parsePhoneNumberFromString(cleaned.startsWith("00") ? `+${cleaned.slice(2)}` : cleaned, region);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/** Splits multi-value OSM/phone fields ("a; b, c") and normalises each. */
export function normalizePhones(values: Array<string | null | undefined>, countryCode?: string | null): string[] {
  const out = new Set<string>();
  for (const v of values) {
    if (!v) continue;
    for (const part of v.split(/[;,/]|\s{2,}/)) {
      const e164 = toE164(part, countryCode);
      if (e164) out.add(e164);
    }
  }
  return [...out];
}

export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/** wa.me wants digits only, no "+". */
export function whatsappDigits(e164: string): string {
  return e164.replace(/\D/g, "");
}
