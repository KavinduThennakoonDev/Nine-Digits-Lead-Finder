import { describe, expect, it, vi } from "vitest";
import { AiSummarySchema, type AiSummary, type ModuleResult } from "@/types/audit";
import { buildSummaryInput, generateAuditSummary, parseSummary, type AuditSummaryInput } from "./index";
import { rulesSummary } from "./rules";
import { geminiProvider } from "./providers/gemini";
import { groqProvider } from "./providers/groq";
import { AI_SUMMARY_JSON_SCHEMA, systemPrompt } from "./prompt";
import { AiProviderError, type AiProvider } from "./types";

const GOOD: AiSummary = {
  headline: "Lotus Bakehouse has a solid site with a few quick wins",
  summary: "Your website works well on phones. A few fixes would bring more customers from Google.",
  topPriorities: [{ title: "Add meta descriptions", why: "More clicks from Google.", fix: "Write a short summary for each page." }],
  whatsappIntro: "Hi Lotus Bakehouse team! Nine Digits checked your website for free. Here's your report:",
  reviewInsights: null,
};

function mod(id: ModuleResult["id"], findings: Array<Partial<ModuleResult["findings"][number]>>, raw: Record<string, unknown> = {}, score = 70): ModuleResult {
  return {
    id,
    title: id,
    score,
    status: "warn",
    skippedReason: null,
    raw,
    findings: findings.map((f, i) => ({ id: `${id}-${i}`, severity: "medium", title: `Problem ${i}`, whyItMatters: "Because.", howToFix: "Fix it.", affectedUrls: [], evidence: null, ...f })),
  };
}

const INPUT: AuditSummaryInput = buildSummaryInput({
  business: { name: "Lotus Bakehouse", category: "Bakery", city: "Kandy" },
  website: "https://www.lotus-bakehouse.example/",
  modules: {
    onPageSeo: mod("onPageSeo", [{ severity: "high", title: "Meta description missing" }, { severity: "info", title: "No Twitter card" }]),
    security: mod("security", [{ severity: "critical", title: "No SSL" }]),
    googleProfile: mod("googleProfile", [], { found: true, rating: 4.4, reviewCount: 87, reviews: [{ rating: 5, text: "Lovely cakes", language: "en" }, { rating: 1, text: "Rude staff", language: "en" }] }),
    accessibility: { ...mod("accessibility", []), score: null, status: "skipped", skippedReason: "No key", title: "Accessibility" },
  },
  scores: { overall: 72, categories: { performance: null, seo: 70, mobile: 90, security: 40, accessibility: null, reviews: 85, presence: 60 } },
  grade: "C",
  pastedReviews: "review\nGreat service at the Peradeniya branch\n\nToo expensive",
  language: "en",
});

const provider = (id: "gemini" | "groq", impl: AiProvider["generate"]): AiProvider & { generate: ReturnType<typeof vi.fn> } => ({ id, model: `${id}-test`, generate: vi.fn(impl) });
const ok = (s: unknown = GOOD) => async () => ({ text: JSON.stringify(s), inputTokens: 100, outputTokens: 50 });

describe("summary input", () => {
  it("keeps findings by severity, drops info, and includes review text without names", () => {
    expect(INPUT.findings.map((f) => f.title)).toEqual(["No SSL", "Meta description missing"]);
    expect(INPUT.notChecked).toEqual(["Accessibility"]);
    expect(INPUT.google).toEqual({ rating: 4.4, reviewCount: 87, found: true });
    expect(INPUT.reviews.map((r) => [r.source, r.text])).toEqual([
      ["google", "Lovely cakes"],
      ["google", "Rude staff"],
      ["pasted", "Great service at the Peradeniya branch"],
      ["pasted", "Too expensive"],
    ]);
    expect(INPUT.categories.find((c) => c.name === "Security & SSL")?.score).toBe(40);
  });

  it("caps pasted review text", () => {
    const big = buildSummaryInput({ ...INPUT, business: INPUT.business, website: null, modules: {}, scores: null, grade: null, pastedReviews: "x".repeat(700) + "\n" + "y".repeat(10_000), language: "si" });
    expect(big.reviews.reduce((n, r) => n + r.text.length, 0)).toBeLessThanOrEqual(6000);
    expect(big.reviews[0].text.length).toBe(600);
  });

  it("asks for the right language and quotes the schema fields", () => {
    expect(systemPrompt("si")).toContain("Sinhala");
    expect(systemPrompt("en")).not.toContain("Sinhala");
    expect(AI_SUMMARY_JSON_SCHEMA.required).toEqual(Object.keys(AiSummarySchema.shape));
  });
});

describe("parsing model output", () => {
  it("accepts plain or fenced JSON and trims text", () => {
    expect(parseSummary(JSON.stringify({ ...GOOD, headline: "  Hi  " }))).toMatchObject({ ok: true, value: { headline: "Hi" } });
    expect(parseSummary("```json\n" + JSON.stringify(GOOD) + "\n```").ok).toBe(true);
    expect(parseSummary(JSON.stringify({ ...GOOD, reviewInsights: "  " }))).toMatchObject({ ok: true, value: { reviewInsights: null } });
  });
  it("rejects broken JSON and schema mismatches with a reason", () => {
    expect(parseSummary("{oops")).toEqual({ ok: false, error: "not valid JSON" });
    const r = parseSummary(JSON.stringify({ ...GOOD, topPriorities: [] }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("topPriorities");
  });
});

describe("provider fallback", () => {
  it("uses Gemini when it works and reports token usage", async () => {
    const gemini = provider("gemini", ok());
    const groq = provider("groq", ok());
    const onUsage = vi.fn();
    const r = await generateAuditSummary(INPUT, { providers: [gemini, groq], onUsage });
    expect(r.meta).toMatchObject({ provider: "gemini", model: "gemini-test", inputTokens: 100, outputTokens: 50, attempts: [] });
    expect(groq.generate).not.toHaveBeenCalled();
    expect(onUsage).toHaveBeenCalledWith("gemini", 1, 150);
  });

  it("moves to Groq on a 429 from Gemini", async () => {
    const gemini = provider("gemini", async () => {
      throw new AiProviderError("Gemini rate limit or quota reached", 429);
    });
    const r = await generateAuditSummary(INPUT, { providers: [gemini, provider("groq", ok())] });
    expect(r.meta.provider).toBe("groq");
    expect(r.meta.attempts).toEqual([{ provider: "gemini", error: "Gemini rate limit or quota reached" }]);
    expect(gemini.generate).toHaveBeenCalledTimes(1); // no retry on errors
  });

  it("retries once on invalid JSON, telling the model what was wrong", async () => {
    let n = 0;
    const gemini = provider("gemini", async () => ({ text: n++ ? JSON.stringify(GOOD) : '{"headline": "x"}', inputTokens: 10, outputTokens: 5 }));
    const r = await generateAuditSummary(INPUT, { providers: [gemini] });
    expect(r.meta).toMatchObject({ provider: "gemini", inputTokens: 20, outputTokens: 10 });
    expect(gemini.generate.mock.calls[1][0].user).toContain("previous reply was rejected");
  });

  it("falls back to rules when every provider fails, and with no providers", async () => {
    const bad = provider("gemini", async () => ({ text: "not json", inputTokens: 1, outputTokens: 1 }));
    const down = provider("groq", async () => {
      throw new AiProviderError("Groq is unavailable (HTTP 503)", 503);
    });
    const r = await generateAuditSummary(INPUT, { providers: [bad, down] });
    expect(r.meta.provider).toBe("rules");
    expect(r.meta.attempts.map((a) => a.provider)).toEqual(["gemini", "groq"]);
    expect(bad.generate).toHaveBeenCalledTimes(2);
    expect(AiSummarySchema.safeParse(r.summary).success).toBe(true);
    expect((await generateAuditSummary(INPUT, { providers: [] })).meta.attempts[0].error).toMatch(/No AI provider/);
  });

  it("stops trying providers when the time budget runs out", async () => {
    let t = 0;
    const slow = provider("gemini", async () => {
      t += 48_000;
      throw new AiProviderError("timeout");
    });
    const groq = provider("groq", ok());
    const r = await generateAuditSummary(INPUT, { providers: [slow, groq], now: () => t, budgetMs: 50_000 });
    expect(r.meta.provider).toBe("rules");
    expect(groq.generate).not.toHaveBeenCalled();
  });
});

describe("rule-based summary", () => {
  it("is always valid, uses the findings and the chosen language", () => {
    const en = rulesSummary(INPUT);
    expect(AiSummarySchema.safeParse(en).success).toBe(true);
    expect(en.headline).toContain("grade C");
    expect(en.topPriorities[0].title).toBe("No SSL");
    expect(en.summary).toContain("4.4★ from 87 reviews");
    expect(en.reviewInsights).toContain("1 is positive");
    const si = rulesSummary({ ...INPUT, language: "si" });
    expect(si.headline).toContain("ශ්‍රේණිය C");
    expect(si.whatsappIntro).toContain("Nine Digits");
    const empty = rulesSummary({ ...INPUT, findings: [], reviews: [], website: null, grade: null, overall: null });
    expect(AiSummarySchema.safeParse(empty).success).toBe(true);
    expect(empty.reviewInsights).toBeNull();
    expect(empty.summary).toContain("no website");
  });
});

describe("providers over HTTP", () => {
  const req = { system: "sys", user: "audit", jsonSchema: AI_SUMMARY_JSON_SCHEMA, timeoutMs: 5000 };

  it("Gemini: sends the schema, reads text and tokens, maps HTTP errors", async () => {
    const f = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.generationConfig.responseMimeType).toBe("application/json");
      expect(body.generationConfig.responseJsonSchema.required).toContain("whatsappIntro");
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(GOOD) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 300, thoughtsTokenCount: 40 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const g = geminiProvider({ apiKey: "k", model: "gemini-test", fetch: f as unknown as typeof fetch });
    expect(await g.generate(req)).toEqual({ text: JSON.stringify(GOOD), inputTokens: 900, outputTokens: 340 });
    expect(String(f.mock.calls[0][0])).toContain("models/gemini-test:generateContent");

    const busy = vi.fn(async () => new Response(JSON.stringify({ error: { code: 503, message: "high demand", status: "UNAVAILABLE" } }), { status: 503, headers: { "content-type": "application/json" } }));
    const err = await geminiProvider({ apiKey: "k", fetch: busy as unknown as typeof fetch }).generate(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect(err).toMatchObject({ status: 503 });
    expect(busy).toHaveBeenCalledTimes(1); // SDK retries are off
  });

  it("Groq: JSON mode, schema in the prompt, maps 429", async () => {
    const f = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.response_format).toEqual({ type: "json_object" });
      expect(body.messages[0].content).toContain("JSON schema");
      expect(body.reasoning_effort).toBe("low");
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(GOOD) } }], usage: { prompt_tokens: 800, completion_tokens: 200 } }), { status: 200 });
    });
    expect(await groqProvider({ apiKey: "k", fetch: f as unknown as typeof fetch }).generate(req)).toEqual({ text: JSON.stringify(GOOD), inputTokens: 800, outputTokens: 200 });
    const limited = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Rate limit reached" } }), { status: 429 }));
    await expect(groqProvider({ apiKey: "k", fetch: limited as unknown as typeof fetch }).generate(req)).rejects.toMatchObject({ status: 429, message: expect.stringContaining("rate limit") });
  });
});
