import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, noSiteReason, result, type WeightedFinding } from "./helpers";

export const CERT_WARN_DAYS = 30;

export const security: AuditModule = {
  id: "security",
  analyze(ctx) {
    const reason = noSiteReason(ctx);
    if (reason) return skippedModule("security", reason);
    const origin = ctx.crawl!.state.origin!;
    const tls = ctx.tls;
    const headers = ctx.technical?.homepage?.headers ?? null;
    const out: WeightedFinding[] = [];
    const usesHttps = origin.startsWith("https:");

    // ── certificate ──
    if (!usesHttps && (!tls || !tls.reachable)) {
      out.push(
        finding({
          id: "ssl-missing",
          severity: "critical",
          title: "No SSL certificate",
          whyItMatters: "Without SSL the browser shows “Not secure” next to your address. Many visitors leave immediately, and anything typed into forms can be read by others.",
          howToFix: "Turn on SSL in the hosting control panel (usually free with Let's Encrypt) and redirect every page to https://.",
          affectedUrls: [origin],
        }),
      );
    } else if (tls && tls.reachable) {
      const expired = tls.daysLeft !== null && tls.daysLeft < 0;
      if (expired) {
        out.push(
          finding({
            id: "ssl-expired",
            severity: "critical",
            title: `SSL certificate expired ${Math.abs(tls.daysLeft!)} days ago`,
            whyItMatters: "Browsers show a full-page security warning, so almost every visitor turns back before seeing your site.",
            howToFix: "Renew the certificate now and turn on automatic renewal with your host.",
            evidence: `Expired ${tls.validTo?.slice(0, 10)}`,
          }),
        );
      } else if (!tls.hostnameMatch) {
        out.push(
          finding({
            id: "ssl-hostname-mismatch",
            severity: "critical",
            title: "SSL certificate is for a different address",
            whyItMatters: "The certificate doesn't cover this domain, so browsers show a security warning instead of the site.",
            howToFix: "Issue a certificate that includes this exact domain (with and without www).",
            evidence: tls.altNames.length ? `Certificate covers: ${tls.altNames.slice(0, 5).join(", ")}` : tls.error,
          }),
        );
      } else if (!tls.valid) {
        out.push(
          finding({
            id: "ssl-untrusted",
            severity: "high",
            title: "SSL certificate isn't trusted by browsers",
            whyItMatters: "Some visitors will see a security warning instead of your site.",
            howToFix: "Install a certificate from a trusted authority (Let's Encrypt is free) including its full chain.",
            evidence: tls.error,
          }),
        );
      } else if (tls.daysLeft !== null && tls.daysLeft < CERT_WARN_DAYS) {
        out.push(
          finding({
            id: "ssl-expiring",
            severity: tls.daysLeft < 7 ? "high" : "medium",
            title: `SSL certificate expires in ${tls.daysLeft} days`,
            whyItMatters: "If it isn't renewed in time, visitors will get a security warning and stop trusting the site.",
            howToFix: "Renew the certificate, or confirm automatic renewal is switched on.",
            evidence: `Valid until ${tls.validTo?.slice(0, 10)}`,
          }),
        );
      }
      if (tls.protocol && /^(SSLv|TLSv1(\.[01])?$)/.test(tls.protocol)) {
        out.push(
          finding({
            id: "tls-old-version",
            severity: "medium",
            title: `Outdated encryption (${tls.protocol})`,
            whyItMatters: "Old encryption versions have known weaknesses and modern browsers are dropping support.",
            howToFix: "Ask your host to enable TLS 1.2 and 1.3 only.",
          }),
        );
      }
    } else if (tls && !tls.reachable) {
      out.push(
        finding({
          id: "ssl-unreachable",
          severity: "high",
          title: "Couldn't check the SSL certificate",
          whyItMatters: "The secure version of the site didn't answer, so visitors using https:// may see an error.",
          howToFix: "Check that SSL is installed and port 443 is open.",
          evidence: tls.error,
        }),
      );
    }

    // ── security headers (homepage response) ──
    if (headers) {
      const h = (k: string) => headers[k] ?? "";
      if (usesHttps && !/max-age=\d+/i.test(h("strict-transport-security"))) {
        out.push(
          finding({
            id: "hsts-missing",
            severity: "low",
            title: "HSTS not enabled",
            whyItMatters: "HSTS makes browsers always use the secure version of your site, protecting visitors on public Wi-Fi.",
            howToFix: "Add the header “Strict-Transport-Security: max-age=31536000” (many hosts and Cloudflare have a switch for it).",
          }),
        );
      }
      if (!h("content-security-policy")) {
        out.push(
          finding({
            id: "csp-missing",
            severity: "low",
            title: "No Content Security Policy",
            whyItMatters: "A Content Security Policy limits which scripts can run on your site, which reduces the damage if the site is ever hacked.",
            howToFix: "Ask your developer to add a Content-Security-Policy header suited to the site (start in report-only mode).",
          }),
        );
      }
      if (!h("x-frame-options") && !/frame-ancestors/i.test(h("content-security-policy"))) {
        out.push(
          finding({
            id: "x-frame-options-missing",
            severity: "low",
            title: "Site can be embedded by other websites",
            whyItMatters: "Without frame protection, a scam site could show your pages inside its own to trick visitors (clickjacking).",
            howToFix: "Add “X-Frame-Options: SAMEORIGIN” (or a CSP frame-ancestors rule).",
          }),
        );
      }
      if (!/nosniff/i.test(h("x-content-type-options"))) {
        out.push(
          finding({
            id: "x-content-type-options-missing",
            severity: "low",
            title: "X-Content-Type-Options header missing",
            whyItMatters: "This header stops browsers from guessing file types, closing a known route for attacks.",
            howToFix: "Add “X-Content-Type-Options: nosniff”.",
          }),
        );
      }
      if (!h("referrer-policy")) {
        out.push(
          finding({
            id: "referrer-policy-missing",
            severity: "info",
            title: "No Referrer-Policy",
            whyItMatters: "A referrer policy controls how much of your page addresses are shared with other sites your visitors go to.",
            howToFix: "Add “Referrer-Policy: strict-origin-when-cross-origin”.",
          }),
        );
      }
    }

    return result("security", out, {
      https: usesHttps,
      certificate: tls
        ? { valid: tls.valid, issuer: tls.issuer, validTo: tls.validTo, daysLeft: tls.daysLeft, protocol: tls.protocol, hostnameMatch: tls.hostnameMatch, error: tls.error }
        : null,
      headers: headers
        ? Object.fromEntries(
            ["strict-transport-security", "content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy"].map((k) => [k, headers[k] ?? null]),
          )
        : null,
    });
  },
};
