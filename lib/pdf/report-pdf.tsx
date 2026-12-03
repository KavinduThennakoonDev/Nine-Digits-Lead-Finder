import path from "node:path";
import { Document, Font, Image, Link, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Grade } from "@/types/audit";
import type { PublicReport } from "@/lib/audit/public";
import { reportText } from "@/lib/audit/report-text";

/**
 * The audit report as an A4 PDF (same content as /r/[slug]). Noto Sans with a
 * Noto Sans Sinhala fallback, so Sinhala summaries render correctly.
 */

const FONT_DIR = path.join(process.cwd(), "lib", "pdf", "fonts");
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  Font.register({
    family: "NotoSans",
    fonts: [
      { src: path.join(FONT_DIR, "NotoSans-Regular.ttf") },
      { src: path.join(FONT_DIR, "NotoSans-Bold.ttf"), fontWeight: 700 },
    ],
  });
  Font.register({
    family: "NotoSansSinhala",
    fonts: [
      { src: path.join(FONT_DIR, "NotoSansSinhala-Regular.ttf") },
      { src: path.join(FONT_DIR, "NotoSansSinhala-Bold.ttf"), fontWeight: 700 },
    ],
  });
  // Don't hyphenate (breaks Sinhala and URLs oddly).
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

const ORANGE = "#ff7300";
const INK = "#0f172a";
const DIM = "#475569";
const MUTE = "#64748b";
const LINE = "#e2e8f0";
const GRADE_COLOR: Record<Grade, string> = { A: "#047857", B: "#059669", C: "#b45309", D: "#c2410c", F: "#b91c1c" };
const toneFor = (s: number): Grade => (s >= 90 ? "A" : s >= 80 ? "B" : s >= 65 ? "C" : s >= 50 ? "D" : "F");
const SEV_COLOR = { critical: "#b91c1c", high: "#dc2626", medium: "#b45309", low: "#0369a1", info: MUTE } as const;

const s = StyleSheet.create({
  page: { fontFamily: ["NotoSans", "NotoSansSinhala"], fontSize: 9.5, color: INK, paddingTop: 36, paddingBottom: 48, paddingHorizontal: 40, lineHeight: 1.45 },
  // Sinhala first: with NotoSans first, ZWJ conjuncts (ශ්‍රී, ප්‍ර) split across fonts and break
  pageSi: { fontFamily: ["NotoSansSinhala", "NotoSans"] },
  brand: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 2, borderBottomColor: ORANGE, paddingBottom: 8, marginBottom: 16 },
  brandName: { fontSize: 13, fontWeight: 700 },
  brandDot: { color: ORANGE },
  muted: { color: MUTE },
  h1: { fontSize: 18, fontWeight: 700, lineHeight: 1.25, marginBottom: 4 },
  h2: { fontSize: 12, fontWeight: 700, marginTop: 16, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center" },
  gradeBox: { width: 64, height: 64, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center", marginRight: 14 },
  gradeLetter: { fontSize: 30, fontWeight: 700 },
  meterRow: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  meterLabel: { width: 175, color: DIM },
  meterTrack: { flex: 1, height: 6, backgroundColor: "#f1f5f9", borderRadius: 3 },
  meterValue: { width: 66, textAlign: "right", fontWeight: 700 },
  box: { borderWidth: 1, borderColor: LINE, borderRadius: 6, padding: 10, marginBottom: 8 },
  finding: { borderLeftWidth: 3, paddingLeft: 8, marginBottom: 8 },
  chip: { fontSize: 7.5, fontWeight: 700, textTransform: "uppercase" },
  small: { fontSize: 8, color: MUTE },
  table: { borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE },
  td: { padding: 4, flex: 1 },
  footer: { position: "absolute", bottom: 22, left: 40, right: 40, fontSize: 7.5, color: MUTE, flexDirection: "row", justifyContent: "space-between" },
});

function Meter({ label, score, notChecked }: { label: string; score: number | null; notChecked: string }) {
  return (
    <View style={s.meterRow}>
      <Text style={s.meterLabel}>{label}</Text>
      <View style={s.meterTrack}>{score !== null && <View style={{ width: `${Math.max(2, score)}%`, height: 6, borderRadius: 3, backgroundColor: GRADE_COLOR[toneFor(score)] }} />}</View>
      <Text style={[s.meterValue, score === null ? { color: MUTE, fontWeight: 400, fontSize: 8 } : {}]}>{score === null ? notChecked : score}</Text>
    </View>
  );
}

export function ReportDocument({ r, reportUrl, screenshot }: { r: PublicReport; reportUrl: string; screenshot: Buffer | null }) {
  const t = reportText(r.language);
  const date = new Date(r.completedAt).toLocaleDateString(r.language === "si" ? "si-LK" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
  const sections = r.sections.filter((x) => x.checked && x.findings.some((f) => f.severity !== "info"));
  return (
    <Document title={`${t.title}: ${r.name}`} author="Nine Digits" creator="Nine Digits Lead Finder" language={r.language === "si" ? "si" : "en"}>
      <Page size="A4" style={[s.page, r.language === "si" ? s.pageSi : {}]} wrap>
        <View style={s.brand} fixed>
          <Text style={s.brandName}>
            Nine Digits<Text style={s.brandDot}>.</Text>
          </Text>
          <Text style={s.muted}>{t.title}</Text>
        </View>

        <View style={[s.row, { marginBottom: 12 }]}>
          {r.grade && (
            <View style={[s.gradeBox, { borderColor: GRADE_COLOR[r.grade] }]}>
              <Text style={[s.gradeLetter, { color: GRADE_COLOR[r.grade] }]}>{r.grade}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={s.small}>{t.preparedFor}</Text>
            <Text style={s.h1}>{r.name}</Text>
            <Text style={s.muted}>{[r.category, r.city, r.website?.replace(/^https?:\/\//, "").replace(/\/$/, "")].filter(Boolean).join(" · ")}</Text>
            <Text style={[s.muted, { marginTop: 2 }]}>
              {r.overall !== null ? `${t.overall}: ${r.overall}/100${r.grade ? ` (${t.grade[r.grade]})` : ""} · ` : ""}
              {date}
            </Text>
          </View>
        </View>

        {r.ai && (
          <View style={s.box}>
            <Text style={{ fontWeight: 700, fontSize: 11, marginBottom: 4 }}>{r.ai.headline}</Text>
            <Text style={{ color: DIM }}>{r.ai.summary}</Text>
          </View>
        )}

        <View style={{ flexDirection: "row", gap: 14 }}>
          <View style={{ flex: 1 }}>
            <Text style={s.h2}>{t.scores}</Text>
            {r.categories.map((c) => (
              <Meter key={c.key} label={t.category[c.key]} score={c.score} notChecked={t.notChecked} />
            ))}
            {r.google && (
              <Text style={[s.muted, { marginTop: 6 }]}>
                {r.google.found ? `${t.google}: ${r.google.rating ?? "–"}★ (${r.google.reviewCount ?? 0})` : t.googleMissing}
              </Text>
            )}
          </View>
          {screenshot && (
            <View style={{ width: 110, marginTop: 16 }}>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img; PDFs have no alt attribute */}
              <Image src={screenshot} style={{ width: 110, borderWidth: 1, borderColor: LINE, borderRadius: 4 }} />
              <Text style={[s.small, { marginTop: 2 }]}>{t.screenshot}</Text>
            </View>
          )}
        </View>

        {r.previous && (
          <View wrap={false}>
            <Text style={s.h2}>{t.progress}</Text>
            <Text style={s.muted}>
              {t.previously}: {r.previous.overall ?? "–"}/100 {r.previous.grade ? `(${r.previous.grade})` : ""} » {r.overall ?? "–"}/100 {r.grade ? `(${r.grade})` : ""}
            </Text>
            {r.previous.fixed.length > 0 && <Text style={{ marginTop: 3 }}>{`${t.fixedSince}: ${r.previous.fixed.slice(0, 8).join("; ")}`}</Text>}
            {r.previous.added.length > 0 && <Text style={{ marginTop: 3 }}>{`${t.newSince}: ${r.previous.added.slice(0, 8).join("; ")}`}</Text>}
          </View>
        )}

        {r.ai && r.ai.topPriorities.length > 0 && (
          <View>
            <Text style={s.h2}>{t.priorities}</Text>
            {r.ai.topPriorities.map((p, i) => (
              <View key={i} style={{ marginBottom: 6 }} wrap={false}>
                <Text style={{ fontWeight: 700 }}>
                  {i + 1}. {p.title}
                </Text>
                <Text style={{ color: DIM }}>{p.why}</Text>
                <Text>
                  <Text style={{ fontWeight: 700 }}>{t.fix}: </Text>
                  {p.fix}
                </Text>
              </View>
            ))}
          </View>
        )}

        {r.ai?.reviewInsights && (
          <View wrap={false}>
            <Text style={s.h2}>{t.reviews}</Text>
            <Text style={{ color: DIM }}>{r.ai.reviewInsights}</Text>
          </View>
        )}

        {r.competitors.length > 0 && (
          <View wrap={false}>
            <Text style={s.h2}>{t.competitors}</Text>
            <View style={s.table}>
              <View style={[s.tr, { backgroundColor: "#f8fafc" }]}>
                {t.competitorCols.map((h, i) => (
                  <Text key={h} style={[s.td, { fontWeight: 700, flex: i === 0 ? 2.2 : 1 }]}>
                    {h}
                  </Text>
                ))}
              </View>
              {[{ name: r.name, rating: r.google?.rating ?? null, reviewCount: r.google?.reviewCount ?? null, hasWebsite: Boolean(r.website), mobileSpeed: r.categories.find((c) => c.key === "performance")?.score ?? null, me: true }, ...r.competitors.map((c) => ({ ...c, me: false }))].map((c, i) => (
                <View key={i} style={[s.tr, c.me ? { backgroundColor: "#fff7ed" } : {}]}>
                  <Text style={[s.td, { flex: 2.2, fontWeight: c.me ? 700 : 400 }]}>{c.name}</Text>
                  <Text style={s.td}>{c.rating ?? "–"}</Text>
                  <Text style={s.td}>{c.reviewCount ?? "–"}</Text>
                  <Text style={s.td}>{c.hasWebsite ? "✓" : "–"}</Text>
                  <Text style={s.td}>{c.mobileSpeed ?? "–"}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        <Text style={s.h2} break={sections.length > 0}>
          {t.found}
        </Text>
        {sections.map((sec) => (
          <View key={sec.id} style={{ marginBottom: 6 }}>
            <Text style={{ fontWeight: 700, fontSize: 10.5, marginBottom: 4 }} minPresenceAhead={60}>
              {sec.title}
              {sec.score !== null ? `  ·  ${sec.score}/100` : ""}
            </Text>
            {sec.findings
              .filter((f) => f.severity !== "info")
              .map((f, i) => (
                <View key={i} style={[s.finding, { borderLeftColor: SEV_COLOR[f.severity] }]} wrap={false}>
                  <Text>
                    <Text style={[s.chip, { color: SEV_COLOR[f.severity] }]}>{t.severity[f.severity]}  </Text>
                    <Text style={{ fontWeight: 700 }}>{f.title}</Text>
                  </Text>
                  <Text style={{ color: DIM }}>{f.why}</Text>
                  <Text>
                    <Text style={{ fontWeight: 700 }}>{t.fix}: </Text>
                    {f.fix}
                  </Text>
                  {f.pages.length > 0 && <Text style={s.small}>{`${t.pages}: ${f.pages.join(", ")}${f.morePages ? ` +${f.morePages}` : ""}`}</Text>}
                </View>
              ))}
          </View>
        ))}
        {sections.length === 0 && <Text style={s.muted}>{t.noProblems}</Text>}

        <Text style={[s.small, { marginTop: 14 }]}>{t.footer}</Text>
        <Link src={reportUrl} style={[s.small, { color: ORANGE }]}>
          {reportUrl}
        </Link>

        <View style={s.footer} fixed>
          <Text>{t.preparedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderReportPdf(r: PublicReport, opts: { reportUrl: string; screenshot: Buffer | null }): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<ReportDocument r={r} reportUrl={opts.reportUrl} screenshot={opts.screenshot} />);
}
