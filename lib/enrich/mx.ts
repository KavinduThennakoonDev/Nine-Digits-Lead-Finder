import { Resolver } from "node:dns/promises";
import type { EmailStatus } from "@/types/business";
import { isPlausibleEmail } from "@/lib/url";

/**
 * Free email check: syntax + DNS MX lookup. No SMTP probing.
 * - valid_mx: the domain has MX records (or an implicit MX via A/AAAA, RFC 5321 §5.1)
 * - no_mx:    the domain doesn't exist or explicitly can't receive mail (null MX ".")
 * - unknown:  DNS timed out / failed
 */

type ResolverLike = Pick<Resolver, "resolveMx" | "resolve4" | "resolve6">;

const cache = new Map<string, { status: EmailStatus; at: number }>();
const TTL_MS = 6 * 60 * 60 * 1000;

function makeResolver(): ResolverLike {
  const r = new Resolver({ timeout: 3000, tries: 2 });
  return r;
}

const NOT_FOUND = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);

export async function checkDomainMx(domain: string, resolver: ResolverLike = makeResolver()): Promise<EmailStatus> {
  const d = domain.toLowerCase().replace(/\.$/, "");
  const hit = cache.get(d);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.status;
  let status: EmailStatus;
  try {
    const mx = await resolver.resolveMx(d);
    if (mx.length === 1 && (mx[0].exchange === "" || mx[0].exchange === ".")) status = "no_mx";
    else status = mx.length ? "valid_mx" : "no_mx";
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    if (code === "ENODATA") {
      // No MX: an A/AAAA record still makes it deliverable (implicit MX).
      const a = await resolver.resolve4(d).catch(() => resolver.resolve6(d).catch(() => []));
      status = a.length ? "valid_mx" : "no_mx";
    } else if (NOT_FOUND.has(code)) {
      status = "no_mx";
    } else {
      status = "unknown";
    }
  }
  if (status !== "unknown") cache.set(d, { status, at: Date.now() });
  return status;
}

export async function checkEmail(email: string, resolver?: ResolverLike): Promise<EmailStatus> {
  if (!isPlausibleEmail(email)) return "no_mx";
  return checkDomainMx(email.split("@")[1], resolver);
}
