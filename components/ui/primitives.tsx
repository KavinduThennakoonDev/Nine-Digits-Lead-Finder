import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-xl border border-line bg-navy/60 px-3 text-sm text-ink placeholder:text-ink-mute",
        "transition-colors focus:border-signal/60 focus:bg-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/30",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "min-h-24 w-full rounded-xl border border-line bg-navy/60 p-3 text-sm text-ink placeholder:text-ink-mute",
        "focus:border-signal/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/30",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("text-xs font-medium uppercase tracking-wider text-ink-mute", className)} {...props} />;
}

export function Panel({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("glass rounded-panel", className)} {...props} />;
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-white/[0.06]", className)} {...props} />;
}

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-strong bg-white/5 px-1.5 font-sans text-[10px] font-medium text-ink-dim",
        className,
      )}
      {...props}
    />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 px-6 py-14 text-center", className)}>
      {icon ? <div className="grid size-12 place-items-center rounded-2xl border border-line bg-white/[0.03] text-ink-dim">{icon}</div> : null}
      <h3 className="text-lg font-semibold">{title}</h3>
      {children ? <div className="max-w-md text-sm text-ink-dim">{children}</div> : null}
    </div>
  );
}
