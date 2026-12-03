import type { AuditComparison, AuditDoc, AuditModuleId, ModuleResult } from "@/types/audit";

type Scored = Pick<AuditDoc, "grade" | "scores" | "modules" | "completedAt"> & { _id: { toHexString(): string } };

/** Problem titles per audit, keyed by module + finding id so wording changes don't count as "fixed". */
function problems(modules: Partial<Record<AuditModuleId, ModuleResult>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of Object.values(modules)) {
    if (!m || m.status === "skipped") continue;
    for (const f of m.findings) if (f.severity !== "info") out.set(`${m.id}:${f.id}`, f.title);
  }
  return out;
}

/**
 * Before/after between an audit and the one it re-ran. Only modules checked in
 * both audits count, so a section that wasn't checked this time (e.g. no API
 * key) isn't reported as "fixed".
 */
export function compareAudits(prev: Scored, cur: Pick<AuditDoc, "modules">): AuditComparison {
  const both = new Set(
    (Object.keys(cur.modules) as AuditModuleId[]).filter((id) => cur.modules[id]?.status !== "skipped" && prev.modules[id] && prev.modules[id]!.status !== "skipped"),
  );
  const keep = (m: Map<string, string>) => new Map([...m].filter(([k]) => both.has(k.split(":")[0] as AuditModuleId)));
  const before = keep(problems(prev.modules));
  const after = keep(problems(cur.modules));
  return {
    id: prev._id.toHexString(),
    completedAt: prev.completedAt?.toISOString() ?? null,
    grade: prev.grade,
    overall: prev.scores?.overall ?? null,
    categories: prev.scores?.categories ?? { performance: null, seo: null, mobile: null, security: null, accessibility: null, reviews: null, presence: null },
    fixed: [...before].filter(([k]) => !after.has(k)).map(([, t]) => t),
    added: [...after].filter(([k]) => !before.has(k)).map(([, t]) => t),
  };
}
