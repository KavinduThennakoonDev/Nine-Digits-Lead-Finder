"use client";

import { useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft, AtSign, Camera, Check, Clock, Copy, ExternalLink, Globe2, Lightbulb, Link2, Loader2, Mail, MapPin,
  KanbanSquare, MessageCircle, MessagesSquare, Phone, Plus, Scale, ShieldAlert, Sparkles, Star, X,
} from "lucide-react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import { LeadBadge, ScoreBar } from "@/components/brand/lead-badge";
import { CategoryIcon } from "@/components/brand/category-icon";
import { formatPhone } from "@/lib/phone";
import { coldEmailRule, findSocialsUrl, mailtoUrl, mapsUrl, osmUrl, telUrl, whatsappNumber, whatsappUrl } from "@/lib/outreach";
import { pitchNotes } from "@/lib/scoring/pitch";
import { PROVIDER_LABELS, type SearchProvider } from "@/lib/search/types";
import { cn } from "@/lib/utils";
import { enrichApi, isEnrichable } from "@/lib/enrich/client";
import type { ManualContact } from "@/lib/enrich/api-schemas";
import type { OutreachContext } from "@/lib/leads/context";
import type { LeadDTO } from "@/types/lead";
import { LeadPanel } from "@/components/pipeline/lead-panel";
import { StatusChip } from "@/components/pipeline/status";
import { MessageComposer } from "@/components/outreach/message-composer";
import { GradeBadge } from "@/components/audit/grade-badge";
import { AuditTab } from "@/components/audit/audit-tab";
import type { AuditRunner } from "@/hooks/use-audit-runner";

type Props = {
  business: BusinessDTO;
  onClose: () => void;
  className?: string;
  /** false when no database is configured */
  editable?: boolean;
  enriching?: boolean;
  onEnrich?: (b: BusinessDTO) => void;
  onUpdated?: (b: BusinessDTO) => void;
  /** Pipeline + outreach logging. Null/undefined when no database is configured. */
  outreach?: OutreachContext | null;
  onLead?: (l: LeadDTO) => void;
  /** Website audits. Null/undefined when no database is configured. */
  audits?: AuditRunner | null;
};

const OTHER_SOCIALS = [
  ["linkedin", "LinkedIn"],
  ["tiktok", "TikTok"],
  ["youtube", "YouTube"],
  ["x", "X / Twitter"],
] as const;

export function BusinessDrawer({ business: b, onClose, className, editable = false, enriching = false, onEnrich, onUpdated, outreach, onLead, audits }: Props) {
  const canEdit = editable && isEnrichable(b);
  const [tab, setTab] = useState<"details" | "audit">("details");
  const canAudit = Boolean(audits && canEdit);
  const liveAudit = audits?.forBusiness(b.id);
  const auditing = liveAudit && (liveAudit.status === "queued" || liveAudit.status === "running");
  const ctx = outreach && isEnrichable(b) ? outreach : null;
  const lead = ctx?.leadFor(b.id);
  const dnc = Boolean(lead?.doNotContact);
  const wa = whatsappNumber(b);
  const notes = pitchNotes(b);
  const rule = coldEmailRule(b.countryCode);
  const s = b.websiteSignals;
  const signals: Array<[string, boolean | undefined, string?]> = b.website
    ? [
        ["SSL (https)", s.hasSsl],
        ["Mobile-friendly", s.mobileViewport],
        ["Google Analytics / GTM", s.hasGoogleAnalytics || s.hasGtm ? true : s.checkedAt ? false : undefined],
        ["Facebook Pixel", s.hasFacebookPixel],
        ["Up to date", s.copyrightYear ? s.copyrightYear >= new Date().getFullYear() - 2 : undefined, s.copyrightYear ? `© ${s.copyrightYear}` : undefined],
      ]
    : [];

  return (
    <motion.aside
      initial={{ opacity: 0, x: 32 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 32 }}
      transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
      className={cn("glass-strong flex min-h-0 flex-col overflow-hidden rounded-panel", className)}
      aria-label={`Business details: ${b.name}`}
      role="dialog"
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
    >
      <header className="flex items-start gap-3 border-b border-line p-4">
        <button onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-mute hover:bg-white/5 hover:text-ink" aria-label="Back to results">
          <ArrowLeft className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-ink-mute">
            <CategoryIcon categoryKey={b.categoryKey} className="size-3.5" />
            {b.category}
          </div>
          <h2 className="mt-0.5 text-xl font-semibold leading-tight">{b.name}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <LeadBadge label={b.leadLabel} />
            {lead && <StatusChip status={lead.status} />}
            <ScoreBar score={b.leadScore} label={b.leadLabel} />
            {b.auditGrade && <GradeBadge grade={b.auditGrade} score={b.auditScore} />}
            {b.rating !== null && (
              <span className="flex items-center gap-1 text-xs text-ink-dim">
                <Star className="size-3.5 fill-amber text-amber" aria-hidden /> {b.rating}
                {b.reviewCount !== null && <span className="text-ink-mute">({b.reviewCount})</span>}
              </span>
            )}
          </div>
        </div>
        <button onClick={onClose} className="hidden size-8 place-items-center rounded-lg text-ink-mute hover:bg-white/5 hover:text-ink md:grid" aria-label="Close">
          <X className="size-4" />
        </button>
      </header>

      {canAudit && (
        <div className="flex gap-1 border-b border-line px-4" role="tablist" aria-label="Business sections">
          {(
            [
              ["details", "Details"],
              ["audit", "Audit"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn("-mb-px flex items-center gap-1.5 border-b-2 px-2 py-2 text-xs font-medium transition-colors", tab === k ? "border-signal-bright text-ink" : "border-transparent text-ink-mute hover:text-ink")}
            >
              {label}
              {k === "audit" && auditing && <Loader2 className="size-3 animate-spin text-signal-bright" aria-hidden />}
              {k === "audit" && !auditing && b.auditGrade && <GradeBadge grade={b.auditGrade} />}
            </button>
          ))}
        </div>
      )}

      {canAudit && tab === "audit" && audits ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
          <AuditTab key={b.id} business={b} runner={audits} outreach={ctx} doNotContact={dnc} />
        </div>
      ) : (
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {/* Outreach */}
        {dnc && (
          <p className="flex items-center gap-2 rounded-xl border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
            <ShieldAlert className="size-3.5 shrink-0" aria-hidden /> This business opted out. Outreach is disabled.
          </p>
        )}
        <div className="grid grid-cols-3 gap-2">
          <Outreach href={wa && !dnc ? whatsappUrl(wa) : null} icon={MessageCircle} label="WhatsApp" external tone="text-signal-bright" onClick={() => ctx?.logOutreach(b, "whatsapp")} />
          <Outreach href={b.emails[0] && !dnc ? mailtoUrl(b.emails[0].value) : null} icon={Mail} label="Email" tone="text-sky" onClick={() => ctx?.logOutreach(b, "email")} />
          <Outreach href={b.phones[0] && !dnc ? telUrl(b.phones[0]) : null} icon={Phone} label="Call" tone="text-ink" onClick={() => ctx?.logOutreach(b, "phone")} />
        </div>
        {rule && b.emails.length > 0 && (
          <p className="flex gap-2 rounded-xl border border-amber/30 bg-amber/[0.07] p-3 text-xs text-amber-bright">
            <Scale className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <strong className="font-semibold">{b.countryCode}</strong> · {rule}
            </span>
          </p>
        )}

        {ctx && (
          <Section title="Pipeline" icon={KanbanSquare}>
            <LeadPanel business={b} ctx={ctx} onLead={onLead} />
          </Section>
        )}

        {ctx && (b.phones.length > 0 || b.socials.whatsapp || b.emails.length > 0) && (
          <Section title="Message" icon={MessagesSquare}>
            <MessageComposer key={b.id} business={b} ctx={ctx} disabled={dnc} />
          </Section>
        )}

        {/* Pitch notes */}
        {notes.length > 0 && (
          <Section title="Pitch notes" icon={Lightbulb}>
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n} className="flex gap-2 text-sm text-ink-dim">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-signal-bright" aria-hidden />
                  {n}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Contacts */}
        <Section title="Contact details" icon={Phone}>
          <ul className="space-y-1.5 text-sm">
            {b.phones.map((p) => (
              <ContactLine key={p} icon={Phone} value={formatPhone(p)} copy={p} href={telUrl(p)} />
            ))}
            {b.socials.whatsapp && !b.phones.includes(b.socials.whatsapp) && (
              <ContactLine icon={MessageCircle} value={`${formatPhone(b.socials.whatsapp)} (WhatsApp)`} copy={b.socials.whatsapp} href={whatsappUrl(b.socials.whatsapp)} external />
            )}
            {b.emails.map((e) => (
              <ContactLine
                key={e.value}
                icon={Mail}
                value={e.value}
                copy={e.value}
                href={mailtoUrl(e.value)}
                badge={e.status === "valid_mx" ? "MX ✓" : e.status === "no_mx" ? "No MX" : undefined}
                badgeTone={e.status === "no_mx" ? "text-danger" : "text-signal-bright"}
              />
            ))}
            {b.website && <ContactLine icon={Globe2} value={b.website.replace(/^https?:\/\//, "")} copy={b.website} href={b.website} external />}
            {b.socials.facebook && <ContactLine icon={AtSign} value="Facebook" copy={b.socials.facebook} href={b.socials.facebook} external />}
            {b.socials.instagram && <ContactLine icon={Camera} value="Instagram" copy={b.socials.instagram} href={b.socials.instagram} external />}
            {OTHER_SOCIALS.map(([k, label]) =>
              b.socials[k] ? <ContactLine key={k} icon={Link2} value={label} copy={b.socials[k]!} href={b.socials[k]!} external /> : null,
            )}
            {!b.phones.length && !b.emails.length && !b.website && !Object.values(b.socials).some(Boolean) && (
              <li className="text-ink-mute">No contact details yet.</li>
            )}
          </ul>
          {!b.website && (
            <a
              href={findSocialsUrl(b)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-amber-bright hover:underline"
            >
              <ExternalLink className="size-3.5" aria-hidden /> Find socials on Google
            </a>
          )}
          {canEdit && <AddContact business={b} onUpdated={onUpdated} />}
        </Section>

        {/* Website signals */}
        {b.website && (
          <Section title="Website signals" icon={ShieldAlert}>
            {s.checkedAt ? (
              <ul className="grid grid-cols-2 gap-1.5">
                {s.reachable === false ? (
                  <li className="col-span-2 text-sm text-danger">Website didn&apos;t load when we checked.</li>
                ) : (
                  signals.map(([label, ok, extra]) => (
                    <li key={label} className={cn("flex items-center gap-1.5 text-xs", ok === false ? "text-amber-bright" : ok ? "text-ink-dim" : "text-ink-mute")}>
                      {ok === false ? <X className="size-3.5" aria-hidden /> : ok ? <Check className="size-3.5 text-signal-bright" aria-hidden /> : <span className="size-3.5 text-center">–</span>}
                      {ok === false ? `No ${label.toLowerCase()}` : label}
                      {extra && <span className="text-ink-mute">({extra})</span>}
                    </li>
                  ))
                )}
              </ul>
            ) : (
              <p className="text-xs text-ink-mute">Not analysed yet.</p>
            )}
          </Section>
        )}

        {canEdit && onEnrich && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/[0.02] p-3">
            <button
              type="button"
              onClick={() => onEnrich?.(b)}
              disabled={enriching}
              className="inline-flex items-center gap-1.5 rounded-lg border border-signal/40 bg-signal/10 px-3 py-1.5 text-xs font-medium text-signal-bright hover:bg-signal/20 disabled:opacity-50"
            >
              {enriching ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Sparkles className="size-3.5" aria-hidden />}
              {enriching ? "Enriching…" : b.enrichedAt ? "Enrich again" : "Enrich now"}
            </button>
            <p className="min-w-0 flex-1 text-[11px] leading-snug text-ink-mute">
              {b.enrichedAt
                ? `Last enriched ${new Date(b.enrichedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`
                : b.website
                  ? "Reads the website's home, contact and about pages for emails, phones and socials, and checks email domains."
                  : "No website: checks email domains. Use “Find socials” and add what you find."}
            </p>
          </div>
        )}

        {/* Location & meta */}
        <Section title="Location" icon={MapPin}>
          {b.address && <p className="text-sm text-ink-dim">{b.address}</p>}
          <p className="mt-1 text-xs text-ink-mute">
            {[b.city, b.country ?? b.countryCode].filter(Boolean).join(", ")} · {b.location.coordinates[1].toFixed(5)}, {b.location.coordinates[0].toFixed(5)}
          </p>
          {b.openingHours && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-dim">
              <Clock className="size-3.5" aria-hidden /> {b.openingHours}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <a href={mapsUrl(b)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-signal-bright hover:underline">
              <ExternalLink className="size-3" aria-hidden /> Google Maps
            </a>
            <a href={osmUrl(b)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-signal-bright hover:underline">
              <ExternalLink className="size-3" aria-hidden /> OpenStreetMap
            </a>
          </div>
          <p className="mt-3 text-[11px] text-ink-mute">
            Sources: {[...new Set(b.sources.map((x) => PROVIDER_LABELS[x.provider as SearchProvider] ?? x.provider))].join(", ")}
          </p>
        </Section>
      </div>
      )}
    </motion.aside>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: typeof Phone; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-mute">
        <Icon className="size-3.5" aria-hidden /> {title}
      </h3>
      {children}
    </section>
  );
}

function Outreach({
  href, icon: Icon, label, external, tone, onClick,
}: { href: string | null; icon: typeof Phone; label: string; external?: boolean; tone: string; onClick?: () => void }) {
  if (!href) {
    return (
      <span className="flex flex-col items-center gap-1 rounded-xl border border-line px-2 py-2.5 text-xs text-ink-mute opacity-50" aria-disabled>
        <Icon className="size-4" aria-hidden />
        {label}
      </span>
    );
  }
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      onClick={onClick}
      className="flex flex-col items-center gap-1 rounded-xl border border-line-strong bg-white/[0.03] px-2 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-white/[0.07]"
    >
      <Icon className={cn("size-4", tone)} aria-hidden />
      {label}
    </a>
  );
}

function ContactLine({
  icon: Icon, value, copy, href, external, badge, badgeTone,
}: { icon: typeof Phone; value: string; copy: string; href: string; external?: boolean; badge?: string; badgeTone?: string }) {
  return (
    <li className="group flex items-center gap-2">
      <Icon className="size-4 shrink-0 text-ink-mute" aria-hidden />
      <a href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} className="min-w-0 truncate text-ink hover:text-signal-bright">
        {value}
      </a>
      {badge && <span className={cn("text-[10px] font-semibold", badgeTone)}>{badge}</span>}
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(copy).then(() => toast.success("Copied"))}
        className="ml-auto rounded p-1 text-ink-mute opacity-0 transition-opacity hover:text-ink group-hover:opacity-100 focus:opacity-100"
        aria-label={`Copy ${value}`}
      >
        <Copy className="size-3.5" />
      </button>
    </li>
  );
}

const KIND_LABEL: Record<ManualContact["kind"], { label: string; placeholder: string }> = {
  email: { label: "Email", placeholder: "info@business.lk" },
  phone: { label: "Phone", placeholder: "+94 77 123 4567" },
  social: { label: "Social", placeholder: "https://facebook.com/business" },
  website: { label: "Website", placeholder: "business.lk" },
};

/** Paste a contact found by hand (e.g. from the "Find socials" search). */
function AddContact({ business, onUpdated }: { business: BusinessDTO; onUpdated?: (b: BusinessDTO) => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ManualContact["kind"]>(business.website ? "email" : "social");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 flex items-center gap-1.5 text-xs font-medium text-ink-dim hover:text-ink">
        <Plus className="size-3.5" aria-hidden /> Add a contact you found
      </button>
    );
  }
  return (
    <form
      className="mt-3 flex flex-wrap gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim() || busy) return;
        setBusy(true);
        try {
          const { business: updated } = await enrichApi.addContact(business.id, { kind, value: value.trim() });
          onUpdated?.(updated);
          toast.success(`${KIND_LABEL[kind].label} added`);
          setValue("");
          setOpen(false);
        } catch (err) {
          toast.error("Couldn't add it", { description: (err as Error).message });
        } finally {
          setBusy(false);
        }
      }}
    >
      <select
        value={kind}
        onChange={(e) => setKind(e.target.value as ManualContact["kind"])}
        aria-label="Contact type"
        className="h-8 rounded-lg border border-line bg-navy px-2 text-xs text-ink focus:border-signal/50 focus:outline-none"
      >
        {(Object.keys(KIND_LABEL) as Array<ManualContact["kind"]>).map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k].label}
          </option>
        ))}
      </select>
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={KIND_LABEL[kind].placeholder}
        aria-label={`${KIND_LABEL[kind].label} to add`}
        maxLength={300}
        className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-navy/60 px-2.5 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
      />
      <button type="submit" disabled={busy || !value.trim()} className="h-8 rounded-lg bg-signal px-3 text-xs font-semibold text-space hover:bg-signal-bright disabled:opacity-50">
        {busy ? "Adding…" : "Add"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="h-8 px-1 text-xs text-ink-mute hover:text-ink">
        Cancel
      </button>
    </form>
  );
}
