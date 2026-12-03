"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Radar, Search, SlidersHorizontal } from "lucide-react";
import { estimateGoogleCost, GOOGLE_CONFIRM_THRESHOLD, GOOGLE_FREE_PER_MONTH } from "@/lib/search/cost";
import type { CategoryKey } from "@/lib/categories";
import type { Place } from "@/lib/places-offline";
import { PROVIDER_LABELS, type SearchProvider } from "@/lib/search/types";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { CategoryPicker } from "./category-picker";
import { PlaceCombobox, type SuggestFn } from "./place-combobox";

export type CommandState = {
  place: Place | null;
  radiusKm: number;
  categories: CategoryKey[];
  keyword: string;
  providers: SearchProvider[];
  /** Foursquare Premium fields (rating, hours): cost more. */
  richDetails: boolean;
};

type Props = {
  state: CommandState;
  onChange: (patch: Partial<CommandState>) => void;
  availableProviders: SearchProvider[];
  onSearch: () => void;
  searching: boolean;
  suggest?: SuggestFn;
  resolve?: (query: string) => Promise<Place | null>;
  placeInputRef: React.RefObject<HTMLInputElement | null>;
  className?: string;
};

export function CommandBar({ state, onChange, availableProviders, onSearch, searching, suggest, resolve, placeInputRef, className }: Props) {
  const canSearch = Boolean(state.place) && (state.categories.length > 0 || state.keyword.trim().length > 0) && state.providers.length > 0;
  const fill = ((state.radiusKm - 1) / 49) * 100;
  const google = state.providers.includes("google") ? estimateGoogleCost(state) : null;
  const needsConfirm = Boolean(google && google.maxRequests > GOOGLE_CONFIRM_THRESHOLD);
  // The confirmation is tied to the exact search it was given for.
  const confirmKey = google ? `${google.maxRequests}|${state.place?.lat}|${state.place?.lon}|${state.radiusKm}` : "";
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const submit = () => {
    if (!canSearch || searching) return;
    if (needsConfirm && confirmedKey !== confirmKey) {
      if (asking === confirmKey) setConfirmedKey(confirmKey);
      else {
        setAsking(confirmKey);
        return;
      }
    }
    setAsking(null);
    onSearch();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={cn("glass rounded-panel p-3 sm:p-4", className)}
      aria-label="Search for businesses"
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="min-w-0 flex-1">
          <PlaceCombobox
            value={state.place}
            onChange={(place) => onChange({ place })}
            suggest={suggest}
            resolve={resolve}
            inputRef={placeInputRef}
            onSubmit={submit}
          />
        </div>
        <Button type="submit" size="lg" disabled={!canSearch || searching} className="h-12 sm:w-36">
          {searching ? <Loader2 className="animate-spin" /> : <Radar />}
          {searching ? "Scanning…" : "Search"}
        </Button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
        <label className="flex items-center gap-3 text-xs text-ink-dim">
          <span className="w-12 shrink-0 font-medium uppercase tracking-wider text-ink-mute">Radius</span>
          <input
            type="range"
            min={1}
            max={50}
            step={1}
            value={state.radiusKm}
            onChange={(e) => onChange({ radiusKm: Number(e.target.value) })}
            className="nd-range w-full"
            style={{ "--fill": `${fill}%` } as React.CSSProperties}
            aria-valuetext={`${state.radiusKm} kilometres`}
          />
          <span className="w-12 shrink-0 text-right font-display text-sm tabular-nums text-ink">{state.radiusKm} km</span>
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" aria-hidden />
          <input
            value={state.keyword}
            onChange={(e) => onChange({ keyword: e.target.value })}
            placeholder="Keyword (optional)"
            aria-label="Free keyword"
            maxLength={80}
            className="h-8 w-full rounded-lg border border-line bg-navy/60 pl-8 pr-3 text-xs text-ink placeholder:text-ink-mute focus:border-signal/50 focus:outline-none sm:w-48"
          />
        </div>
      </div>

      <div className="mt-3">
        <CategoryPicker selected={state.categories} onChange={(categories) => onChange({ categories })} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
        <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-ink-mute">
          <SlidersHorizontal className="size-3.5" aria-hidden /> Sources
        </span>
        {availableProviders.map((p) => {
          const on = state.providers.includes(p);
          return (
            <label key={p} className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-dim">
              <input
                type="checkbox"
                checked={on}
                onChange={() =>
                  onChange({ providers: on ? state.providers.filter((x) => x !== p) : [...state.providers, p] })
                }
                className="size-3.5 accent-[#00a862]"
              />
              {PROVIDER_LABELS[p]}
            </label>
          );
        })}
        {availableProviders.includes("foursquare") && state.providers.includes("foursquare") && (
          <label
            className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-dim"
            title="Also fetch Foursquare Premium fields (rating, reviews, opening hours). These calls cost more."
          >
            <input
              type="checkbox"
              checked={state.richDetails}
              onChange={() => onChange({ richDetails: !state.richDetails })}
              className="size-3.5 accent-[#f5a524]"
            />
            Rich details
          </label>
        )}
        <span className="ml-auto hidden items-center gap-1 text-[11px] text-ink-mute sm:flex">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd> to focus
        </span>
      </div>
      {google && (
        <p
          className={cn(
            "mt-2 flex items-start gap-1.5 text-[11px] leading-snug",
            asking === confirmKey ? "text-amber-bright" : "text-ink-mute",
          )}
          role={asking === confirmKey ? "alert" : undefined}
        >
          {asking === confirmKey && <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />}
          <span>
            Google: up to {google.maxRequests} request{google.maxRequests === 1 ? "" : "s"} ({google.queries} quer
            {google.queries === 1 ? "y" : "ies"} × 3 pages), about ${google.maxUsd.toFixed(2)} at most once the{" "}
            {GOOGLE_FREE_PER_MONTH.toLocaleString()} free monthly requests are used.
            {asking === confirmKey && " Press Search again to run it."}
          </span>
        </p>
      )}
    </form>
  );
}
