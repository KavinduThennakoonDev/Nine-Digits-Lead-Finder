import { skippedModule } from "@/types/audit";
import type { AuditModule } from "../context";
import { finding, result, type WeightedFinding } from "./helpers";
import { daysBetween } from "../probes/tls";

export const domainTrust: AuditModule = {
  id: "domainTrust",
  analyze(ctx) {
    if (!ctx.startUrl) return skippedModule("domainTrust", "The business has no website domain.");
    const d = ctx.domain;
    if (!d) return skippedModule("domainTrust", "Domain records weren't checked.");
    const out: WeightedFinding[] = [];

    if (d.mx === "no_mx") {
      out.push(
        finding({
          id: "no-mx",
          severity: "high",
          title: `${d.domain} can't receive email`,
          whyItMatters: "There are no mail servers for your domain, so any email sent to an address @your domain bounces, including enquiries and supplier invoices.",
          howToFix: "Set up email for the domain (Google Workspace, Zoho or your host) and add its MX records.",
        }),
      );
    }
    if (!d.spf.error) {
      if (!d.spf.records.length) {
        out.push(
          finding({
            id: "spf-missing",
            severity: d.mx === "valid_mx" ? "medium" : "low",
            title: "No SPF record (email authentication)",
            whyItMatters: "SPF tells inboxes which servers may send email for your domain. Without it your emails are more likely to land in spam, and scammers can fake emails from your address.",
            howToFix: "Add the SPF TXT record your email provider gives you (e.g. “v=spf1 include:_spf.google.com ~all”).",
          }),
        );
      } else if (d.spf.records.length > 1) {
        out.push(
          finding({
            id: "spf-multiple",
            severity: "medium",
            title: "More than one SPF record",
            whyItMatters: "Two SPF records make the check fail entirely, which hurts email delivery.",
            howToFix: "Merge them into a single SPF record.",
            evidence: d.spf.records.join("\n"),
          }),
        );
      } else if (/\s\+all\b/i.test(d.spf.records[0])) {
        out.push(
          finding({
            id: "spf-allow-all",
            severity: "high",
            title: "SPF record allows anyone to send email as you",
            whyItMatters: "“+all” means any server in the world may send email from your domain, so the record offers no protection.",
            howToFix: "Change +all to ~all (or -all) and list only your real email providers.",
            evidence: d.spf.records[0],
          }),
        );
      }
    }
    if (!d.dmarc.error) {
      if (!d.dmarc.record) {
        out.push(
          finding({
            id: "dmarc-missing",
            severity: "medium",
            title: "No DMARC record",
            whyItMatters: "DMARC protects customers from fake emails pretending to be you, and Gmail and Yahoo now expect it from businesses that send email.",
            howToFix: "Add a TXT record at _dmarc.yourdomain, starting with “v=DMARC1; p=none; rua=mailto:you@yourdomain”, then tighten to quarantine.",
          }),
        );
      } else if (d.dmarc.policy === "none") {
        out.push(
          finding({
            id: "dmarc-none",
            severity: "low",
            title: "DMARC is only monitoring (p=none)",
            whyItMatters: "Fake emails using your domain are still delivered; the record only reports them.",
            howToFix: "Once reports look clean, change the policy to p=quarantine (then p=reject).",
            evidence: d.dmarc.record,
          }),
        );
      }
    }
    if (d.rdap.expiresAt) {
      const left = daysBetween(ctx.now, new Date(d.rdap.expiresAt));
      if (left < 30) {
        out.push(
          finding({
            id: "domain-expiring",
            severity: left < 0 ? "critical" : "high",
            title: left < 0 ? "The domain registration has expired" : `The domain expires in ${left} days`,
            whyItMatters: "If the domain lapses, the website and email stop working, and someone else can buy the name.",
            howToFix: "Renew the domain now and turn on auto-renew with your registrar.",
            evidence: `Expires ${d.rdap.expiresAt.slice(0, 10)}${d.rdap.registrar ? ` (${d.rdap.registrar})` : ""}`,
          }),
        );
      } else if (left < 90) {
        out.push(
          finding({
            id: "domain-expiring-soon",
            severity: "low",
            title: `The domain expires in ${left} days`,
            whyItMatters: "Expired domains take the website and email down with them.",
            howToFix: "Check auto-renew is on with your registrar.",
            evidence: `Expires ${d.rdap.expiresAt.slice(0, 10)}`,
          }),
        );
      }
    }
    const ageDays = d.rdap.registeredAt ? daysBetween(new Date(d.rdap.registeredAt), ctx.now) : null;
    return result("domainTrust", out, {
      domain: d.domain,
      mx: d.mx,
      spf: d.spf.records[0] ?? null,
      dmarc: d.dmarc.record,
      dmarcPolicy: d.dmarc.policy,
      registeredAt: d.rdap.registeredAt,
      expiresAt: d.rdap.expiresAt,
      registrar: d.rdap.registrar,
      domainAgeYears: ageDays !== null ? Math.floor(ageDays / 365) : null,
      registrationInfo: d.rdap.available ? null : d.rdap.error,
    });
  },
};
