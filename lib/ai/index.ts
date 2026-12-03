import { AiSummarySchema, type AiMeta, type AiSummary } from "@/types/audit";
import type { UsageProvider } from "@/lib/usage";
import type { AuditSummaryInput } from "./input";
import { AI_SUMMARY_JSON_SCHEMA, systemPrompt, userPrompt } from "./prompt";
import { rulesSummary } from "./rules";
import { geminiProvider } from "./providers/gemini";
import { groqProvider } from "./providers/groq";
import { AiProviderError, type AiProvider } from "./types";

export { buildSummaryInput, type AuditSummaryInput } from "./input";

export const AI_CALL_TIMEOUT_MS = 30_000;
/** Total time for the summary step (fits the serverless function limit with room to save). */
export const AI_BUDGET_MS = 50_000;

/** Gemini first, then Groq, from whichever keys are configured. */
export function configuredProviders(env: { GEMINI_API_KEY?: string; GEMINI_MODEL?: string; GROQ_API_KEY?: string; GROQ_MODEL?: string }): AiProvider[] {
  const out: AiProvider[] = [];
  if (env.GEMINI_API_KEY) out.push(geminiProvider({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }));
  if (env.GROQ_API_KEY) out.push(groqProvider({ apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL }));
  return out;
}

/** Parses model output into a summary. Accepts a JSON object optionally wrapped in a ``` fence. */
export function parseSummary(text: string): { ok: true; value: AiSummary } | { ok: false; error: string } {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "not valid JSON" };
  }
  const r = AiSummarySchema.safeParse(json);
  if (!r.success) return { ok: false, error: r.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ") };
  const v = r.data;
  const t = (s: string) => s.trim();
  return { ok: true, value: { ...v, headline: t(v.headline), summary: t(v.summary), whatsappIntro: t(v.whatsappIntro), reviewInsights: v.reviewInsights?.trim() || null, topPriorities: v.topPriorities.map((p) => ({ title: t(p.title), why: t(p.why), fix: t(p.fix) })) } };
}

/**
 * Writes the audit summary: each provider in turn (moving on after a 429 or any
 * error), retrying once on invalid JSON, and finally the rule-based summary so
 * the report is never blank. Usage (calls + tokens) is reported per provider.
 */
export async function generateAuditSummary(
  input: AuditSummaryInput,
  opts: {
    providers: AiProvider[];
    signal?: AbortSignal;
    budgetMs?: number;
    now?: () => number;
    onUsage?: (provider: UsageProvider, calls: number, tokens: number) => void;
  },
): Promise<{ summary: AiSummary; meta: AiMeta }> {
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.budgetMs ?? AI_BUDGET_MS);
  const attempts: AiMeta["attempts"] = [];
  const system = systemPrompt(input.language);
  const user = userPrompt(input);

  for (const p of opts.providers) {
    let tokensIn = 0;
    let tokensOut = 0;
    let note = "";
    for (let tryNo = 0; tryNo < 2; tryNo++) {
      const left = deadline - now();
      if (left < 5_000) {
        attempts.push({ provider: p.id, error: "out of time" });
        break;
      }
      try {
        const res = await p.generate({
          system,
          user: note ? `${user}\n\nYour previous reply was rejected (${note}). Reply again with only a valid JSON object matching the schema.` : user,
          jsonSchema: AI_SUMMARY_JSON_SCHEMA,
          signal: opts.signal,
          timeoutMs: Math.min(AI_CALL_TIMEOUT_MS, left),
        });
        tokensIn += res.inputTokens;
        tokensOut += res.outputTokens;
        opts.onUsage?.(p.id, 1, res.inputTokens + res.outputTokens);
        const parsed = parseSummary(res.text);
        if (parsed.ok) {
          return {
            summary: parsed.value,
            meta: { provider: p.id, model: p.model, inputTokens: tokensIn, outputTokens: tokensOut, attempts, language: input.language, generatedAt: new Date() },
          };
        }
        note = parsed.error;
        if (tryNo === 1) attempts.push({ provider: p.id, error: `invalid response twice (${note})` });
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        attempts.push({ provider: p.id, error: err instanceof AiProviderError ? err.message : `${p.id}: ${(err as Error).message}` });
        break; // 429 / auth / network: go to the next provider
      }
    }
  }

  if (!opts.providers.length) attempts.push({ provider: "rules", error: "No AI provider configured (GEMINI_API_KEY / GROQ_API_KEY)" });
  return {
    summary: rulesSummary(input),
    meta: { provider: "rules", model: null, inputTokens: 0, outputTokens: 0, attempts, language: input.language, generatedAt: new Date() },
  };
}
