import type { AuditModuleId, ModuleResult } from "@/types/audit";
import type { CrawledPage, CrawlState } from "@/lib/crawler/crawl";
import type { LinkCheckState } from "@/lib/crawler/link-check";
import type { PageFacts } from "./page-facts";
import type { TechnicalProbe } from "./probes/technical";
import type { TlsProbe } from "./probes/tls";
import type { PsiStrategy, PsiSummary } from "./psi";
import type { AuditAssetKind } from "@/types/audit";
import type { AuditBusiness } from "./business";
import type { GoogleProfileProbe } from "./probes/google-profile";
import type { DomainProbe } from "./probes/domain";
import type { CompetitorProbe } from "./probes/competitors";

/** A crawled page as stored between steps (response headers kept only for the homepage). */
export type PageRecord = CrawledPage<PageFacts>;

/**
 * Everything the gathering steps collected. Every audit module reads from this
 * one object and never does I/O itself, so modules are pure and testable with
 * fixtures. Missing data means the gathering step was skipped or failed: the
 * module then returns `skipped` with a reason.
 */
export type AuditContext = {
  now: Date;
  /** what was audited (normalised); null when the business has no website */
  startUrl: string | null;
  crawl: { state: Omit<CrawlState, "queue" | "seen">; pages: PageRecord[] } | null;
  links: LinkCheckState | null;
  tls: TlsProbe | null;
  technical: TechnicalProbe | null;
  /** PageSpeed Insights, one summary per strategy; `errors` explains a missing one */
  psi: { mobile: PsiSummary | null; desktop: PsiSummary | null; errors: Partial<Record<PsiStrategy, string>>; screenshots: AuditAssetKind[] } | null;
  /** the business being audited; null for a bare URL audit */
  business: AuditBusiness | null;
  google: GoogleProfileProbe | null;
  domain: DomainProbe | null;
  /** null = competitor snapshot not requested */
  competitors: CompetitorProbe | null;
  /** review text pasted or uploaded by staff */
  pastedReviews: string | null;
};

/** Same interface for every module in lib/audit/modules/. */
export type AuditModule = {
  id: AuditModuleId;
  analyze(ctx: AuditContext): ModuleResult;
};
