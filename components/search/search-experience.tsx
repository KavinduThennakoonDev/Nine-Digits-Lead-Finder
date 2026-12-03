"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { List, Pencil, Radar, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { BusinessDTO } from "@/types/business";
import { GlobeView } from "@/components/globe/globe-view";
import type { GlobeFocus } from "@/components/globe/globe-canvas";
import { OFFLINE_PLACES } from "@/lib/places-offline";
import { categoryLabel } from "@/lib/categories";
import { apiGeocode, apiSearch, apiSuggest } from "@/lib/search/api-runner";
import { loadSavedSearch, saveSearch } from "@/lib/search/saved-search";
import { PROVIDER_LABELS, type SearchEvent, type SearchProvider } from "@/lib/search/types";
import { useModHotkey } from "@/hooks/use-hotkey";
import { useEnrichment } from "@/hooks/use-enrichment";
import { useAuditRunner } from "@/hooks/use-audit-runner";
import { useLeadMap } from "@/hooks/use-lead-map";
import type { OutreachContext } from "@/lib/leads/context";
import { Kbd } from "@/components/ui/primitives";
import { ResultsPanel } from "@/components/results/results-panel";
import { BusinessDrawer } from "@/components/results/business-drawer";
import { useResultFilters, type ResultFilters } from "@/components/results/use-result-filters";
import { cn } from "@/lib/utils";
import { CommandBar, type CommandState } from "./command-bar";
import { SearchTicker, type ProviderProgress } from "./search-ticker";
import { Attribution } from "./attribution";

type Phase = "idle" | "locating" | "searching" | "merging" | "done" | "error";

type Props = {
  availableProviders: SearchProvider[];
  /** Templates, current user and team (null without a database). */
  outreachBase?: Pick<OutreachContext, "me" | "team" | "templates"> | null;
};

const INITIAL: CommandState = {
  place: OFFLINE_PLACES.find((p) => p.label === "Colombo") ?? null,
  radiusKm: 5,
  categories: ["restaurant", "cafe", "gym", "real_estate", "salon"],
  keyword: "",
  providers: ["osm"],
  richDetails: false,
};

type Snapshot = {
  cmd: CommandState;
  phase: Phase;
  progress: ProviderProgress[];
  results: BusinessDTO[];
  focus: GlobeFocus | null;
  selectedId: string | null;
  expanded: boolean;
  panelOpen: boolean;
  tickerMsg: string | null;
  cached: boolean;
  filters: ResultFilters;
};

/**
 * The last search. Kept in memory so coming back to this page is instant, and in
 * IndexedDB (lib/search/saved-search) so it also survives a reload.
 */
let lastSearch: Snapshot | null = null;
const isRunning = (p: Phase) => p === "locating" || p === "searching" || p === "merging";

export function SearchExperience(props: Props) {
  // First visit in this tab: look in IndexedDB, and remount with it if one was saved.
  const [loaded, setLoaded] = useState<Snapshot | null>(null);
  useEffect(() => {
    if (lastSearch) return;
    let live = true;
    void loadSavedSearch<Snapshot>().then((saved) => {
      // Ignore it if the user already started a search in the meantime.
      if (!live || !saved || (lastSearch && lastSearch.phase !== "idle")) return;
      lastSearch = saved;
      setLoaded(saved);
    });
    return () => {
      live = false;
    };
  }, []);
  return <SearchSession key={loaded ? "saved" : "fresh"} {...props} />;
}

function SearchSession({ availableProviders, outreachBase = null }: Props) {
  const reducedMotion = useReducedMotion() ?? false;
  const [restored] = useState(() => lastSearch);
  const [cmd, setCmd] = useState<CommandState>(restored?.cmd ?? INITIAL);
  const [phase, setPhase] = useState<Phase>(restored?.phase ?? "idle");
  const [progress, setProgress] = useState<ProviderProgress[]>(restored?.progress ?? []);
  const [results, setResults] = useState<BusinessDTO[]>(restored?.results ?? []);
  const [focus, setFocus] = useState<GlobeFocus | null>(restored?.focus ?? null);
  const [selected, setSelected] = useState<BusinessDTO | null>(() => restored?.results.find((b) => b.id === restored.selectedId) ?? null);
  const [expanded, setExpanded] = useState(restored?.expanded ?? true);
  const [panelOpen, setPanelOpen] = useState(restored?.panelOpen ?? true);
  const [tickerMsg, setTickerMsg] = useState<string | null>(restored?.tickerMsg ?? null);
  const [cached, setCached] = useState(restored?.cached ?? false);
  const abortRef = useRef<AbortController | null>(null);
  const placeInputRef = useRef<HTMLInputElement>(null);

  const searching = isRunning(phase);
  const hasRun = phase !== "idle";
  const center = useMemo(() => (focus ? { lat: focus.lat, lon: focus.lon } : null), [focus]);
  const { filters, setFilters, filtered, stats, categories, activeCount } = useResultFilters(results, center, restored?.filters);

  // Keep the snapshot current so it's there when the user comes back to this page.
  // IndexedDB gets it once a search has finished (and after enrichment or edits),
  // half a second after the last change.
  useEffect(() => {
    const snap: Snapshot = { cmd, phase, progress, results, focus, selectedId: selected?.id ?? null, expanded, panelOpen, tickerMsg, cached, filters };
    lastSearch = snap;
    if (phase === "idle" || isRunning(phase)) return;
    const t = setTimeout(() => void saveSearch(snap), 500);
    return () => clearTimeout(t);
  }, [cmd, phase, progress, results, focus, selected, expanded, panelOpen, tickerMsg, cached, filters]);

  // Leaving mid-search stops it; what had arrived is kept, marked as unfinished.
  useEffect(
    () => () => {
      if (!abortRef.current || abortRef.current.signal.aborted) return;
      abortRef.current.abort();
      if (lastSearch && isRunning(lastSearch.phase)) {
        lastSearch = { ...lastSearch, phase: "done", tickerMsg: "Search stopped when you left the page. Run it again for full results." };
        void saveSearch(lastSearch);
      }
    },
    [],
  );
  const attributionProviders = useMemo(() => {
    const set = new Set<SearchProvider>();
    for (const b of results) for (const s of b.sources) if (s.provider !== "manual") set.add(s.provider);
    return set;
  }, [results]);

  // Enrichment / manual edits replace records in place (globe colours + list update live).
  const applyUpdates = useCallback((list: BusinessDTO[]) => {
    const byId = new Map(list.map((b) => [b.id, b]));
    setResults((prev) => prev.map((b) => byId.get(b.id) ?? b));
    setSelected((s) => (s ? (byId.get(s.id) ?? s) : s));
  }, []);
  const enrichment = useEnrichment(applyUpdates);
  const outreach = useLeadMap(results, outreachBase);
  const auditRunner = useAuditRunner(applyUpdates);
  // Audits need the database, like the pipeline.
  const audits = outreachBase ? auditRunner : null;

  useModHotkey("k", () => {
    setExpanded(true);
    requestAnimationFrame(() => placeInputRef.current?.focus());
  });

  const updateProgress = useCallback((provider: SearchProvider, patch: Partial<ProviderProgress>) => {
    setProgress((prev) => {
      const i = prev.findIndex((p) => p.provider === provider);
      if (i === -1) return [...prev, { provider, state: "running", count: 0, ...patch }];
      const next = [...prev];
      next[i] = { ...next[i], ...patch };
      return next;
    });
  }, []);

  const handleEvent = useCallback(
    (ev: SearchEvent) => {
      switch (ev.type) {
        case "status":
          if (ev.provider) updateProgress(ev.provider, { state: "running", message: undefined });
          setTickerMsg(ev.message.startsWith("query") || !ev.provider ? ev.message.replace(/…$/, "") : null);
          if (ev.message.startsWith("merging")) setPhase("merging");
          break;
        case "retry":
          updateProgress(ev.provider, { state: "retrying", message: ev.message });
          break;
        case "results":
          setPhase((p) => (p === "merging" ? p : "searching"));
          setResults((prev) => {
            const seen = new Map(prev.map((b) => [b.id, b]));
            for (const b of ev.businesses) seen.set(b.id, b);
            return [...seen.values()];
          });
          setProgress((prev) => {
            const i = prev.findIndex((p) => p.provider === ev.provider);
            const count = (i === -1 ? 0 : prev[i].count) + ev.businesses.length;
            const entry: ProviderProgress = { provider: ev.provider, state: "running", count };
            if (i === -1) return [...prev, entry];
            const next = [...prev];
            next[i] = entry;
            return next;
          });
          break;
        case "provider_done":
          updateProgress(ev.provider, { state: "done", count: ev.count, message: undefined });
          break;
        case "provider_error":
          updateProgress(ev.provider, { state: "error", message: ev.message });
          toast.error(`${PROVIDER_LABELS[ev.provider]} failed`, { description: ev.message });
          break;
        case "merged":
          setResults(ev.businesses);
          setSelected((s) => (s ? (ev.businesses.find((b) => b.id === s.id || b.name === s.name) ?? null) : null));
          break;
        case "done":
          setPhase("done");
          setCached(ev.cached);
          setProgress((prev) => {
            const raw = prev.reduce((n, p) => n + (p.state === "done" ? p.count : 0), 0);
            setTickerMsg(ev.cached ? `${ev.total} loaded from cache` : raw > ev.total ? `${ev.total} unique after merging` : null);
            return prev;
          });
          break;
        case "error":
          setPhase("error");
          setTickerMsg(null);
          toast.error("Search failed", { description: ev.message });
          break;
      }
    },
    [updateProgress],
  );

  const runSearch = useCallback(
    async (refresh = false) => {
      const place = cmd.place;
      if (!place) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setSelected(null);
      setResults([]);
      setProgress([]);
      setTickerMsg(null);
      setCached(false);
      setPhase("locating");
      setExpanded(false);
      setPanelOpen(true);
      setFocus({ lat: place.lat, lon: place.lon, radiusKm: cmd.radiusKm, key: Date.now() });

      // Let the camera fly (~1.5 s) while the request starts.
      const flight = new Promise((r) => setTimeout(r, reducedMotion ? 0 : 900));
      const events = apiSearch(
        {
          lat: place.lat,
          lon: place.lon,
          placeLabel: `${place.label}${place.detail && place.detail !== "Coordinates" ? `, ${place.detail}` : ""}`,
          countryCode: place.countryCode,
          radiusKm: cmd.radiusKm,
          categories: cmd.categories,
          keyword: cmd.keyword.trim(),
          providers: cmd.providers,
          richDetails: cmd.richDetails,
          refresh,
        },
        ctrl.signal,
      );
      await flight;
      if (ctrl.signal.aborted) return;
      setPhase("searching");

      try {
        for await (const ev of events) {
          if (ctrl.signal.aborted) return;
          handleEvent(ev);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        handleEvent({ type: "error", message: err instanceof Error ? err.message : "Unknown error" });
      }
    },
    [cmd, handleEvent, reducedMotion],
  );

  const summary = cmd.place
    ? `${cmd.place.label} · ${cmd.radiusKm} km · ${
        cmd.categories.length === 1 ? categoryLabel(cmd.categories[0]) : cmd.categories.length ? `${cmd.categories.length} categories` : "keyword"
      }${cmd.keyword ? ` · “${cmd.keyword}”` : ""}`
    : "Choose a place";

  const panel = (
    <ResultsPanel
      filtered={filtered}
      stats={stats}
      filters={filters}
      setFilters={setFilters}
      categories={categories}
      activeCount={activeCount}
      loading={searching}
      selectedId={selected?.id ?? null}
      onSelect={setSelected}
      enrichment={enrichment}
      outreach={outreach}
      audits={audits}
      onClose={() => setPanelOpen(false)}
      exportName={`leads-${(cmd.place?.label ?? "search").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
      className="h-[72vh] md:h-full"
    />
  );

  return (
    <div
      className="relative flex flex-1 flex-col md:block md:min-h-dvh"
      onKeyDown={(e) => {
        if (e.key === "Escape" && hasRun && expanded) setExpanded(false);
      }}
    >
      {/* Globe: full-screen on desktop, a shorter header on mobile */}
      <GlobeView
        className="h-[46vh] w-full shrink-0 pt-16 [mask-image:linear-gradient(to_bottom,black_75%,transparent)] md:fixed md:inset-0 md:h-auto md:pt-0 md:[mask-image:none]"
        points={filtered}
        focus={focus}
        searching={searching}
        selectedId={selected?.id ?? null}
        reducedMotion={reducedMotion}
        onSelect={(b) => {
          setSelected(b);
          setPanelOpen(true);
        }}
      />
      {/* radar scope overlay while focused on a place */}
      <div
        aria-hidden
        className={cn("pointer-events-none fixed inset-0 hidden transition-opacity duration-1000 md:block", focus ? "opacity-100" : "opacity-0")}
      >
        <div className="absolute inset-0 hairline-grid [mask-image:radial-gradient(circle_at_center,black_10%,transparent_65%)]" />
        <div className="absolute left-1/2 top-0 h-full w-px bg-gradient-to-b from-transparent via-signal/15 to-transparent" />
        <div className="absolute left-0 top-1/2 h-px w-full bg-gradient-to-r from-transparent via-signal/15 to-transparent" />
      </div>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 hidden h-48 bg-gradient-to-t from-space/90 to-transparent md:block" />
      {/* Data attribution (OSM licence, Geoapify free plan, Foursquare, Google) */}
      <Attribution
        providers={attributionProviders}
        className="relative z-20 order-last px-4 pb-4 text-center md:fixed md:bottom-1.5 md:left-1/2 md:z-10 md:-translate-x-1/2 md:p-0"
      />

      {/* Command bar / hero */}
      <div
        className={cn(
          "relative z-20 px-3 transition-[padding] duration-500 sm:px-5 md:pointer-events-none md:absolute md:inset-x-0",
          hasRun && !expanded ? "md:top-[88px]" : "md:top-[16vh]",
        )}
      >
        <div className={cn("mx-auto md:pointer-events-auto", hasRun && !expanded ? "max-w-[1600px]" : "max-w-2xl")}>
          <AnimatePresence mode="popLayout" initial={false}>
            {!hasRun && (
              <motion.div
                key="hero"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.4 }}
                className="mb-6 hidden text-center md:-mx-40 md:block"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.3em] text-signal-bright">Nine Digits · Lead Finder</p>
                <h1 className="mt-3 text-4xl font-semibold leading-[1.08] [text-shadow:0_2px_24px_rgb(4_6_12/0.9)] lg:text-5xl">
                  Every business on Earth.
                  <br />
                  <span className="text-ink-dim">Find the ones that need you.</span>
                </h1>
              </motion.div>
            )}
          </AnimatePresence>

          {expanded ? (
            <motion.div
              layout={!reducedMotion}
              initial={false}
              transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }}
              className={cn(hasRun && "md:max-w-2xl")}
            >
              <CommandBar
                state={cmd}
                onChange={(patch) => setCmd((c) => ({ ...c, ...patch }))}
                availableProviders={availableProviders}
                onSearch={() => runSearch(false)}
                searching={searching}
                suggest={apiSuggest}
                resolve={apiGeocode}
                placeInputRef={placeInputRef}
                className="-mt-6 md:mt-0"
              />
            </motion.div>
          ) : (
            <div className="-mt-6 flex flex-wrap items-center gap-2 md:mt-0">
              <motion.button
                layout={!reducedMotion}
                type="button"
                onClick={() => {
                  setExpanded(true);
                  requestAnimationFrame(() => placeInputRef.current?.focus());
                }}
                className="glass group flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-3 text-left md:flex-none"
                aria-label="Edit search"
              >
                <Radar className={cn("size-4 text-signal-bright", searching && "animate-spin")} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{summary}</span>
                <Pencil className="size-3.5 text-ink-mute group-hover:text-ink" aria-hidden />
                <span className="hidden items-center gap-1 sm:flex">
                  <Kbd>⌘</Kbd>
                  <Kbd>K</Kbd>
                </span>
              </motion.button>
              {cached && !searching && (
                <button
                  type="button"
                  onClick={() => runSearch(true)}
                  className="glass flex items-center gap-1.5 rounded-2xl px-3 py-3 text-xs text-ink-dim hover:text-ink"
                  title="Results came from the 7-day cache. Search the providers again."
                >
                  <RefreshCw className="size-3.5" aria-hidden /> Refresh
                </button>
              )}
              {!panelOpen && (
                <button
                  type="button"
                  onClick={() => setPanelOpen(true)}
                  className="glass flex items-center gap-1.5 rounded-2xl px-3 py-3 text-xs text-ink-dim hover:text-ink md:hidden"
                >
                  <List className="size-3.5" aria-hidden /> Results ({filtered.length})
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {hasRun && (
        <>
          {/* Ticker: bottom-left on desktop */}
          <div className="relative z-20 mt-3 px-3 sm:px-5 md:pointer-events-none md:fixed md:bottom-5 md:left-5 md:right-[480px] md:mt-0 md:px-0">
            <SearchTicker progress={progress} phase={phase} message={tickerMsg} className="md:pointer-events-auto md:w-fit" />
          </div>

          {/* Results panel / drawer: right column on desktop, stacked on mobile */}
          <div
            className={cn(
              "relative z-30 mt-3 px-3 pb-6 sm:px-5 md:fixed md:bottom-5 md:right-5 md:top-[88px] md:mt-0 md:w-[440px] md:px-0 md:pb-0",
              !panelOpen && !selected && "hidden",
            )}
          >
            <AnimatePresence mode="wait" initial={false}>
              {selected ? (
                <BusinessDrawer
                  key={`drawer-${selected.id}`}
                  business={selected}
                  onClose={() => setSelected(null)}
                  editable
                  enriching={enrichment.state.running}
                  onEnrich={(b) => enrichment.start([b])}
                  onUpdated={(b) => applyUpdates([b])}
                  outreach={outreach}
                  audits={audits}
                  className="fixed inset-x-0 bottom-0 top-[84px] z-50 rounded-b-none max-md:bg-space md:static md:h-full md:rounded-panel"
                />
              ) : (
                panelOpen && <div key="panel" className="md:h-full">{panel}</div>
              )}
            </AnimatePresence>
          </div>
          {!panelOpen && !selected && (
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              className="glass fixed right-5 top-[88px] z-30 hidden items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium md:flex"
            >
              <List className="size-4 text-signal-bright" aria-hidden /> Show results ({filtered.length})
            </button>
          )}
        </>
      )}
    </div>
  );
}
