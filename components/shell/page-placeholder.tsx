import { OrbitBackdrop } from "@/components/brand/orbit-backdrop";
import { Panel } from "@/components/ui/primitives";

export function PagePlaceholder({ title, phase, children }: { title: string; phase: number; children?: React.ReactNode }) {
  return (
    <main className="relative grid flex-1 place-items-center overflow-hidden px-5 pb-10 pt-28">
      <OrbitBackdrop />
      <Panel className="relative z-10 w-full max-w-lg p-8 text-center animate-fade-up">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-signal-bright">Phase {phase}</p>
        <h1 className="mt-3 text-3xl font-semibold">{title}</h1>
        <div className="mt-3 text-sm text-ink-dim">{children ?? "This view is being built in a later phase."}</div>
      </Panel>
    </main>
  );
}
