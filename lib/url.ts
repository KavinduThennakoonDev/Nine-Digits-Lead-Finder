const SOCIAL_HOSTS = ["facebook.com", "fb.com", "instagram.com", "linkedin.com", "tiktok.com", "youtube.com", "youtu.be", "x.com", "twitter.com", "wa.me", "whatsapp.com", "linktr.ee"];

/** Normalises a website value (first of a list, scheme added, http(s) only). */
export function normalizeWebsite(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let v = raw.split(/[;\s]/).find(Boolean)?.trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null; // mailto:, tel:, etc.
    v = `https://${v.replace(/^\/+/, "")}`;
  }
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".")) return null;
    u.hostname = u.hostname.toLowerCase();
    u.hash = "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

export function isSocialHost(host: string | null): boolean {
  return Boolean(host && SOCIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)));
}

/** Turns "mybakery" or "facebook.com/mybakery" into a full profile URL. */
export function socialUrl(network: "facebook" | "instagram", raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return normalizeWebsite(v);
  if (v.includes(".com/")) return normalizeWebsite(v);
  const handle = v.replace(/^@/, "");
  if (!/^[\w.\-]{2,80}$/.test(handle)) return null;
  return `https://www.${network}.com/${handle}`;
}

const EMAIL_RE = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,24}$/i;
export function isPlausibleEmail(v: string): boolean {
  return EMAIL_RE.test(v) && v.length <= 254;
}
