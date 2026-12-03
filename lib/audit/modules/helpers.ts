import { MODULE_TITLES, type AuditModuleId, type Finding, type ModuleResult, type ModuleStatus, type Severity } from "@/types/audit";
import type { AuditContext, PageRecord } from "../context";

/** Points a finding takes off a module's 100 when it affects the whole site. */
export const SEVERITY_PENALTY: Record<Severity, number> = { critical: 35, high: 18, medium: 9, low: 4, info: 0 };

export const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export type FindingInput = Omit<Finding, "affectedUrls" | "evidence"> & {
  affectedUrls?: string[];
  evidence?: string | null;
  /** 0–1: share of pages affected; scales the penalty (default 1) */
  weight?: number;
};

export type WeightedFinding = Finding & { weight: number };

export function finding(f: FindingInput): WeightedFinding {
  return {
    id: f.id,
    severity: f.severity,
    title: f.title,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
    affectedUrls: [...new Set(f.affectedUrls ?? [])].slice(0, 25),
    evidence: f.evidence ?? null,
    weight: Math.max(0, Math.min(1, f.weight ?? 1)),
  };
}

/**
 * Turns findings into a 0–100 score. Penalties are scaled by how much of the
 * site is affected (a missing meta description on 1 of 25 pages costs far
 * less than on all of them), but any affected page costs at least a third.
 */
export function scoreFindings(findings: WeightedFinding[]): number {
  let score = 100;
  for (const f of findings) {
    const scale = f.weight === 0 ? 0 : 0.33 + 0.67 * f.weight;
    score -= SEVERITY_PENALTY[f.severity] * scale;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function statusFor(score: number | null): ModuleStatus {
  if (score === null) return "skipped";
  return score >= 80 ? "pass" : score >= 50 ? "warn" : "fail";
}

export function result(id: AuditModuleId, findings: WeightedFinding[], raw: Record<string, unknown> = {}, scoreOverride?: number): ModuleResult {
  const score = scoreOverride ?? scoreFindings(findings);
  const sorted = [...findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return {
    id,
    title: MODULE_TITLES[id],
    score,
    status: statusFor(score),
    skippedReason: null,
    findings: sorted.map((f) => ({ id: f.id, severity: f.severity, title: f.title, whyItMatters: f.whyItMatters, howToFix: f.howToFix, affectedUrls: f.affectedUrls, evidence: f.evidence })),
    raw,
  };
}

/** HTML pages that loaded (2xx with facts). */
export function htmlPages(ctx: AuditContext): Array<PageRecord & { facts: NonNullable<PageRecord["facts"]> }> {
  return (ctx.crawl?.pages ?? []).filter((p): p is PageRecord & { facts: NonNullable<PageRecord["facts"]> } => p.facts !== null);
}

/** Why there is nothing to analyse, or null when there is. */
export function noSiteReason(ctx: AuditContext): string | null {
  if (!ctx.startUrl) return "The business has no website to check.";
  if (!ctx.crawl) return "The website was not crawled.";
  if (ctx.crawl.state.error) return `The website could not be checked (${ctx.crawl.state.error}).`;
  if (!htmlPages(ctx).length) return "No pages could be loaded.";
  return null;
}

export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
