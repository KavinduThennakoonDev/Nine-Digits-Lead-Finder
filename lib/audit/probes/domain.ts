import { Resolver } from "node:dns/promises";
import { fetchWithTimeout } from "@/lib/http";
import { checkDomainMx } from "@/lib/enrich/mx";
import type { EmailStatus } from "@/types/business";

/**
 * Domain & email trust: MX (reusing the enrichment check), SPF and DMARC from
 * DNS, and registration/expiry dates from RDAP (the modern, free WHOIS). Some
 * registries (.lk among them) don't offer RDAP: then dates are "not available".
 */

export type DomainProbe = {
  domain: string;
  mx: EmailStatus;
  spf: { records: string[]; error: string | null };
  dmarc: { record: string | null; policy: string | null; error: string | null };
  rdap: { available: boolean; registeredAt: string | null; expiresAt: string | null; registrar: string | null; error: string | null };
};

/** rdap.org rejects the default "node" user agent. Generic on purpose (no contact details). */
const RDAP_USER_AGENT = "NineDigitsLeadFinder/1.0 (website audit)";

type TxtResolver = Pick<Resolver, "resolveTxt">;

/** Second-level suffixes where the registrable domain has three labels (shop.co.uk, shop.com.lk). */
const TWO_LEVEL = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "com.sg", "edu.sg", "com.my", "co.in", "com.lk", "org.lk", "edu.lk", "gov.lk", "net.lk", "ac.lk",
  "com.pk", "com.bd", "co.za", "com.br", "com.mx", "co.jp", "com.cn", "com.hk", "ae.org", "co.ae", "com.sa", "com.qa", "com.tr", "co.id", "com.ph", "com.vn", "co.th",
]);

export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const last2 = parts.slice(-2).join(".");
  return TWO_LEVEL.has(last2) ? parts.slice(-3).join(".") : last2;
}

export function parseSpf(txt: string[][]): string[] {
  return txt.map((chunks) => chunks.join("")).filter((r) => /^v=spf1(\s|$)/i.test(r.trim()));
}

export function parseDmarc(txt: string[][]): { record: string | null; policy: string | null } {
  const record = txt.map((c) => c.join("")).find((r) => /^v=DMARC1/i.test(r.trim())) ?? null;
  const policy = record?.match(/(?:^|;)\s*p\s*=\s*([a-z]+)/i)?.[1]?.toLowerCase() ?? null;
  return { record, policy };
}

type RdapEvent = { eventAction?: string; eventDate?: string };
type RdapEntity = { roles?: string[]; vcardArray?: [string, Array<[string, unknown, string, unknown]>] };

export function parseRdap(json: unknown): Pick<DomainProbe["rdap"], "registeredAt" | "expiresAt" | "registrar"> {
  const o = (json ?? {}) as { events?: RdapEvent[]; entities?: RdapEntity[] };
  const date = (action: string) => o.events?.find((e) => e.eventAction === action)?.eventDate ?? null;
  const reg = o.entities?.find((e) => e.roles?.includes("registrar"));
  const fn = reg?.vcardArray?.[1]?.find((p) => p[0] === "fn")?.[3];
  return { registeredAt: date("registration"), expiresAt: date("expiration"), registrar: typeof fn === "string" ? fn : null };
}

export async function probeDomain(host: string, opts: { resolver?: TxtResolver; fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<DomainProbe> {
  const domain = registrableDomain(host);
  const resolver = opts.resolver ?? new Resolver({ timeout: 3000, tries: 2 });
  const out: DomainProbe = {
    domain,
    mx: "unknown",
    spf: { records: [], error: null },
    dmarc: { record: null, policy: null, error: null },
    rdap: { available: false, registeredAt: null, expiresAt: null, registrar: null, error: null },
  };
  const notFound = (e: unknown) => ["ENODATA", "ENOTFOUND", "NXDOMAIN"].includes((e as NodeJS.ErrnoException).code ?? "");

  await Promise.all([
    checkDomainMx(domain).then((s) => (out.mx = s)).catch(() => undefined),
    resolver
      .resolveTxt(domain)
      .then((t) => (out.spf.records = parseSpf(t)))
      .catch((e) => (out.spf.error = notFound(e) ? null : (e as Error).message)),
    resolver
      .resolveTxt(`_dmarc.${domain}`)
      .then((t) => Object.assign(out.dmarc, parseDmarc(t)))
      .catch((e) => (out.dmarc.error = notFound(e) ? null : (e as Error).message)),
    (async () => {
      try {
        const res = await fetchWithTimeout(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { signal: opts.signal, timeoutMs: 8000, headers: { Accept: "application/rdap+json, application/json", "User-Agent": RDAP_USER_AGENT } }, opts.fetch);
        if (res.status === 404) {
          out.rdap.error = `Registration dates aren't published for .${domain.split(".").slice(1).join(".")} domains`;
          return;
        }
        if (!res.ok) {
          out.rdap.error = `RDAP HTTP ${res.status}`;
          return;
        }
        Object.assign(out.rdap, parseRdap(await res.json()), { available: true });
      } catch (err) {
        out.rdap.error = (err as Error).message;
      }
    })(),
  ]);
  return out;
}
