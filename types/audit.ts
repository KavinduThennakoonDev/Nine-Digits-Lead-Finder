import { z } from "zod";
import type { ObjectId } from "mongodb";
import type { QueueJob } from "@/lib/jobs/queue";

// ───────────────────────── modules & findings ─────────────────────────

export const AUDIT_MODULES = [
  "performance",
  "mobile",
  "onPageSeo",
  "technicalSeo",
  "brokenLinks",
  "security",
  "accessibility",
  "googleProfile",
  "reviewSites",
  "presence",
  "domainTrust",
  "competitors",
] as const;
export type AuditModuleId = (typeof AUDIT_MODULES)[number];

export const MODULE_TITLES: Record<AuditModuleId, string> = {
  performance: "Performance & page speed",
  mobile: "Mobile responsiveness",
  onPageSeo: "On-page SEO",
  technicalSeo: "Technical SEO",
  brokenLinks: "Broken links",
  security: "SSL & security",
  accessibility: "Accessibility",
  googleProfile: "Google Business Profile & reviews",
  reviewSites: "Other review sites",
  presence: "Online presence & tracking",
  domainTrust: "Domain & email trust",
  competitors: "Competitor snapshot",
};

export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FindingSchema = z.object({
  id: z.string(),
  severity: z.enum(SEVERITIES),
  title: z.string(),
  /** written for a business owner, not a developer */
  whyItMatters: z.string(),
  howToFix: z.string(),
  affectedUrls: z.array(z.string()).default([]),
  evidence: z.string().nullable().default(null),
});
export type Finding = z.infer<typeof FindingSchema>;

export const MODULE_STATUSES = ["pass", "warn", "fail", "skipped"] as const;
export type ModuleStatus = (typeof MODULE_STATUSES)[number];

export const ModuleResultSchema = z.object({
  id: z.enum(AUDIT_MODULES),
  title: z.string(),
  score: z.number().min(0).max(100).nullable(),
  status: z.enum(MODULE_STATUSES),
  /** why the module was skipped (missing key, unreachable site, …) */
  skippedReason: z.string().nullable().default(null),
  findings: z.array(FindingSchema).default([]),
  /** module-specific data for the report UI (metrics, tables) */
  raw: z.record(z.string(), z.unknown()).default({}),
});
export type ModuleResult = z.infer<typeof ModuleResultSchema>;

export function skippedModule(id: AuditModuleId, reason: string): ModuleResult {
  return { id, title: MODULE_TITLES[id], score: null, status: "skipped", skippedReason: reason, findings: [], raw: {} };
}

// ───────────────────────── scoring ─────────────────────────

export const SCORE_CATEGORIES = ["performance", "seo", "mobile", "security", "accessibility", "reviews", "presence"] as const;
export type ScoreCategory = (typeof SCORE_CATEGORIES)[number];

export const CATEGORY_TITLES: Record<ScoreCategory, string> = {
  performance: "Performance",
  seo: "SEO",
  mobile: "Mobile",
  security: "Security & SSL",
  accessibility: "Accessibility",
  reviews: "Reviews & Google profile",
  presence: "Online presence",
};

/** Default weights in percent (editable in Settings). */
export const DEFAULT_WEIGHTS: Record<ScoreCategory, number> = {
  performance: 20,
  seo: 25,
  mobile: 10,
  security: 10,
  accessibility: 10,
  reviews: 15,
  presence: 10,
};

export const GRADES = ["A", "B", "C", "D", "F"] as const;
export type Grade = (typeof GRADES)[number];

export type AuditScores = {
  overall: number | null;
  categories: Record<ScoreCategory, number | null>;
};

/** Stable facts from an audit that lead scoring uses (also stored on the business). */
export const AUDIT_FLAGS = [
  "site_down",
  "no_ssl",
  "mobile_fail",
  "slow",
  "meta_missing_most",
  "seo_fail",
  "broken_links",
  "no_analytics",
  "no_gbp",
  "low_rating",
  "few_reviews",
  "email_auth_missing",
] as const;
export type AuditFlag = (typeof AUDIT_FLAGS)[number];

// ───────────────────────── AI summary ─────────────────────────

export const AUDIT_LANGUAGES = ["en", "si"] as const;
export type AuditLanguage = (typeof AUDIT_LANGUAGES)[number];

export const AiSummarySchema = z.object({
  headline: z.string().min(1).max(200),
  summary: z.string().min(1).max(2000),
  topPriorities: z
    .array(z.object({ title: z.string().min(1).max(160), why: z.string().min(1).max(500), fix: z.string().min(1).max(500) }))
    .min(1)
    .max(5),
  /** short opening message for WhatsApp, ends where the report link is appended */
  whatsappIntro: z.string().min(1).max(700),
  reviewInsights: z.string().max(1200).nullable().default(null),
});
export type AiSummary = z.infer<typeof AiSummarySchema>;
export type AiProviderId = "gemini" | "groq" | "rules";

/** Which provider wrote the summary, tokens used, and why earlier providers were skipped. */
export type AiMeta = {
  provider: AiProviderId;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  attempts: Array<{ provider: AiProviderId; error: string }>;
  language: AuditLanguage;
  generatedAt: Date;
};

// ───────────────────────── documents ─────────────────────────

export const AUDIT_STATUSES = ["queued", "running", "done", "failed"] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export type AuditInput = {
  url: string | null;
  name: string | null;
  city: string | null;
  placeId: string | null;
};

export type AuditOptions = {
  competitors: boolean;
  maxPages: number;
  language: AuditLanguage;
};

/** Who was audited, copied onto the audit so lists don't need the business record. */
export type AuditSubject = { name: string; category: string; categoryKey: string; city: string | null };

export type AuditDoc = {
  businessId: ObjectId | null;
  subject: AuditSubject;
  input: AuditInput;
  options: AuditOptions;
  /** homepage after redirects; null until crawled or when there is no website */
  finalUrl: string | null;
  /** host without "www.", used for the 24 h cache */
  domain: string | null;
  status: AuditStatus;
  modules: Partial<Record<AuditModuleId, ModuleResult>>;
  scores: AuditScores | null;
  grade: Grade | null;
  flags: AuditFlag[];
  ai: AiSummary | null;
  aiProvider: AiProviderId | null;
  aiMeta: AiMeta | null;
  /** review text pasted / uploaded by staff for the AI to analyse */
  pastedReviews: string | null;
  hasScreenshots: boolean;
  /** unguessable id for the public report URL /r/[slug] */
  publicSlug: string;
  /** the audit of the same business this one re-runs (before/after comparison) */
  previousAuditId: ObjectId | null;
  error: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  /** prospect views of the public report (staff and link-preview bots excluded) */
  viewCount?: number;
  firstViewedAt?: Date | null;
  lastViewedAt?: Date | null;
};

/** Steps run one per call, so each fits the serverless time limit. */
export const AUDIT_STEPS = [
  "resolve",
  "crawl",
  "links",
  "security",
  "domain",
  "psiMobile",
  "psiDesktop",
  "google",
  "competitors",
  "analyse",
  "summary",
] as const;
export type AuditStepId = (typeof AUDIT_STEPS)[number];
export const STEP_STATUSES = ["pending", "running", "done", "skipped", "failed"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export type AuditStep = { id: AuditStepId; status: StepStatus; attempts: number; error: string | null };

export type AuditJobDoc = QueueJob & {
  auditId: ObjectId;
  businessId: ObjectId | null;
  steps: AuditStep[];
  /** step-to-step state (crawl frontier, page facts, link-check position); plain JSON */
  cursor: Record<string, unknown>;
  requestedBy: string | null;
};

export type AuditAssetKind = "screenshot-mobile" | "screenshot-desktop";
export type AuditAssetDoc = {
  auditId: ObjectId;
  kind: AuditAssetKind;
  mime: string;
  /** base64, already compressed */
  data: string;
  bytes: number;
  createdAt: Date;
};

export type ReportViewDoc = {
  auditId: ObjectId;
  businessId: ObjectId | null;
  viewedAt: Date;
  userAgent: string | null;
  /** ISO country code from the hosting platform's geo header; IPs are not stored */
  country: string | null;
};

export type NotificationDoc = {
  recipient: string;
  type: "report_opened";
  auditId: ObjectId;
  businessId: ObjectId | null;
  title: string;
  createdAt: Date;
  readAt: Date | null;
};

// ───────────────────────── settings ─────────────────────────

export const SettingsSchema = z.object({
  weights: z.record(z.enum(SCORE_CATEGORIES), z.number().min(0).max(100)),
  aiLanguage: z.enum(AUDIT_LANGUAGES),
  audit: z.object({
    maxPages: z.number().int().min(1).max(100),
    maxLinkChecks: z.number().int().min(0).max(300),
    bulkLimit: z.number().int().min(1).max(20),
    cacheHours: z.number().int().min(0).max(168),
    dailyAuditLimit: z.number().int().min(1).max(1000),
  }),
});
export type AppSettings = z.infer<typeof SettingsSchema>;
export type SettingsDoc = AppSettings & { _id: "app"; updatedAt: Date; updatedBy: string | null };

export const DEFAULT_SETTINGS: AppSettings = {
  weights: DEFAULT_WEIGHTS,
  aiLanguage: "en",
  audit: { maxPages: 25, maxLinkChecks: 300, bulkLimit: 20, cacheHours: 24, dailyAuditLimit: 100 },
};

// ───────────────────────── API shapes ─────────────────────────

/** Live progress of one audit, polled by the drawer, results panel and /audit. */
export type AuditProgress = {
  auditId: string;
  businessId: string | null;
  status: AuditStatus;
  steps: Array<{ id: AuditStepId; status: StepStatus }>;
  grade: Grade | null;
  overall: number | null;
  error: string | null;
};

/** An audit as sent to the browser. `modules` is omitted in lists. */
export type AuditDTO = {
  id: string;
  businessId: string | null;
  subject: AuditSubject;
  input: AuditInput;
  options: AuditOptions;
  finalUrl: string | null;
  domain: string | null;
  status: AuditStatus;
  scores: AuditScores | null;
  grade: Grade | null;
  flags: AuditFlag[];
  ai: AiSummary | null;
  aiProvider: AiProviderId | null;
  hasScreenshots: boolean;
  publicSlug: string;
  previousAuditId: string | null;
  error: string | null;
  createdBy: string;
  createdAt: string;
  completedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  /** the audit this one re-ran, for before/after (only on single-audit reads) */
  previous?: AuditComparison | null;
  modules?: Partial<Record<AuditModuleId, ModuleResult>>;
  steps?: AuditProgress["steps"];
};

export const STEP_LABELS: Record<AuditStepId, string> = {
  resolve: "Preparing",
  crawl: "Reading the website",
  links: "Checking links",
  security: "SSL & security",
  domain: "Domain & email",
  psiMobile: "Mobile speed test",
  psiDesktop: "Desktop speed test",
  google: "Google listing",
  competitors: "Competitors",
  analyse: "Scoring",
  summary: "Writing the summary",
};

/** Scores of the previous audit of the same business, for "before / after". */
export type AuditComparison = {
  id: string;
  completedAt: string | null;
  grade: Grade | null;
  overall: number | null;
  categories: Record<ScoreCategory, number | null>;
  /** findings fixed since then (present before, gone now) */
  fixed: string[];
  /** new findings since then */
  added: string[];
};
