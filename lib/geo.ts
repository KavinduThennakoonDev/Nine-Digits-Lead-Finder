const EARTH_RADIUS_KM = 6371;
const KM_PER_DEG = 111.32;

export type LatLon = { lat: number; lon: number };

export function haversineKm(a: LatLon, b: LatLon): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function kmToDeg(km: number): number {
  return km / KM_PER_DEG;
}

/** Parses "6.9271, 79.8612" (also with spaces or a semicolon). */
export function parseLatLon(input: string): LatLon | null {
  const m = input.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

/**
 * Globe camera altitude (in globe radii) that frames a search radius with
 * some margin. Half the visible height ≈ altitude × R × tan(fov/2).
 */
export function altitudeForRadius(radiusKm: number): number {
  const halfHeightPerAlt = EARTH_RADIUS_KM * Math.tan((25 * Math.PI) / 180);
  return Math.min(2.5, Math.max(0.004, (radiusKm * 1.5) / halfHeightPerAlt));
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
