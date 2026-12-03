import Image from "next/image";
import { cn } from "@/lib/utils";
import wordmark from "@/public/brand/wordmark-reversed.png";
import mark from "@/public/brand/mark-reversed.png";

/**
 * Nine Digits brand marks, reversed (white + brand orange) for the dark UI.
 * Originals for light backgrounds live in /public/brand (mark.png, wordmark.png).
 */
export function LogoMark({ className }: { className?: string }) {
  return <Image src={mark} alt="" aria-hidden priority className={cn("h-8 w-auto", className)} sizes="64px" />;
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  if (compact) {
    return (
      <span className={cn("inline-flex items-center", className)}>
        <LogoMark />
        <span className="sr-only">Nine Digits Lead Finder</span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <Image src={wordmark} alt="Nine Digits" priority className="h-9 w-auto" sizes="200px" />
      <span className="h-6 w-px bg-line-strong" aria-hidden />
      <span className="text-[10px] font-semibold uppercase leading-tight tracking-[0.22em] text-brand">
        Lead
        <br />
        Finder
      </span>
    </span>
  );
}
