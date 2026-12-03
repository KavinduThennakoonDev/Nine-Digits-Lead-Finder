"use client";

import { useMemo, useRef, useState } from "react";
import { Mail, MessageCircle, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { PreviewBusiness } from "@/lib/templates/service";
import { TEMPLATE_PLACEHOLDERS, TemplateInputSchema, type TemplateInput } from "@/types/misc";
import { fillTemplate, varsFor, type TemplateDTO } from "@/lib/templates/fill";
import { templatesApi } from "@/lib/leads/client";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type Draft = TemplateInput & { id: string | null };

const EMPTY: Draft = { id: null, name: "New template", channel: "whatsapp", variant: "no_website", subject: null, body: "Hi {business} team! I'm {my_name} from {company}. " };
const VARIANT_LABEL = { no_website: "No website", has_website: "Has website" } as const;
const PLACEHOLDER_HELP: Record<(typeof TEMPLATE_PLACEHOLDERS)[number], string> = {
  "{business}": "Business name",
  "{category}": "Category, e.g. “cafés”",
  "{city}": "City",
  "{my_name}": "Your name (from your Google account)",
  "{company}": "Nine Digits",
};

const toDraft = (t: TemplateDTO): Draft => ({ id: t.id, name: t.name, channel: t.channel, variant: t.variant, subject: t.subject, body: t.body });
const same = (a: Draft, b: Draft) => a.name === b.name && a.channel === b.channel && a.variant === b.variant && (a.subject ?? "") === (b.subject ?? "") && a.body === b.body;

export function TemplateEditor({ initial, samples, myName }: { initial: TemplateDTO[]; samples: PreviewBusiness[]; myName: string | null }) {
  const [templates, setTemplates] = useState(initial);
  const [selectedId, setSelectedId] = useState<string | null>(initial[0]?.id ?? null);
  const [draft, setDraft] = useState<Draft>(initial[0] ? toDraft(initial[0]) : EMPTY);
  const [sampleIdx, setSampleIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const lastFocus = useRef<"body" | "subject">("body");

  const saved = templates.find((t) => t.id === draft.id);
  const dirty = saved ? !same(draft, toDraft(saved)) : true;
  const sample = samples[sampleIdx] ?? samples[0];
  // With no saved businesses yet, the preview shows the fallbacks ("your business", "your area").
  const vars = useMemo(() => varsFor(sample ?? { name: "", category: "", city: null }, myName), [sample, myName]);
  const preview = { subject: draft.subject ? fillTemplate(draft.subject, vars) : "", body: fillTemplate(draft.body, vars) };
  const unknown = [...new Set([...(draft.body + (draft.subject ?? "")).matchAll(/\{[a-z_]+\}/gi)].map((m) => m[0]))].filter(
    (p) => !(TEMPLATE_PLACEHOLDERS as readonly string[]).includes(p),
  );

  function select(t: TemplateDTO | null) {
    if (dirty && saved && !confirm("Discard unsaved changes?")) return;
    setSelectedId(t?.id ?? null);
    setDraft(t ? toDraft(t) : EMPTY);
  }

  function insert(token: string) {
    const target = lastFocus.current === "subject" && draft.channel === "email" ? subjectRef.current : bodyRef.current;
    const key = target === subjectRef.current ? "subject" : "body";
    const value = (key === "subject" ? draft.subject : draft.body) ?? "";
    const start = target?.selectionStart ?? value.length;
    const end = target?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    setDraft((d) => ({ ...d, [key]: next }));
    requestAnimationFrame(() => {
      target?.focus();
      target?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function save() {
    const parsed = TemplateInputSchema.safeParse({ ...draft, subject: draft.channel === "email" ? draft.subject : null });
    if (!parsed.success) return void toast.error(parsed.error.issues[0]?.message ?? "Check the template");
    setSaving(true);
    try {
      const { template } = draft.id ? await templatesApi.update(draft.id, parsed.data) : await templatesApi.create(parsed.data);
      setTemplates((list) => (draft.id ? list.map((t) => (t.id === template.id ? template : t)) : [...list, template]));
      setSelectedId(template.id);
      setDraft(toDraft(template));
      toast.success("Template saved");
    } catch (err) {
      toast.error("Couldn't save", { description: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft.id || !confirm(`Delete “${draft.name}”?`)) return;
    try {
      await templatesApi.remove(draft.id);
      const rest = templates.filter((t) => t.id !== draft.id);
      setTemplates(rest);
      setSelectedId(rest[0]?.id ?? null);
      setDraft(rest[0] ? toDraft(rest[0]) : EMPTY);
      toast.success("Template deleted");
    } catch (err) {
      toast.error("Couldn't delete", { description: (err as Error).message });
    }
  }

  const field = "w-full rounded-lg border border-line bg-navy/60 px-3 text-sm text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none";

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
      {/* List */}
      <Panel className="h-fit p-2">
        {(["whatsapp", "email"] as const).map((ch) => (
          <div key={ch} className="mb-2">
            <p className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-mute">
              {ch === "whatsapp" ? <MessageCircle className="size-3.5" aria-hidden /> : <Mail className="size-3.5" aria-hidden />}
              {ch === "whatsapp" ? "WhatsApp" : "Email"}
            </p>
            {templates
              .filter((t) => t.channel === ch)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => select(t)}
                  aria-current={selectedId === t.id ? "true" : undefined}
                  className={cn(
                    "flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition-colors",
                    selectedId === t.id ? "bg-white/[0.08]" : "hover:bg-white/[0.04]",
                  )}
                >
                  <span className="truncate text-sm font-medium">{t.name}</span>
                  <span className="text-[11px] text-ink-mute">{VARIANT_LABEL[t.variant]}</span>
                </button>
              ))}
          </div>
        ))}
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => select(null)}>
          <Plus /> New template
        </Button>
      </Panel>

      {/* Editor + preview */}
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-ink-mute">Name</span>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} className={cn(field, "h-9")} />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-ink-mute">Channel</span>
              <select
                value={draft.channel}
                onChange={(e) => setDraft({ ...draft, channel: e.target.value as Draft["channel"], subject: e.target.value === "email" ? (draft.subject ?? "") : null })}
                className={cn(field, "h-9 bg-navy")}
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-ink-mute">For</span>
              <select value={draft.variant} onChange={(e) => setDraft({ ...draft, variant: e.target.value as Draft["variant"] })} className={cn(field, "h-9 bg-navy")}>
                <option value="no_website">No website</option>
                <option value="has_website">Has website</option>
              </select>
            </label>
          </div>

          {draft.channel === "email" && (
            <label className="block space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-ink-mute">Subject</span>
              <input
                ref={subjectRef}
                value={draft.subject ?? ""}
                onFocus={() => (lastFocus.current = "subject")}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                maxLength={200}
                className={cn(field, "h-9")}
              />
            </label>
          )}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium uppercase tracking-wider text-ink-mute">Insert</span>
              {TEMPLATE_PLACEHOLDERS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => insert(p)}
                  title={PLACEHOLDER_HELP[p]}
                  className="rounded-full border border-signal/30 bg-signal/10 px-2 py-0.5 font-mono text-[11px] text-signal-bright hover:bg-signal/20"
                >
                  {p}
                </button>
              ))}
            </div>
            <textarea
              ref={bodyRef}
              value={draft.body}
              onFocus={() => (lastFocus.current = "body")}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              rows={12}
              maxLength={4000}
              aria-label="Message body"
              className={cn(field, "resize-y py-2.5 leading-relaxed")}
            />
            <div className="flex justify-between text-[11px] text-ink-mute">
              <span>{unknown.length ? <span className="text-amber-bright">Unknown placeholder: {unknown.join(", ")}</span> : "Placeholders are filled per business."}</span>
              <span className="tabular-nums">{draft.body.length}/4000</span>
            </div>
          </div>

          {draft.channel === "email" && !/no thanks|unsubscribe|opt.?out|not to hear/i.test(draft.body) && (
            <p className="rounded-lg border border-amber/30 bg-amber/[0.07] p-2.5 text-xs text-amber-bright">
              Tip: cold-email rules (GDPR/PECR, CASL, Spam Act, CAN-SPAM) expect a clear way to opt out. Consider a line like “Reply ‘no thanks’ and we won’t contact you again.”
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button onClick={save} disabled={saving || !dirty}>
              <Save /> {saving ? "Saving…" : draft.id ? "Save changes" : "Create template"}
            </Button>
            {saved && dirty && (
              <Button variant="ghost" onClick={() => setDraft(toDraft(saved))}>
                <RotateCcw /> Revert
              </Button>
            )}
            {draft.id && (
              <Button variant="danger" className="ml-auto" onClick={remove}>
                <Trash2 /> Delete
              </Button>
            )}
          </div>
        </Panel>

        <Panel className="h-fit p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-mute">Live preview</h2>
            {samples.length > 1 && (
              <select
                value={sampleIdx}
                onChange={(e) => setSampleIdx(Number(e.target.value))}
                aria-label="Sample business"
                className="h-8 rounded-lg border border-line bg-navy px-2 text-xs text-ink focus:border-signal/50 focus:outline-none"
              >
                {samples.map((s, i) => (
                  <option key={s.id} value={i}>
                    {s.name} ({s.website ? "has website" : "no website"})
                  </option>
                ))}
              </select>
            )}
          </div>
          {draft.channel === "whatsapp" && (
            <div className="mt-4 rounded-2xl bg-[#0b141a] p-4">
              <div className="ml-auto max-w-[92%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#005c4b] px-3 py-2 text-sm leading-relaxed text-white">{preview.body}</div>
            </div>
          )}
          {draft.channel === "email" && (
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-white text-[#1d2433]">
              <div className="border-b border-black/10 px-4 py-2.5 text-xs">
                <p>
                  <span className="text-black/50">To:</span> {sample?.email ?? <span className="text-black/40">{sample ? "no email on file" : "the business"}</span>}
                </p>
                <p className="mt-0.5 font-semibold">{preview.subject || <span className="font-normal text-black/40">(no subject)</span>}</p>
              </div>
              <div className="whitespace-pre-wrap px-4 py-3 text-sm leading-relaxed">{preview.body}</div>
            </div>
          )}
          <p className="mt-3 text-[11px] text-ink-mute">
            {sample ? `Previewing with ${sample.name}, a business you have searched.` : "Search for businesses to preview with real data."} {myName ? `{my_name} = ${myName}.` : "Your Google account has no name, so {my_name} is left empty."}
          </p>
        </Panel>
      </div>
    </div>
  );
}
