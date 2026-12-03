"use client";

import { useEffect, useState } from "react";
import { ClipboardPaste, Copy, Download, ExternalLink, Eye, Loader2, MessageCircle, RefreshCw, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import type { AuditDTO, AuditLanguage } from "@/types/audit";
import { auditApi, reportUrl, type StartAuditOptions } from "@/lib/audit/client";
import { whatsappNumber, whatsappUrl } from "@/lib/outreach";
import type { AuditRunner } from "@/hooks/use-audit-runner";
import type { OutreachContext } from "@/lib/leads/context";
import { cn } from "@/lib/utils";
import { AuditProgressView } from "./audit-progress";
import { AuditReport } from "./audit-report";

type Props = { business: BusinessDTO; runner: AuditRunner; outreach?: OutreachContext | null; doNotContact?: boolean };

/** Drawer "Audit" tab: run an audit, follow it live, and share the result. Render with key={business.id}. */
export function AuditTab({ business: b, runner, outreach, doNotContact }: Props) {
  const [audit, setAudit] = useState<AuditDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const live = runner.forBusiness(b.id);
  const { track } = runner;

  useEffect(() => {
    // Remounted per business (key={business.id}), so state starts fresh.
    let cancelled = false;
    auditApi
      .latestFor(b.id)
      .then(({ audit: a }) => {
        if (cancelled) return;
        setAudit(a);
        if (a && (a.status === "queued" || a.status === "running")) track(a);
      })
      .catch((err: Error) => !cancelled && toast.error("Couldn't load the audit", { description: err.message }))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [b.id, track]);

  // When the live audit finishes, load its full result.
  const liveId = live?.auditId;
  const liveStatus = live?.status;
  useEffect(() => {
    if (!liveId || (liveStatus !== "done" && liveStatus !== "failed")) return;
    let cancelled = false;
    auditApi.get(liveId).then(({ audit: a }) => !cancelled && setAudit(a)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [liveId, liveStatus]);

  const running = live && (live.status === "queued" || live.status === "running") ? live : null;

  async function start(opts: StartAuditOptions) {
    const a = await runner.startOne({ businessId: b.id }, opts);
    if (a && a.status === "done") setAudit((await auditApi.get(a.id)).audit);
  }

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-ink-mute">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading audit…
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {running ? (
        <AuditProgressView progress={running} />
      ) : audit && audit.status === "done" ? (
        <AuditReport audit={audit} compact actions={<AuditActions audit={audit} business={b} outreach={outreach} doNotContact={doNotContact} />} />
      ) : (
        audit?.status === "failed" && <p className="rounded-xl border border-danger/35 bg-danger/10 p-3 text-xs text-danger">The last audit failed: {audit.error ?? "unknown error"}</p>
      )}
      {!running && <StartAudit hasAudit={audit?.status === "done"} hasWebsite={Boolean(b.website)} onStart={start} />}
    </div>
  );
}

export function AuditActions({ audit, business, outreach, doNotContact }: { audit: AuditDTO; business?: BusinessDTO | null; outreach?: OutreachContext | null; doNotContact?: boolean }) {
  const link = reportUrl(audit.publicSlug);
  const wa = business ? whatsappNumber(business) : null;
  const text = `${audit.ai?.whatsappIntro ?? "Here's a free check of your website and Google presence:"} ${link}`;
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Report link copied"))}
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-ink hover:bg-white/[0.07]"
      >
        <Copy className="size-3.5" aria-hidden /> Copy report link
      </button>
      {wa && !doNotContact ? (
        <a
          href={whatsappUrl(wa, text)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => business && outreach?.logOutreach(business, "whatsapp")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-signal/40 bg-signal/10 px-3 py-1.5 text-xs font-medium text-signal-bright hover:bg-signal/20"
        >
          <MessageCircle className="size-3.5" aria-hidden /> Send on WhatsApp
        </a>
      ) : (
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Message + link copied"))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-ink hover:bg-white/[0.07]"
          title={doNotContact ? "This business opted out" : "No WhatsApp number: copy the message instead"}
          disabled={doNotContact}
        >
          <MessageCircle className="size-3.5" aria-hidden /> Copy message
        </button>
      )}
      <a
        href={`/api/r/${audit.publicSlug}/pdf`}
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-ink hover:bg-white/[0.07]"
      >
        <Download className="size-3.5" aria-hidden /> PDF
      </a>
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-ink hover:bg-white/[0.07]"
        title="Opens the page the business sees. Your own visits aren't counted while you're signed in."
      >
        <ExternalLink className="size-3.5" aria-hidden /> View report
      </a>
      <p className="w-full text-[11px] text-ink-mute">
        {audit.viewCount > 0 ? (
          <span className="inline-flex items-center gap-1 text-signal-bright">
            <Eye className="size-3" aria-hidden /> Opened {audit.viewCount === 1 ? "once" : `${audit.viewCount} times`}
            {audit.lastViewedAt && <>, last {new Date(audit.lastViewedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</>}
          </span>
        ) : (
          "Not opened by the business yet"
        )}
      </p>
    </div>
  );
}

function StartAudit({ hasAudit, hasWebsite, onStart }: { hasAudit: boolean; hasWebsite: boolean; onStart: (o: StartAuditOptions) => Promise<void> }) {
  const [competitors, setCompetitors] = useState(false);
  const [language, setLanguage] = useState<AuditLanguage | "">("");
  const [reviews, setReviews] = useState("");
  const [showReviews, setShowReviews] = useState(false);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    try {
      await onStart({ competitors, language: language || undefined, pastedReviews: reviews.trim() || null, force: hasAudit });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("space-y-3 rounded-xl border border-line p-3", hasAudit ? "bg-transparent" : "bg-white/[0.02]")}>
      {!hasAudit && (
        <p className="text-xs leading-relaxed text-ink-dim">
          {hasWebsite
            ? "Checks speed, mobile, SEO, broken links, SSL, accessibility, the Google listing, reviews, online presence and email setup, then writes a summary you can send."
            : "No website: checks the Google listing, reviews, social presence and email setup. A missing website is the main finding."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-dim">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={competitors} onChange={(e) => setCompetitors(e.target.checked)} className="size-3.5 accent-[#00a862]" />
          Compare with 3 nearby competitors
        </label>
        <label className="flex items-center gap-1.5">
          Summary language
          <select value={language} onChange={(e) => setLanguage(e.target.value as AuditLanguage | "")} className="h-7 rounded-md border border-line bg-navy px-1.5 text-xs text-ink">
            <option value="">Default</option>
            <option value="en">English</option>
            <option value="si">සිංහල</option>
          </select>
        </label>
        <button type="button" onClick={() => setShowReviews((s) => !s)} className="inline-flex items-center gap-1 text-ink-mute hover:text-ink" aria-expanded={showReviews}>
          <ClipboardPaste className="size-3.5" aria-hidden /> Paste reviews
        </button>
      </div>
      {showReviews && (
        <textarea
          value={reviews}
          onChange={(e) => setReviews(e.target.value)}
          rows={4}
          maxLength={20_000}
          placeholder="Paste reviews from Facebook, Tripadvisor… (one per line, or a CSV export). Leave out reviewer names."
          className="w-full rounded-lg border border-line bg-navy/60 p-2 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
        />
      )}
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg bg-signal px-3 py-1.5 text-xs font-semibold text-space hover:bg-signal-bright disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : hasAudit ? <RefreshCw className="size-3.5" aria-hidden /> : <ScanSearch className="size-3.5" aria-hidden />}
        {hasAudit ? "Re-run audit" : "Run audit"}
      </button>
      {competitors && <p className="text-[11px] text-ink-mute">Competitors may use 1 Google search if fewer than 3 are already saved nearby.</p>}
    </div>
  );
}
