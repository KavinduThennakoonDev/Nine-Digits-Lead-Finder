"use client";

import { useMemo, useState } from "react";
import { Copy, Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import { fillTemplate, pickTemplate, varsFor, type TemplateDTO } from "@/lib/templates/fill";
import { mailtoUrl, whatsappNumber, whatsappUrl } from "@/lib/outreach";
import type { OutreachContext } from "@/lib/leads/context";
import { cn } from "@/lib/utils";

type Channel = "whatsapp" | "email";

/** Message preview with templates filled in; opens WhatsApp / the mail app and logs the contact. */
export function MessageComposer({ business: b, ctx, disabled }: { business: BusinessDTO; ctx: OutreachContext; disabled: boolean }) {
  const wa = whatsappNumber(b);
  const email = b.emails.find((e) => e.status !== "no_mx")?.value ?? b.emails[0]?.value ?? null;
  const [channel, setChannel] = useState<Channel>(wa || !email ? "whatsapp" : "email");
  const options = ctx.templates.filter((t) => t.channel === channel);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const template: TemplateDTO | null = options.find((t) => t.id === templateId) ?? pickTemplate(options, channel, Boolean(b.website));
  const vars = useMemo(() => varsFor(b, ctx.me.name), [b, ctx.me.name]);

  // Edits are kept per template; switching template or business starts from the template again.
  const key = `${b.id}|${template?.id ?? "none"}`;
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const filled = { subject: template?.subject ? fillTemplate(template.subject, vars) : "", body: template ? fillTemplate(template.body, vars) : "" };
  const current = edits[key] ?? filled;
  const set = (patch: Partial<typeof current>) => setEdits((e) => ({ ...e, [key]: { ...current, ...patch } }));

  const target = channel === "whatsapp" ? wa : email;
  const href = !target ? null : channel === "whatsapp" ? whatsappUrl(target, current.body) : mailtoUrl(target, current.subject, current.body);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="flex rounded-lg border border-line p-0.5" role="tablist" aria-label="Channel">
          {(["whatsapp", "email"] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={channel === c}
              onClick={() => {
                setChannel(c);
                setTemplateId(null);
              }}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium", channel === c ? "bg-white/[0.08] text-ink" : "text-ink-mute hover:text-ink")}
            >
              {c === "whatsapp" ? "WhatsApp" : "Email"}
            </button>
          ))}
        </div>
        <select
          value={template?.id ?? ""}
          onChange={(e) => setTemplateId(e.target.value)}
          aria-label="Template"
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-navy px-2 text-xs text-ink focus:border-signal/50 focus:outline-none"
        >
          {options.length === 0 && <option value="">No {channel} templates</option>}
          {options.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {channel === "email" && (
        <input
          value={current.subject}
          onChange={(e) => set({ subject: e.target.value })}
          aria-label="Email subject"
          placeholder="Subject"
          className="h-8 w-full rounded-lg border border-line bg-navy/60 px-2.5 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
        />
      )}
      <textarea
        value={current.body}
        onChange={(e) => set({ body: e.target.value })}
        aria-label="Message"
        rows={channel === "email" ? 8 : 5}
        className="w-full resize-y rounded-lg border border-line bg-navy/60 p-2.5 text-xs leading-relaxed text-ink focus:border-signal/50 focus:outline-none"
      />
      {!ctx.me.name && <p className="text-[11px] text-amber-bright">Your Google profile has no name, so {"{my_name}"} is left empty.</p>}
      <div className="flex flex-wrap gap-2">
        {href && !disabled ? (
          <a
            href={href}
            target={channel === "whatsapp" ? "_blank" : undefined}
            rel="noopener noreferrer"
            onClick={() => ctx.logOutreach(b, channel, template?.name)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-signal px-3 text-xs font-semibold text-white hover:bg-[#00b86b]"
          >
            {channel === "whatsapp" ? <MessageCircle className="size-3.5" aria-hidden /> : <Mail className="size-3.5" aria-hidden />}
            {channel === "whatsapp" ? "Open WhatsApp" : "Open email"}
          </a>
        ) : (
          <span className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-xs text-ink-mute">
            {disabled ? "Do not contact" : channel === "whatsapp" ? "No phone / WhatsApp number" : "No email address"}
          </span>
        )}
        <button
          type="button"
          onClick={() =>
            navigator.clipboard
              .writeText(channel === "email" && current.subject ? `${current.subject}\n\n${current.body}` : current.body)
              .then(() => toast.success("Message copied"))
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-xs text-ink-dim hover:text-ink"
        >
          <Copy className="size-3.5" aria-hidden /> Copy
        </button>
      </div>
    </div>
  );
}
