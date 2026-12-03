import { whatsappDigits } from "@/lib/phone";
import type { BusinessDTO } from "@/types/business";

export function whatsappNumber(b: Pick<BusinessDTO, "socials" | "phones">): string | null {
  return b.socials.whatsapp ?? b.phones[0] ?? null;
}

export function whatsappUrl(e164: string, text?: string): string {
  return `https://wa.me/${whatsappDigits(e164)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export function mailtoUrl(email: string, subject?: string, body?: string): string {
  const params = new URLSearchParams();
  if (subject) params.set("subject", subject);
  if (body) params.set("body", body);
  const q = params.toString().replace(/\+/g, "%20");
  return `mailto:${email}${q ? `?${q}` : ""}`;
}

export function telUrl(e164: string): string {
  return `tel:${e164}`;
}

export function mapsUrl(b: Pick<BusinessDTO, "googleMapsUri" | "location" | "name">): string {
  if (b.googleMapsUri) return b.googleMapsUri;
  const [lon, lat] = b.location.coordinates;
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

export function osmUrl(b: Pick<BusinessDTO, "location" | "sources">): string {
  const osm = b.sources.find((s) => s.provider === "osm");
  if (osm) return `https://www.openstreetmap.org/${osm.providerId}`;
  const [lon, lat] = b.location.coordinates;
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
}

/** Google search to find a business's social profiles manually (no scraping). */
export function findSocialsUrl(b: Pick<BusinessDTO, "name" | "city">): string {
  const q = `"${b.name}"${b.city ? ` ${b.city}` : ""} facebook OR instagram`;
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/** Countries with strict cold-email rules, shown next to the email action. */
const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO"];
export function coldEmailRule(countryCode: string | null): string | null {
  if (!countryCode) return null;
  const cc = countryCode.toUpperCase();
  if (cc === "GB") return "UK: GDPR + PECR apply — B2B cold email needs a clear opt-out and a legitimate interest.";
  if (EU.includes(cc)) return "EU/EEA: GDPR + ePrivacy apply — be careful with unsolicited email.";
  if (cc === "CA") return "Canada: CASL — cold email generally needs consent (implied consent rules are narrow).";
  if (cc === "AU") return "Australia: Spam Act — needs consent (inferred consent is limited) and an unsubscribe.";
  if (cc === "US") return "US: CAN-SPAM — include your address and an opt-out, honour opt-outs quickly.";
  return null;
}
