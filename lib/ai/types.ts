import type { AiProviderId } from "@/types/audit";

export type AiRequest = {
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs: number;
};

export type AiResponse = { text: string; inputTokens: number; outputTokens: number };

/** One AI provider behind a common interface (JSON in, JSON text out). */
export type AiProvider = {
  id: Exclude<AiProviderId, "rules">;
  model: string;
  generate(req: AiRequest): Promise<AiResponse>;
};

/** A provider failure; `status` is the HTTP status when there was one (429 = rate limited). */
export class AiProviderError extends Error {
  constructor(
    message: string,
    public status: number | null = null,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

export function friendlyStatus(provider: string, status: number, detail = ""): string {
  const base =
    status === 401 || status === 403
      ? `${provider} rejected the API key`
      : status === 429
        ? `${provider} rate limit or quota reached`
        : status === 404
          ? `${provider} model not found`
          : status >= 500
            ? `${provider} is unavailable (HTTP ${status})`
            : `${provider} error (HTTP ${status})`;
  return detail ? `${base}: ${detail.slice(0, 160)}` : base;
}
