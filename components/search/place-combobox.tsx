"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, LocateFixed, MapPin } from "lucide-react";
import { offlineSuggest, type Place } from "@/lib/places-offline";
import { cn } from "@/lib/utils";

export type SuggestFn = (query: string, signal: AbortSignal) => Promise<Place[]>;

const offline: SuggestFn = async (q) => offlineSuggest(q);

type Props = {
  value: Place | null;
  onChange: (place: Place | null) => void;
  /** remote suggestions (Photon, Phase 3); falls back to the offline list */
  suggest?: SuggestFn;
  /** full geocode for free text when no suggestion is picked (Enter) */
  resolve?: (query: string) => Promise<Place | null>;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onSubmit?: () => void;
};

export function PlaceCombobox({ value, onChange, suggest = offline, resolve, inputRef, onSubmit }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState(value?.label ?? "");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Place[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const localRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? localRef;

  // Keep the text in sync when the selection changes from outside.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (value) setQuery(value.label);
  }

  // Debounced (400 ms) suggestions.
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await suggest(query, ctrl.signal);
        setItems(res.length ? res : offlineSuggest(query));
      } catch (err) {
        if ((err as Error).name !== "AbortError") setItems(offlineSuggest(query));
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
      setActive(0);
    }, 400);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, open, suggest]);

  function pick(p: Place) {
    onChange(p);
    setQuery(p.label);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && items[active]) pick(items[active]);
      else if (value) onSubmit?.();
      else if (resolve && query.trim().length >= 2) {
        setLoading(true);
        resolve(query)
          .then((p) => (p ? pick(p) : setItems([])))
          .catch(() => undefined)
          .finally(() => setLoading(false));
      }
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-signal-bright" aria-hidden />
      <input
        ref={ref}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[active] ? `${id}-opt-${active}` : undefined}
        aria-label="Place: city, “City, Country” or lat,lon"
        placeholder="City, “City, Country” or lat,lon"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          if (value && e.target.value !== value.label) onChange(null);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        className="h-12 w-full rounded-xl border border-line bg-navy/70 pl-9 pr-9 text-[15px] text-ink placeholder:text-ink-mute focus:border-signal/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal/30"
      />
      {loading && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-ink-mute" aria-hidden />}
      {open && items.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="glass-strong absolute inset-x-0 top-[calc(100%+6px)] z-50 max-h-72 overflow-auto rounded-xl p-1"
        >
          {items.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                i === active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]",
              )}
            >
              {p.detail === "Coordinates" ? (
                <LocateFixed className="size-4 shrink-0 text-ink-mute" aria-hidden />
              ) : (
                <MapPin className="size-4 shrink-0 text-ink-mute" aria-hidden />
              )}
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium text-ink">{p.label}</span>
                <span className="ml-2 text-ink-mute">{p.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
