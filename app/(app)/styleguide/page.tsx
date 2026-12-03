import type { Metadata } from "next";
import { Inbox, Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Input, Kbd, Label, Panel, Skeleton } from "@/components/ui/primitives";
import { LeadBadge, ScoreBar } from "@/components/brand/lead-badge";
import { CategoryIcon } from "@/components/brand/category-icon";
import { Logo } from "@/components/brand/logo";
import { CATEGORIES } from "@/lib/categories";
import { LEAD_LABELS } from "@/types/business";

export const metadata: Metadata = { title: "Style guide" };

const SWATCHES = [
  ["space", "bg-space", "#04060c"],
  ["midnight", "bg-midnight", "#0a1124"],
  ["navy", "bg-navy", "#111b36"],
  ["brand", "bg-brand", "#ff7300"],
  ["signal", "bg-signal", "#00a862"],
  ["signal-bright", "bg-signal-bright", "#2ee59d"],
  ["amber", "bg-amber", "#f5a524"],
  ["sky", "bg-sky", "#7cc4ff"],
  ["danger", "bg-danger", "#ff5d6c"],
  ["ink", "bg-ink", "#f4f7fb"],
  ["ink-dim", "bg-ink-dim", "#b4c0d3"],
  ["ink-mute", "bg-ink-mute", "#8391a7"],
] as const;

export default function StyleguidePage() {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-5 pb-20 pt-28">
      <header className="space-y-3">
        <Logo />
        <h1 className="text-4xl font-semibold sm:text-5xl">
          Design system <span className="text-signal-bright text-glow">· mission control</span>
        </h1>
        <p className="max-w-2xl text-ink-dim">
          Space Grotesk for display, Inter for UI. Signal green marks hot leads and primary actions, amber marks warm
          leads. Glass panels are tinted for WCAG AA contrast over the globe.
        </p>
      </header>

      <Section title="Colour">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, cls, hex]) => (
            <div key={name} className="overflow-hidden rounded-xl border border-line">
              <div className={`h-16 ${cls}`} />
              <div className="bg-midnight p-2.5">
                <p className="text-sm font-medium">{name}</p>
                <p className="font-mono text-xs text-ink-mute">{hex}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type">
        <Panel className="space-y-3 p-6">
          <p className="font-display text-5xl font-semibold">2,481 businesses</p>
          <p className="font-display text-2xl font-medium">Colombo · 8 km · Real estate</p>
          <p className="text-base text-ink">Body — Inter 16. Lorem businesses everywhere, ready for a better website.</p>
          <p className="text-sm text-ink-dim">Secondary — address lines and metadata.</p>
          <p className="text-xs uppercase tracking-wider text-ink-mute">Label — tertiary</p>
        </Panel>
      </Section>

      <Section title="Buttons & inputs">
        <Panel className="flex flex-wrap items-center gap-3 p-6">
          <Button>
            <Radar /> Search
          </Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Opt-out</Button>
          <Button size="sm">Small</Button>
          <Button disabled>Disabled</Button>
          <span className="flex items-center gap-1 text-sm text-ink-mute">
            Open with <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
          <div className="w-full max-w-sm space-y-1.5">
            <Label htmlFor="sg-input">Place</Label>
            <Input id="sg-input" placeholder="Colombo, Sri Lanka" />
          </div>
        </Panel>
      </Section>

      <Section title="Lead labels">
        <Panel className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          {LEAD_LABELS.map((l, i) => (
            <div key={l} className="space-y-3 rounded-xl border border-line bg-white/[0.02] p-4">
              <LeadBadge label={l} />
              <ScoreBar label={l} score={[86, 61, 42, 8][i]} />
            </div>
          ))}
        </Panel>
      </Section>

      <Section title="Category chips">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c, i) => (
            <span
              key={c.key}
              className={
                i % 7 === 0
                  ? "inline-flex items-center gap-1.5 rounded-full border border-signal/50 bg-signal/15 px-3 py-1.5 text-sm text-signal-bright"
                  : "inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-sm text-ink-dim"
              }
            >
              <CategoryIcon categoryKey={c.key} className="size-3.5" />
              {c.label}
            </span>
          ))}
        </div>
      </Section>

      <Section title="Loading & empty">
        <div className="grid gap-4 md:grid-cols-2">
          <Panel className="space-y-3 p-6">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-2/3" />
          </Panel>
          <Panel>
            <EmptyState icon={<Inbox className="size-5" />} title="No leads yet">
              Run a search and save businesses to your pipeline.
            </EmptyState>
          </Panel>
        </div>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-ink-mute">{title}</h2>
      {children}
    </section>
  );
}
