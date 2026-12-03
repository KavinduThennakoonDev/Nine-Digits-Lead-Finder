"use client";

import { useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { CATEGORIES, categoryLabel, type CategoryKey } from "@/lib/categories";
import { CategoryIcon } from "@/components/brand/category-icon";
import { cn } from "@/lib/utils";

type Props = {
  selected: CategoryKey[];
  onChange: (next: CategoryKey[]) => void;
};

export function CategoryPicker({ selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const toggle = (k: CategoryKey) => onChange(selected.includes(k) ? selected.filter((s) => s !== k) : [...selected, k]);
  const list = CATEGORIES.filter((c) => c.label.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {selected.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => toggle(k)}
            className="group inline-flex items-center gap-1.5 rounded-full border border-signal/50 bg-signal/15 py-1 pl-2.5 pr-2 text-xs font-medium text-signal-bright transition-colors hover:bg-signal/25"
            aria-label={`Remove ${categoryLabel(k)}`}
          >
            <CategoryIcon categoryKey={k} className="size-3.5" />
            {categoryLabel(k)}
            <X className="size-3 opacity-60 group-hover:opacity-100" aria-hidden />
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-line-strong px-3 py-1 text-xs font-medium text-ink-dim transition-colors hover:border-signal/50 hover:text-ink"
        >
          {selected.length ? "Add category" : "Choose categories"}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {selected.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="px-1 text-xs text-ink-mute hover:text-ink">
            Clear
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div className="pt-3">
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter categories…"
                aria-label="Filter categories"
                className="mb-2 h-8 w-full rounded-lg border border-line bg-navy/60 px-3 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none"
              />
              <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pr-1" role="group" aria-label="Categories">
                {list.map((c) => {
                  const on = selected.includes(c.key);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(c.key)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                        on
                          ? "border-signal/50 bg-signal/15 text-signal-bright"
                          : "border-line bg-white/[0.03] text-ink-dim hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {on ? <Check className="size-3.5" aria-hidden /> : <CategoryIcon categoryKey={c.key} className="size-3.5" />}
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
