import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AiProviderError, friendlyStatus, type AiProvider } from "../types";

/** Used when GEMINI_MODEL is unset. Current Flash model (checked against the models list, Dec 2026). */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

/**
 * Google Gemini through the official SDK, asking for JSON that matches the
 * schema. SDK retries are off: on any failure the next provider takes over.
 */
export function geminiProvider(opts: { apiKey: string; model?: string; fetch?: typeof fetch }): AiProvider {
  const model = opts.model?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = new GoogleGenAI({ apiKey: opts.apiKey, httpOptions: { retryOptions: { attempts: 1 }, ...(opts.fetch ? { fetch: opts.fetch } : {}) } });
  return {
    id: "gemini",
    model,
    async generate(req) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: req.user }] }],
          config: {
            systemInstruction: req.system,
            responseMimeType: "application/json",
            responseJsonSchema: req.jsonSchema,
            temperature: 0.4,
            maxOutputTokens: 4096,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            abortSignal: req.signal,
            httpOptions: { timeout: req.timeoutMs },
          },
        });
        const text = res.text ?? "";
        if (!text.trim()) throw new AiProviderError(`Gemini returned no text${res.candidates?.[0]?.finishReason ? ` (${res.candidates[0].finishReason})` : ""}`);
        const u = res.usageMetadata;
        return { text, inputTokens: u?.promptTokenCount ?? 0, outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) };
      } catch (err) {
        if (err instanceof AiProviderError) throw err;
        if (err instanceof ApiError) throw new AiProviderError(friendlyStatus("Gemini", err.status, err.message), err.status);
        throw new AiProviderError(`Gemini: ${(err as Error).message}`);
      }
    },
  };
}
