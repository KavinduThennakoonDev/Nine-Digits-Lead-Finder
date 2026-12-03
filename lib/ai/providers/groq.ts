import { fetchWithTimeout } from "@/lib/http";
import { AiProviderError, friendlyStatus, type AiProvider } from "../types";

export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
/** Used when GROQ_MODEL is unset (checked against Groq's models list, Dec 2026). */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

type ChatResponse = {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
};

/** Groq's OpenAI-compatible chat endpoint in JSON mode (the schema is given in the prompt). */
export function groqProvider(opts: { apiKey: string; model?: string; fetch?: typeof fetch }): AiProvider {
  const model = opts.model?.trim() || DEFAULT_GROQ_MODEL;
  return {
    id: "groq",
    model,
    async generate(req) {
      let res: Response;
      try {
        res = await fetchWithTimeout(
          GROQ_CHAT_URL,
          {
            method: "POST",
            signal: req.signal,
            timeoutMs: req.timeoutMs,
            headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: `${req.system}\n\nJSON schema:\n${JSON.stringify(req.jsonSchema)}` },
                { role: "user", content: req.user },
              ],
              response_format: { type: "json_object" },
              temperature: 0.4,
              max_completion_tokens: 4096,
              ...(/gpt-oss/.test(model) ? { reasoning_effort: "low" } : {}),
            }),
          },
          opts.fetch,
        );
      } catch (err) {
        throw new AiProviderError(`Groq: ${(err as Error).message}`);
      }
      const body = (await res.json().catch(() => ({}))) as ChatResponse;
      if (!res.ok) throw new AiProviderError(friendlyStatus("Groq", res.status, body.error?.message), res.status);
      const text = body.choices?.[0]?.message?.content ?? "";
      if (!text.trim()) throw new AiProviderError(`Groq returned no text${body.choices?.[0]?.finish_reason ? ` (${body.choices[0].finish_reason})` : ""}`);
      return { text, inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
    },
  };
}
