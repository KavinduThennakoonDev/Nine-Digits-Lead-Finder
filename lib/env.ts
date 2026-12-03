import { z } from "zod";

/**
 * Environment is parsed lazily (on first use) so `next build` works without
 * secrets. Optional providers are simply reported as "missing" and hidden in
 * the UI; required values throw a clear error only when actually needed.
 */

const optional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

function positiveInt(v: string | undefined, fallback: number): number {
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  MONGODB_URI: optional,
  MONGODB_DB: optional.transform((v) => v ?? "ninedigits"),
  AUTH_SECRET: optional,
  AUTH_GOOGLE_ID: optional,
  AUTH_GOOGLE_SECRET: optional,
  ALLOWED_EMAILS: optional.transform((v) =>
    (v ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  ),
  CONTACT_EMAIL: optional,
  GEOAPIFY_API_KEY: optional,
  FOURSQUARE_API_KEY: optional,
  GOOGLE_PLACES_API_KEY: optional,
  /** Usage caps (we stop calling a provider when reached). Defaults = free allowances. */
  GEOAPIFY_DAILY_CREDITS: optional.transform((v) => positiveInt(v, 3000)),
  GOOGLE_MONTHLY_REQUESTS: optional.transform((v) => positiveInt(v, 1000)),
  FOURSQUARE_MONTHLY_REQUESTS: optional.transform((v) => (v === undefined ? null : positiveInt(v, 0))),
  DEFAULT_COUNTRY_CODE: optional.transform((v) => (v ?? "LK").toUpperCase()),
  CRON_SECRET: optional,
  /** Optional comma-separated Overpass endpoints (e.g. a self-hosted server). */
  OVERPASS_URLS: optional.transform((v) => (v ? v.split(",").map((u) => u.trim()).filter(Boolean) : undefined)),
  AUTH_DEV_LOGIN: optional.transform((v) => v === "true"),
  /** Website audit */
  PAGESPEED_API_KEY: optional,
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: optional,
  GROQ_API_KEY: optional,
  GROQ_MODEL: optional,
  /** Public base URL for report links, e.g. https://ninedigits-lead-finder.vercel.app */
  NEXT_PUBLIC_SITE_URL: optional.transform((v) => v?.replace(/\/+$/, "")),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) cached = EnvSchema.parse(process.env);
  return cached;
}

export class MissingEnvError extends Error {
  constructor(name: string, hint?: string) {
    super(`Missing environment variable ${name}.${hint ? ` ${hint}` : ""} See .env.example.`);
    this.name = "MissingEnvError";
  }
}

export function requireEnv<K extends keyof Env>(key: K, hint?: string): NonNullable<Env[K]> {
  const value = env()[key];
  if (value === undefined || value === null || value === "") {
    throw new MissingEnvError(String(key), hint);
  }
  return value as NonNullable<Env[K]>;
}

export type ProviderId = "osm" | "geoapify" | "foursquare" | "google";

/** Which data providers are usable right now. OSM is always on (no key). */
export function providerAvailability(): Record<ProviderId, boolean> {
  const e = env();
  return {
    osm: true,
    geoapify: Boolean(e.GEOAPIFY_API_KEY),
    foursquare: Boolean(e.FOURSQUARE_API_KEY),
    google: Boolean(e.GOOGLE_PLACES_API_KEY),
  };
}

/** Dev login is only possible during `next dev` with the explicit flag. */
export function devLoginEnabled(): boolean {
  const e = env();
  return e.NODE_ENV === "development" && e.AUTH_DEV_LOGIN;
}

export function userAgent(): string {
  const contact = env().CONTACT_EMAIL;
  return `NineDigitsLeadFinder/1.0${contact ? ` (${contact})` : ""}`;
}
