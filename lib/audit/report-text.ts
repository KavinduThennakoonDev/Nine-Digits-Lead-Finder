import type { AuditLanguage, Grade, ScoreCategory, Severity } from "@/types/audit";

/**
 * Fixed labels of the public report and PDF, in the audit's language. The AI
 * summary is already in that language; finding texts are English.
 */
export type ReportText = {
  title: string;
  preparedFor: string;
  preparedBy: string;
  overall: string;
  scores: string;
  summary: string;
  priorities: string;
  why: string;
  fix: string;
  found: string;
  noProblems: string;
  notChecked: string;
  reviews: string;
  google: string;
  googleMissing: string;
  competitors: string;
  competitorCols: [string, string, string, string, string];
  progress: string;
  fixedSince: string;
  newSince: string;
  previously: string;
  downloadPdf: string;
  screenshot: string;
  pages: string;
  footer: string;
  grade: Record<Grade, string>;
  severity: Record<Severity, string>;
  category: Record<ScoreCategory, string>;
};

const en: ReportText = {
  title: "Website & online presence report",
  preparedFor: "Prepared for",
  preparedBy: "Prepared by Nine Digits",
  overall: "Overall score",
  scores: "Scores by area",
  summary: "Summary",
  priorities: "Top priorities",
  why: "Why it matters",
  fix: "How to fix",
  found: "What we found",
  noProblems: "No problems found here.",
  notChecked: "Not checked",
  reviews: "What reviewers say",
  google: "Google rating",
  googleMissing: "No Google Business Profile found",
  competitors: "Nearby competitors",
  competitorCols: ["Business", "Rating", "Reviews", "Website", "Mobile speed"],
  progress: "Progress since the last check",
  fixedSince: "Fixed since then",
  newSince: "New since then",
  previously: "Previously",
  downloadPdf: "Download PDF",
  screenshot: "Your homepage on a phone",
  pages: "Pages",
  footer: "This report was generated automatically from public information about your website and online listings.",
  grade: { A: "Excellent", B: "Good", C: "Needs work", D: "Poor", F: "Failing" },
  severity: { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Note" },
  category: { performance: "Speed", seo: "SEO", mobile: "Mobile", security: "Security & SSL", accessibility: "Accessibility", reviews: "Reviews & Google profile", presence: "Online presence" },
};

const si: ReportText = {
  title: "වෙබ් අඩවිය සහ ඔන්ලයින් පැවැත්ම පිළිබඳ වාර්තාව",
  preparedFor: "සඳහා සකස් කළේ",
  preparedBy: "Nine Digits විසින් සකස් කරන ලදී",
  overall: "සමස්ත ලකුණු",
  scores: "ක්ෂේත්‍ර අනුව ලකුණු",
  summary: "සාරාංශය",
  priorities: "ප්‍රධාන ප්‍රමුඛතා",
  why: "එය වැදගත් වන්නේ ඇයි",
  fix: "විසඳන ආකාරය",
  found: "අපට හමු වූ දේ",
  noProblems: "මෙහි ගැටලු හමු නොවීය.",
  notChecked: "පරීක්ෂා නොකළ",
  reviews: "සමාලෝචකයින් පවසන දේ",
  google: "Google ශ්‍රේණිගත කිරීම",
  googleMissing: "Google Business Profile එකක් හමු නොවීය",
  competitors: "අසල තරඟකරුවන්",
  competitorCols: ["ව්‍යාපාරය", "ශ්‍රේණිය", "සමාලෝචන", "වෙබ් අඩවිය", "ජංගම වේගය"],
  progress: "පසුගිය පරීක්ෂාවෙන් පසු ප්‍රගතිය",
  fixedSince: "එතැන් සිට විසඳූ දේ",
  newSince: "එතැන් සිට අලුතින් ඇති වූ දේ",
  previously: "පෙර",
  downloadPdf: "PDF බාගන්න",
  screenshot: "දුරකථනයක ඔබගේ මුල් පිටුව",
  pages: "පිටු",
  footer: "මෙම වාර්තාව ඔබගේ වෙබ් අඩවිය සහ ඔන්ලයින් ලැයිස්තු පිළිබඳ පොදු තොරතුරු මත ස්වයංක්‍රීයව සකස් කරන ලදී.",
  grade: { A: "විශිෂ්ටයි", B: "හොඳයි", C: "වැඩිදියුණු කළ යුතුයි", D: "දුර්වලයි", F: "අසමත්" },
  severity: { critical: "ඉතා බරපතල", high: "ඉහළ", medium: "මධ්‍යම", low: "අඩු", info: "සටහන" },
  category: { performance: "වේගය", seo: "SEO", mobile: "ජංගම", security: "ආරක්ෂාව සහ SSL", accessibility: "ප්‍රවේශ්‍යතාව", reviews: "සමාලෝචන සහ Google පැතිකඩ", presence: "ඔන්ලයින් පැවැත්ම" },
};

export function reportText(lang: AuditLanguage): ReportText {
  return lang === "si" ? si : en;
}
