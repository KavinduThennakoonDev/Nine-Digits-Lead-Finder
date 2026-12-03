import { parseLatLon } from "./geo";

export type Place = {
  id: string;
  label: string;
  /** secondary line, e.g. region · country */
  detail: string;
  lat: number;
  lon: number;
  countryCode: string | null;
};

/** Offline suggestions so the command bar works with no network/API. */
const CITIES: Array<[string, string, string, number, number]> = [
  ["Colombo", "Sri Lanka", "LK", 6.9271, 79.8612],
  ["Kandy", "Sri Lanka", "LK", 7.2906, 80.6337],
  ["Galle", "Sri Lanka", "LK", 6.0535, 80.221],
  ["Negombo", "Sri Lanka", "LK", 7.2083, 79.8358],
  ["Jaffna", "Sri Lanka", "LK", 9.6615, 80.0255],
  ["Dubai", "United Arab Emirates", "AE", 25.2048, 55.2708],
  ["Abu Dhabi", "United Arab Emirates", "AE", 24.4539, 54.3773],
  ["Doha", "Qatar", "QA", 25.2854, 51.531],
  ["Riyadh", "Saudi Arabia", "SA", 24.7136, 46.6753],
  ["Muscat", "Oman", "OM", 23.588, 58.3829],
  ["London", "United Kingdom", "GB", 51.5072, -0.1276],
  ["Manchester", "United Kingdom", "GB", 53.4808, -2.2426],
  ["Sydney", "Australia", "AU", -33.8688, 151.2093],
  ["Melbourne", "Australia", "AU", -37.8136, 144.9631],
  ["Singapore", "Singapore", "SG", 1.3521, 103.8198],
  ["Kuala Lumpur", "Malaysia", "MY", 3.139, 101.6869],
  ["Bangkok", "Thailand", "TH", 13.7563, 100.5018],
  ["Mumbai", "India", "IN", 19.076, 72.8777],
  ["Bengaluru", "India", "IN", 12.9716, 77.5946],
  ["Chennai", "India", "IN", 13.0827, 80.2707],
  ["Delhi", "India", "IN", 28.6139, 77.209],
  ["Malé", "Maldives", "MV", 4.1755, 73.5093],
  ["Dhaka", "Bangladesh", "BD", 23.8103, 90.4125],
  ["Karachi", "Pakistan", "PK", 24.8607, 67.0011],
  ["Toronto", "Canada", "CA", 43.6532, -79.3832],
  ["New York", "United States", "US", 40.7128, -74.006],
  ["Los Angeles", "United States", "US", 34.0522, -118.2437],
  ["Paris", "France", "FR", 48.8566, 2.3522],
  ["Berlin", "Germany", "DE", 52.52, 13.405],
  ["Nairobi", "Kenya", "KE", -1.2921, 36.8219],
  ["Lagos", "Nigeria", "NG", 6.5244, 3.3792],
  ["Cape Town", "South Africa", "ZA", -33.9249, 18.4241],
  ["Auckland", "New Zealand", "NZ", -36.8485, 174.7633],
  ["Tokyo", "Japan", "JP", 35.6762, 139.6503],
];

export const OFFLINE_PLACES: Place[] = CITIES.map(([city, country, cc, lat, lon]) => ({
  id: `offline:${city}`,
  label: city,
  detail: country,
  lat,
  lon,
  countryCode: cc,
}));

export function offlineSuggest(query: string, limit = 6): Place[] {
  const q = query.trim().toLowerCase();
  const coords = parseLatLon(query);
  if (coords) {
    return [{ id: `coords:${coords.lat},${coords.lon}`, label: `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`, detail: "Coordinates", ...coords, countryCode: null }];
  }
  if (!q) return OFFLINE_PLACES.slice(0, limit);
  const [cityPart, countryPart] = q.split(",").map((s) => s.trim());
  return OFFLINE_PLACES.filter((p) => {
    const city = p.label.toLowerCase();
    const country = p.detail.toLowerCase();
    if (countryPart) return city.startsWith(cityPart) && country.startsWith(countryPart);
    return city.startsWith(q) || country.startsWith(q) || city.includes(q);
  }).slice(0, limit);
}
