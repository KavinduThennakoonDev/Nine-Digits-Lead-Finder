"use client";

import { BookmarkPlus, Mail, MapPinned, MessageCircle, Phone, ScanSearch, Share2, Sparkles } from "lucide-react";
import type { BusinessDTO } from "@/types/business";
import { findSocialsUrl, mailtoUrl, mapsUrl, telUrl, whatsappNumber, whatsappUrl } from "@/lib/outreach";
import { cn } from "@/lib/utils";
import type { OutreachContext } from "@/lib/leads/context";

type Channel = "whatsapp" | "email" | "phone";
type Action = { key: string; href: string; label: string; icon: typeof Phone; external: boolean; tone?: string; channel?: Channel };

export function quickActions(b: BusinessDTO, opts: { doNotContact?: boolean } = {}): Action[] {
  const actions: Action[] = [];
  const wa = whatsappNumber(b);
  if (!opts.doNotContact) {
    if (wa) actions.push({ key: "wa", href: whatsappUrl(wa), label: "WhatsApp", icon: MessageCircle, external: true, tone: "hover:text-signal-bright", channel: "whatsapp" });
    if (b.emails[0]) actions.push({ key: "email", href: mailtoUrl(b.emails[0].value), label: "Email", icon: Mail, external: false, tone: "hover:text-sky", channel: "email" });
    if (b.phones[0]) actions.push({ key: "call", href: telUrl(b.phones[0]), label: "Call", icon: Phone, external: false, tone: "hover:text-ink", channel: "phone" });
  }
  if (!b.website && !b.socials.facebook && !b.socials.instagram) {
    actions.push({ key: "socials", href: findSocialsUrl(b), label: "Find socials", icon: Share2, external: true, tone: "hover:text-amber-bright" });
  }
  actions.push({ key: "maps", href: mapsUrl(b), label: "Open in Maps", icon: MapPinned, external: true, tone: "hover:text-ink" });
  return actions;
}

export function QuickActions({
  business, className, size = "sm", onEnrich, onAudit, outreach,
}: { business: BusinessDTO; className?: string; size?: "sm" | "md"; onEnrich?: () => void; onAudit?: () => void; outreach?: OutreachContext | null }) {
  const lead = outreach?.leadFor(business.id);
  const btn = cn("grid place-items-center rounded-lg text-ink-mute transition-colors hover:bg-white/[0.07]", size === "sm" ? "size-8" : "size-10");
  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {outreach && !lead && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void outreach.save([business]);
          }}
          title="Save to pipeline"
          aria-label={`Save ${business.name} to pipeline`}
          className={cn(btn, "hover:text-signal-bright")}
        >
          <BookmarkPlus className="size-4" aria-hidden />
        </button>
      )}
      {onEnrich && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEnrich();
          }}
          title={business.enrichedAt ? "Enrich again" : "Enrich"}
          aria-label={`Enrich ${business.name}`}
          className={cn(
            "grid place-items-center rounded-lg text-ink-mute transition-colors hover:bg-white/[0.07] hover:text-signal-bright",
            size === "sm" ? "size-8" : "size-10",
          )}
        >
          <Sparkles className="size-4" aria-hidden />
        </button>
      )}
      {onAudit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAudit();
          }}
          title={business.auditGrade ? "Audit again" : "Website audit"}
          aria-label={`Audit ${business.name}`}
          className={cn(btn, "hover:text-sky")}
        >
          <ScanSearch className="size-4" aria-hidden />
        </button>
      )}
      {quickActions(business, { doNotContact: lead?.doNotContact }).map(({ key, href, label, icon: Icon, external, tone, channel }) => (
        <a
          key={key}
          href={href}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (channel) outreach?.logOutreach(business, channel);
          }}
          title={label}
          aria-label={`${label}: ${business.name}`}
          className={cn(
            "grid place-items-center rounded-lg text-ink-mute transition-colors hover:bg-white/[0.07]",
            size === "sm" ? "size-8" : "size-10",
            tone,
          )}
        >
          <Icon className="size-4" aria-hidden />
        </a>
      ))}
    </div>
  );
}
