"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import type { BusinessDTO, LeadLabel } from "@/types/business";
import { altitudeForRadius, clamp, kmToDeg } from "@/lib/geo";
import { OFFLINE_PLACES } from "@/lib/places-offline";
import { categoryLabel } from "@/lib/categories";
import { escapeHtml } from "@/lib/escape";

export type GlobeFocus = { lat: number; lon: number; radiusKm: number; key: number };

export type GlobeCanvasProps = {
  width: number;
  height: number;
  points: BusinessDTO[];
  focus: GlobeFocus | null;
  searching: boolean;
  selectedId: string | null;
  reducedMotion: boolean;
  onSelect: (b: BusinessDTO) => void;
};

const POINT_COLORS: Record<LeadLabel, string> = {
  hot: "#2ee59d",
  warm: "#f5a524",
  marketing: "#eef4ff",
  cold: "#9aa7bb",
};
const POINT_HEIGHT: Record<LeadLabel, number> = { hot: 0.09, warm: 0.065, marketing: 0.045, cold: 0.03 };
const LABEL_TEXT: Record<LeadLabel, string> = { hot: "Hot", warm: "Warm", marketing: "Marketing prospect", cold: "Cold" };

const HOME_VIEW = { lat: 14, lng: 72, altitude: 2.35 };

type Arc = { startLat: number; startLng: number; endLat: number; endLng: number; time: number; delay: number };
type Ring = { lat: number; lng: number; maxR: number; speed: number; period: number; color: (t: number) => string };
type PathDatum = { coords: Array<[number, number]> };

/** Deterministic ambient arcs between hub cities. */
function buildArcs(): Arc[] {
  const hubs = OFFLINE_PLACES.filter((p) =>
    ["Colombo", "Dubai", "London", "Singapore", "Sydney", "Mumbai", "New York", "Doha", "Kuala Lumpur", "Nairobi", "Tokyo", "Toronto"].includes(p.label),
  );
  const arcs: Arc[] = [];
  hubs.forEach((a, i) => {
    const b = hubs[(i * 5 + 3) % hubs.length];
    if (a === b) return;
    arcs.push({ startLat: a.lat, startLng: a.lon, endLat: b.lat, endLng: b.lon, time: 2600 + ((i * 733) % 2400), delay: (i * 397) % 2000 });
  });
  return arcs;
}

function circlePath(lat: number, lon: number, radiusKm: number): PathDatum {
  const r = kmToDeg(radiusKm);
  const coords: Array<[number, number]> = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    coords.push([lat + r * Math.sin(a), lon + (r * Math.cos(a)) / Math.max(0.2, Math.cos((lat * Math.PI) / 180))]);
  }
  return { coords };
}

function tooltip(b: BusinessDTO): string {
  const contacts = [
    b.phones.length ? "Phone" : null,
    b.socials.whatsapp ? "WhatsApp" : null,
    b.emails.length ? "Email" : null,
    b.website ? "Website" : "No website",
  ]
    .filter(Boolean)
    .join(" · ");
  const color = POINT_COLORS[b.leadLabel];
  return `<div class="nd-tip">
    <div class="nd-tip-row"><span class="nd-tip-dot" style="background:${color};box-shadow:0 0 10px ${color}"></span><span class="nd-tip-label" style="color:${color}">${LABEL_TEXT[b.leadLabel]} · ${b.leadScore}</span></div>
    <div class="nd-tip-name">${escapeHtml(b.name)}</div>
    <div class="nd-tip-meta">${escapeHtml(categoryLabel(b.categoryKey))}${b.address ? ` — ${escapeHtml(b.address)}` : ""}</div>
    <div class="nd-tip-contacts">${escapeHtml(contacts)}</div>
  </div>`;
}

export default function GlobeCanvas({ width, height, points, focus, searching, selectedId, reducedMotion, onSelect }: GlobeCanvasProps) {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [altitude, setAltitude] = useState(HOME_VIEW.altitude);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusRef = useRef(focus);
  useEffect(() => {
    focusRef.current = focus;
  }, [focus]);

  const arcs = useMemo(() => buildArcs(), []);

  const setAutoRotate = useCallback(
    (on: boolean) => {
      const c = globeRef.current?.controls();
      if (c) c.autoRotate = on && !reducedMotion;
    },
    [reducedMotion],
  );

  // Initial camera + controls.
  const handleReady = useCallback(() => {
    const g = globeRef.current;
    if (!g) return;
    const c = g.controls();
    c.autoRotateSpeed = 0.35;
    // No damping: residual auto-rotate momentum would drift the camera off target after a fly-to.
    c.enableDamping = false;
    c.zoomSpeed = 0.8;
    c.minDistance = 100.3;
    c.maxDistance = 520;
    g.pointOfView(HOME_VIEW, 0);
    const onStart = () => {
      setAutoRotate(false);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
    const onEnd = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => {
        if (!focusRef.current) setAutoRotate(true);
      }, 8000);
    };
    c.addEventListener("start", onStart);
    c.addEventListener("end", onEnd);
    setReady(true);
  }, [setAutoRotate]);

  useEffect(() => {
    if (ready) setAutoRotate(!focus);
  }, [ready, focus, setAutoRotate]);

  // Fly to the searched place: zoom out a little while spinning, then dive in.
  useEffect(() => {
    const g = globeRef.current;
    if (!ready || !g) return;
    if (!focus) {
      g.pointOfView(HOME_VIEW, reducedMotion ? 0 : 1400);
      return;
    }
    const target = { lat: focus.lat, lng: focus.lon, altitude: altitudeForRadius(focus.radiusKm) };
    if (reducedMotion) {
      g.pointOfView(target, 0);
      return;
    }
    const current = g.pointOfView();
    g.pointOfView({ lat: focus.lat, lng: focus.lon, altitude: clamp(Math.max(current.altitude, 1.4), 1.4, 2.4) }, 650);
    const t = setTimeout(() => g.pointOfView(target, 900), 600);
    return () => clearTimeout(t);
  }, [ready, focus, reducedMotion]);

  // Pause rendering when the tab is hidden.
  useEffect(() => {
    const onVis = () => {
      const g = globeRef.current;
      if (!g) return;
      if (document.hidden) g.pauseAnimation();
      else g.resumeAnimation();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(
    () => () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    },
    [],
  );

  // Quantise altitude so point sizes only recompute on meaningful zoom changes.
  const handleZoom = useCallback((pov: { altitude: number }) => {
    const q = Math.pow(2, Math.round(Math.log2(Math.max(pov.altitude, 0.005)) * 3) / 3);
    setAltitude((prev) => (Math.abs(prev - q) / prev < 0.05 ? prev : q));
  }, []);

  // Size points relative to the search radius when focused, else to the zoom level.
  const pointRadius = focus
    ? Math.max(kmToDeg(focus.radiusKm) * 0.026, altitude * 0.012)
    : clamp(altitude * 0.16, 0.0025, 0.55);
  const heightScale = focus ? Math.max((focus.radiusKm / 6371) * 0.35, altitude * 0.01) : clamp(altitude * 0.55, 0.004, 1);

  const rings = useMemo<Ring[]>(() => {
    const out: Ring[] = [];
    if (focus) {
      const maxR = kmToDeg(focus.radiusKm);
      out.push({
        lat: focus.lat,
        lng: focus.lon,
        maxR,
        speed: maxR / (searching ? 1.1 : 2.2),
        period: searching ? 900 : 2600,
        color: (t) => `rgba(46,229,157,${(searching ? 0.85 : 0.45) * (1 - t)})`,
      });
    }
    const hot = points.filter((p) => p.leadLabel === "hot").slice(0, 60);
    for (const p of hot) {
      out.push({
        lat: p.location.coordinates[1],
        lng: p.location.coordinates[0],
        maxR: pointRadius * 3.2,
        speed: pointRadius * 2.4,
        period: 1600,
        color: (t) => `rgba(46,229,157,${0.7 * (1 - t)})`,
      });
    }
    const sel = selectedId ? points.find((p) => p.id === selectedId) : undefined;
    if (sel) {
      out.push({
        lat: sel.location.coordinates[1],
        lng: sel.location.coordinates[0],
        maxR: pointRadius * 5,
        speed: pointRadius * 5,
        period: 900,
        color: (t) => `rgba(255,255,255,${0.9 * (1 - t)})`,
      });
    }
    return out;
  }, [focus, searching, points, pointRadius, selectedId]);

  const paths = useMemo<PathDatum[]>(() => (focus ? [circlePath(focus.lat, focus.lon, focus.radiusKm)] : []), [focus]);

  return (
    <Globe
      ref={globeRef}
      width={width}
      height={height}
      rendererConfig={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      backgroundColor="rgba(0,0,0,0)"
      globeImageUrl="/textures/earth-night.jpg"
      bumpImageUrl="/textures/earth-topology.png"
      showAtmosphere
      atmosphereColor="#38d996"
      atmosphereAltitude={0.19}
      onGlobeReady={handleReady}
      onZoom={handleZoom}
      // ambient arcs (hidden once we're focused on a city)
      arcsData={focus ? [] : arcs}
      arcColor={() => ["rgba(46,229,157,0)", "rgba(46,229,157,0.75)", "rgba(124,196,255,0)"]}
      arcStroke={0.35}
      arcDashLength={0.35}
      arcDashGap={1.6}
      arcDashInitialGap={(d: object) => (d as Arc).delay / 1000}
      arcDashAnimateTime={(d: object) => (reducedMotion ? 0 : (d as Arc).time)}
      arcAltitudeAutoScale={0.4}
      arcsTransitionDuration={reducedMotion ? 0 : 800}
      // businesses
      pointsData={points}
      pointLat={(d: object) => (d as BusinessDTO).location.coordinates[1]}
      pointLng={(d: object) => (d as BusinessDTO).location.coordinates[0]}
      pointColor={(d: object) => {
        const b = d as BusinessDTO;
        return b.id === selectedId ? "#ffffff" : POINT_COLORS[b.leadLabel];
      }}
      pointAltitude={(d: object) => POINT_HEIGHT[(d as BusinessDTO).leadLabel] * heightScale}
      pointRadius={pointRadius}
      pointResolution={10}
      pointsTransitionDuration={reducedMotion ? 0 : 650}
      pointLabel={(d: object) => tooltip(d as BusinessDTO)}
      onPointClick={(d: object) => onSelect(d as BusinessDTO)}
      // radar sweep + hot-lead glow
      ringsData={rings}
      ringLat={(d: object) => (d as Ring).lat}
      ringLng={(d: object) => (d as Ring).lng}
      ringMaxRadius={(d: object) => (d as Ring).maxR}
      ringPropagationSpeed={(d: object) => (reducedMotion ? 0 : (d as Ring).speed)}
      ringRepeatPeriod={(d: object) => (d as Ring).period}
      ringColor={(d: object) => (d as Ring).color}
      ringResolution={64}
      // search radius boundary
      pathsData={paths}
      pathPoints={(d: object) => (d as PathDatum).coords}
      pathPointLat={(p: [number, number]) => p[0]}
      pathPointLng={(p: [number, number]) => p[1]}
      pathPointAlt={0.0005}
      pathColor={() => "rgba(46,229,157,0.55)"}
      pathStroke={1.2}
      pathDashLength={0.012}
      pathDashGap={0.008}
      pathDashAnimateTime={reducedMotion ? 0 : 40000}
      pathTransitionDuration={0}
    />
  );
}
