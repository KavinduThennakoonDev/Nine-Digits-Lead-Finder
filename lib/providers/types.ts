import type { CategoryKey } from "@/lib/categories";
import type { NormalizedBusiness } from "@/types/business";

export type ProviderSearchInput = {
  lat: number;
  lon: number;
  radiusKm: number;
  categories: CategoryKey[];
  keyword: string;
  countryCode: string | null;
  city: string | null;
  country: string | null;
  /** Foursquare: also request Premium fields (rating, hours). */
  richDetails?: boolean;
  /**
   * Max billable units this run may spend (Geoapify credits, Google/Foursquare
   * requests). Adapters stop paginating when it runs out. Undefined = no cap.
   */
  budget?: number;
};

export type RetryInfo = { endpoint: string; attempt: number; waitMs: number; reason: string; switching: boolean };

export type ProviderCallbacks = {
  signal?: AbortSignal;
  onBatch?: (businesses: NormalizedBusiness[]) => void;
  onRetry?: (info: RetryInfo) => void;
  onProgress?: (message: string) => void;
  /** Called per billable call; `units` defaults to 1 (Geoapify reports credits). */
  onRequest?: (units?: number) => void;
};

/** Thrown when a provider rejects our key or quota; the message is shown to the user. */
export class ProviderError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** Short, user-friendly message for a failed provider HTTP response. */
export async function providerHttpError(name: string, res: Response): Promise<ProviderError> {
  let detail = "";
  try {
    const text = (await res.text()).slice(0, 300);
    const j = JSON.parse(text) as { message?: string; error?: { message?: string } | string };
    detail = typeof j.error === "string" ? j.error : (j.error?.message ?? j.message ?? "");
  } catch {
    /* ignore */
  }
  const base =
    res.status === 401 || res.status === 403
      ? `${name} rejected the API key`
      : res.status === 429
        ? `${name} rate limit or quota reached`
        : `${name} returned HTTP ${res.status}`;
  return new ProviderError(detail ? `${base}: ${detail}` : base, res.status);
}
