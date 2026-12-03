"use client";

import { useMemo, useState } from "react";
import type { BusinessDTO, LeadLabel } from "@/types/business";
import { haversineKm } from "@/lib/geo";

export type SortKey = "score" | "name" | "rating" | "distance" | "audit";

/** "any", "none" (not audited), a grade, or "DF" (D or F). */
export type AuditGradeFilter = "any" | "none" | "DF" | "A" | "B" | "C" | "D" | "F";

export type ResultFilters = {
  q: string;
  labels: LeadLabel[];
  hasPhone: boolean;
  hasEmail: boolean;
  website: "any" | "yes" | "no";
  minRating: number;
  category: string;
  auditGrade: AuditGradeFilter;
  sort: SortKey;
};

export const DEFAULT_FILTERS: ResultFilters = {
  q: "",
  labels: [],
  hasPhone: false,
  hasEmail: false,
  website: "any",
  minRating: 0,
  category: "all",
  auditGrade: "any",
  sort: "score",
};

export function useResultFilters(results: BusinessDTO[], center: { lat: number; lon: number } | null, initial: ResultFilters = DEFAULT_FILTERS) {
  const [filters, setFilters] = useState<ResultFilters>(initial);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const list = results.filter((b) => {
      if (q && !b.name.toLowerCase().includes(q) && !(b.address ?? "").toLowerCase().includes(q)) return false;
      if (filters.labels.length && !filters.labels.includes(b.leadLabel)) return false;
      if (filters.hasPhone && !b.phones.length && !b.socials.whatsapp) return false;
      if (filters.hasEmail && !b.emails.length) return false;
      if (filters.website === "yes" && !b.website) return false;
      if (filters.website === "no" && b.website) return false;
      if (filters.minRating && (b.rating ?? 0) < filters.minRating) return false;
      if (filters.category !== "all" && b.categoryKey !== filters.category) return false;
      if (filters.auditGrade !== "any") {
        const g = b.auditGrade;
        if (filters.auditGrade === "none" ? g !== null : filters.auditGrade === "DF" ? g !== "D" && g !== "F" : g !== filters.auditGrade) return false;
      }
      return true;
    });
    const dist = (b: BusinessDTO) =>
      center ? haversineKm(center, { lat: b.location.coordinates[1], lon: b.location.coordinates[0] }) : 0;
    const cmp: Record<SortKey, (a: BusinessDTO, b: BusinessDTO) => number> = {
      score: (a, b) => b.leadScore - a.leadScore || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
      rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0),
      distance: (a, b) => dist(a) - dist(b),
      // Weakest websites first (most to sell); not-audited last.
      audit: (a, b) => (a.auditScore ?? 101) - (b.auditScore ?? 101) || b.leadScore - a.leadScore,
    };
    return list.sort(cmp[filters.sort]);
  }, [results, filters, center]);

  const stats = useMemo(
    () => ({
      total: results.length,
      hot: results.filter((b) => b.leadLabel === "hot").length,
      noWebsite: results.filter((b) => !b.website).length,
      withEmail: results.filter((b) => b.emails.length > 0).length,
    }),
    [results],
  );

  const categories = useMemo(() => {
    const m = new Map<string, { label: string; count: number }>();
    for (const b of results) {
      const e = m.get(b.categoryKey);
      m.set(b.categoryKey, { label: b.category, count: (e?.count ?? 0) + 1 });
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [results]);

  const activeCount =
    (filters.q ? 1 : 0) +
    (filters.labels.length ? 1 : 0) +
    (filters.hasPhone ? 1 : 0) +
    (filters.hasEmail ? 1 : 0) +
    (filters.website !== "any" ? 1 : 0) +
    (filters.minRating ? 1 : 0) +
    (filters.category !== "all" ? 1 : 0) +
    (filters.auditGrade !== "any" ? 1 : 0);

  return { filters, setFilters, filtered, stats, categories, activeCount };
}
