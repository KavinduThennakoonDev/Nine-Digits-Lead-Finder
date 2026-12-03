import type { AiSummary, Grade } from "@/types/audit";
import { COMPANY_NAME } from "@/lib/templates/fill";
import type { AuditSummaryInput } from "./input";

/**
 * Summary built only from the audit numbers and findings (no AI), so a report
 * is never blank when both AI providers fail or aren't configured. Findings
 * text is English; headline and WhatsApp intro follow the chosen language.
 */

const VERDICT: Record<Grade, string> = {
  A: "is in great shape online",
  B: "has a good online presence with a few things to improve",
  C: "has a decent base but is missing out on customers in several areas",
  D: "has several problems that are costing it customers",
  F: "has serious problems that are costing it customers",
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function rulesSummary(input: AuditSummaryInput): AiSummary {
  const { business: b, grade, overall } = input;
  const scored = input.categories.filter((c): c is { name: string; score: number } => c.score !== null);
  const strong = scored.filter((c) => c.score >= 80).map((c) => c.name);
  const weak = [...scored].filter((c) => c.score < 65).sort((x, y) => x.score - y.score).map((c) => c.name);
  const top = input.findings.slice(0, 5);
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of input.findings) counts[f.severity]++;

  const parts: string[] = [];
  parts.push(
    grade && overall !== null
      ? `${b.name} scored ${overall}/100 (grade ${grade}) in our check of ${input.website ? "its website, " : ""}Google presence and online visibility.`
      : `We checked the online presence of ${b.name}.`,
  );
  if (!input.website) parts.push("The business has no website, which is the biggest opportunity: most customers look a business up online before calling or visiting.");
  if (strong.length) parts.push(`Strong areas: ${strong.join(", ")}.`);
  if (weak.length) parts.push(`Areas that need attention: ${weak.join(", ")}.`);
  const serious = counts.critical + counts.high;
  if (serious) parts.push(`We found ${serious} important problem${serious === 1 ? "" : "s"} to fix first, listed below with simple fixes.`);
  else if (input.findings.length) parts.push("There are no serious problems, only smaller improvements, listed below.");
  if (input.google.rating !== null) parts.push(`On Google the business is rated ${input.google.rating}★ from ${input.google.reviewCount ?? 0} reviews.`);

  const priorities = top.length
    ? top.map((f) => ({ title: clip(f.title, 160), why: clip(f.why, 500), fix: clip(f.fix, 500) }))
    : [{ title: "Keep it up", why: "The audit didn't find problems worth fixing right now.", fix: "Keep content, photos and Google reviews fresh, and re-check every few months." }];

  return {
    headline: headline(input),
    summary: clip(parts.join(" "), 2000),
    topPriorities: priorities,
    whatsappIntro: intro(input, top[0]?.title ?? null),
    reviewInsights: reviewInsights(input),
  };
}

function headline(input: AuditSummaryInput): string {
  const { business: b, grade, overall } = input;
  if (input.language === "si") return grade ? `${b.name}: ඔන්ලයින් විගණන ශ්‍රේණිය ${grade}${overall !== null ? ` (${overall}/100)` : ""}` : `${b.name}: ඔන්ලයින් විගණන වාර්තාව`;
  return grade ? `${b.name} ${VERDICT[grade]} (grade ${grade})` : `Online presence check for ${b.name}`;
}

function intro(input: AuditSummaryInput, first: string | null): string {
  const b = input.business;
  const n = input.findings.filter((f) => f.severity === "critical" || f.severity === "high").length || input.findings.length;
  if (input.language === "si") {
    return clip(
      `ආයුබෝවන් ${b.name}! අපි ${COMPANY_NAME} වෙතින්. ඔබගේ ${input.website ? "වෙබ් අඩවිය සහ " : ""}Google පැතිකඩ නොමිලේ පරීක්ෂා කළා.${n ? ` වැඩි පාරිභෝගිකයින් ලබා ගැනීමට විසඳිය හැකි කරුණු ${n}ක් අපට හමු වුණා.` : ""} සම්පූර්ණ වාර්තාව මෙතැනින් බලන්න:`,
      700,
    );
  }
  return clip(
    `Hi ${b.name} team! I'm from ${COMPANY_NAME}. We ran a free check of your ${input.website ? "website and " : ""}Google presence${first ? ` and spotted a few quick wins, starting with: ${first.charAt(0).toLowerCase()}${first.slice(1)}` : ""}. Here's your short report with simple fixes:`,
    700,
  );
}

function reviewInsights(input: AuditSummaryInput): string | null {
  const rated = input.reviews.filter((r): r is typeof r & { rating: number } => r.rating !== null);
  if (!input.reviews.length) return null;
  const parts: string[] = [];
  if (rated.length) {
    const low = rated.filter((r) => r.rating <= 2).length;
    const high = rated.filter((r) => r.rating >= 4).length;
    parts.push(`Of the ${rated.length} recent Google reviews we could read, ${high} ${high === 1 ? "is" : "are"} positive (4–5★) and ${low} negative (1–2★).`);
  }
  const pasted = input.reviews.filter((r) => r.source === "pasted").length;
  if (pasted) parts.push(`${pasted} review${pasted === 1 ? " was" : "s were"} added from other sites.`);
  parts.push("An AI summary of review themes wasn't available for this report.");
  return parts.join(" ");
}
