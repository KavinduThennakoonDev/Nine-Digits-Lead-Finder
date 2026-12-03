import tls from "node:tls";
import { assertFetchableUrl, guardedLookup } from "@/lib/security/ssrf";

export type TlsProbe = {
  host: string;
  /** false when there is no https at all (connection refused etc.) */
  reachable: boolean;
  /** chain trusted, not expired, hostname matches */
  valid: boolean;
  error: string | null;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysLeft: number | null;
  protocol: string | null;
  hostnameMatch: boolean;
  altNames: string[];
};

/** Certificate dates look like "Mar  1 12:00:00 2027 GMT". Returns null when unparseable. */
export function parseCertDate(s: string | undefined | null): Date | null {
  if (!s) return null;
  const m = s.trim().match(/^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})(?:\s+GMT)?$/);
  if (!m) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m[1]);
  if (month < 0) return null;
  return new Date(Date.UTC(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])));
}

export function daysBetween(a: Date, b: Date): number {
  return Math.floor((b.getTime() - a.getTime()) / 86_400_000);
}

function nameOf(o: unknown): string | null {
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, string | string[]>;
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return pick(r.O) ?? pick(r.CN) ?? null;
}

/**
 * Opens a TLS connection to host:443 (through the SSRF-guarded DNS lookup)
 * and reads the certificate. Never throws.
 */
export function probeTls(host: string, opts: { timeoutMs?: number; now?: Date } = {}): Promise<TlsProbe> {
  const now = opts.now ?? new Date();
  const base: TlsProbe = {
    host,
    reachable: false,
    valid: false,
    error: null,
    issuer: null,
    subject: null,
    validFrom: null,
    validTo: null,
    daysLeft: null,
    protocol: null,
    hostnameMatch: false,
    altNames: [],
  };
  try {
    assertFetchableUrl(`https://${host}/`);
  } catch (err) {
    return Promise.resolve({ ...base, error: (err as Error).message });
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: TlsProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(r);
    };
    const socket = tls.connect({ host, port: 443, servername: host, lookup: guardedLookup, rejectUnauthorized: false, timeout: opts.timeoutMs ?? 10_000 });
    const timer = setTimeout(() => done({ ...base, error: "Timed out" }), opts.timeoutMs ?? 10_000);
    socket.once("secureConnect", () => {
      const cert = socket.getPeerCertificate();
      if (!cert || !Object.keys(cert).length) return done({ ...base, reachable: true, error: "No certificate presented" });
      const to = parseCertDate(cert.valid_to);
      const identityError = tls.checkServerIdentity(host, cert);
      const authError = socket.authorizationError ? String(socket.authorizationError) : null;
      done({
        ...base,
        reachable: true,
        valid: socket.authorized && !identityError && (!to || to > now),
        error: authError ?? (identityError ? identityError.message : null),
        issuer: nameOf(cert.issuer),
        subject: nameOf(cert.subject),
        validFrom: parseCertDate(cert.valid_from)?.toISOString() ?? null,
        validTo: to?.toISOString() ?? null,
        daysLeft: to ? daysBetween(now, to) : null,
        protocol: socket.getProtocol(),
        hostnameMatch: !identityError,
        altNames: (cert.subjectaltname ?? "").split(",").map((s) => s.trim().replace(/^DNS:/, "")).filter(Boolean).slice(0, 20),
      });
    });
    socket.once("error", (err) => done({ ...base, error: (err as Error).message }));
    socket.once("timeout", () => done({ ...base, error: "Timed out" }));
  });
}
