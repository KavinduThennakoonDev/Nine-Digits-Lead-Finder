import { COMPANY_NAME } from "@/lib/templates/fill";
import type { AuditSummaryInput } from "./input";

/**
 * JSON Schema for the summary, sent to Gemini (responseJsonSchema) and quoted to
 * Groq. Hand-written to stay inside the subset both providers accept; it mirrors
 * AiSummarySchema in types/audit.ts, which validates every response.
 */
export const AI_SUMMARY_JSON_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string", description: "One sentence, max 140 characters, the main takeaway." },
    summary: { type: "string", description: "2–4 short paragraphs (max 1500 characters) in plain language for the business owner." },
    topPriorities: {
      type: "array",
      minItems: 1,
      maxItems: 5,
      description: "The 3–5 changes that would help the business most (fewer if the audit found fewer problems), most important first.",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Max 100 characters." },
          why: { type: "string", description: "Why it matters for customers or sales, max 300 characters." },
          fix: { type: "string", description: "What to do, max 300 characters." },
        },
        required: ["title", "why", "fix"],
      },
    },
    whatsappIntro: {
      type: "string",
      description: "Friendly opening WhatsApp message to the owner, max 450 characters, ending just before the report link (which is appended).",
    },
    reviewInsights: {
      type: ["string", "null"],
      description: "Themes from the reviews (what customers praise and complain about), max 800 characters; null when there are no reviews.",
    },
  },
  required: ["headline", "summary", "topPriorities", "whatsappIntro", "reviewInsights"],
} as const;

const LANGUAGE: Record<AuditSummaryInput["language"], string> = {
  en: "Write everything in clear, simple English (Sri Lankan business owners; avoid jargon).",
  si: "Write everything in natural, simple Sinhala (සිංහල, Sinhala script). Keep brand and technical names such as Google, SEO, WhatsApp, SSL and website addresses in English.",
};

export function systemPrompt(language: AuditSummaryInput["language"]): string {
  return [
    `You are a friendly digital marketing consultant at ${COMPANY_NAME}, a web design and marketing agency.`,
    "You turn a website and online presence audit into a short summary for the business owner, who is not technical.",
    "Rules:",
    "- Use only the facts in the audit JSON. Never invent numbers, findings, competitors or reviews.",
    "- Be honest but encouraging: start with what is good when something is, then the biggest opportunities.",
    "- Explain each problem as its effect on customers, enquiries or Google visibility, not as technical detail.",
    "- Areas listed in notChecked were not checked: don't comment on them.",
    "- topPriorities: pick the 3–5 findings with the most business impact (critical and high first).",
    `- whatsappIntro: greet the business by name, say ${COMPANY_NAME} reviewed their website and Google presence for free, mention one or two concrete findings, and invite them to see the report. No hard sell, no prices, no emojis, max 450 characters. Don't include a link or placeholder: the link is added after your text.`,
    "- reviewInsights: summarise what reviewers praise and complain about (no names, no quotes longer than a few words). Use null if the reviews list is empty.",
    `- ${LANGUAGE[language]}`,
    "Reply with a single JSON object matching the schema, nothing else.",
  ].join("\n");
}

export function userPrompt(input: AuditSummaryInput): string {
  return `Audit JSON:\n${JSON.stringify(input)}`;
}
