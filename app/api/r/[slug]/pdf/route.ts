import type { NextRequest } from "next/server";
import { HttpError } from "@/lib/api";
import { withPublic } from "@/lib/public-api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { requireEnv } from "@/lib/env";
import { findPublicAudit, getPublicReport } from "@/lib/audit/public";
import { getAsset } from "@/lib/audit/assets";
import { renderReportPdf } from "@/lib/pdf/report-pdf";

export const maxDuration = 60;

/** Screenshots are stored as WebP; react-pdf only draws JPEG and PNG. */
async function pdfImage(img: { mime: string; body: Buffer } | null): Promise<Buffer | null> {
  if (!img) return null;
  try {
    const { default: sharp } = await import("sharp");
    return await sharp(img.body).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return img.mime === "image/jpeg" || img.mime === "image/png" ? img.body : null;
  }
}

function fileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "website";
  return `${base}-audit-report.pdf`;
}

/** GET → the audit report as a PDF. Public: the 128-bit slug is the access key. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/r/[slug]/pdf">) {
  return withPublic(req, RATE_LIMITS.publicPdf, async () => {
    requireEnv("MONGODB_URI", "Reports need the database.");
    const { slug } = await ctx.params;
    const report = await getPublicReport(slug);
    const audit = report ? await findPublicAudit(slug) : null;
    if (!report || !audit) throw new HttpError(404, "Report not found");
    const screenshot = report.screenshots.mobile ? await pdfImage(await getAsset(audit._id, "screenshot-mobile")) : null;
    const pdf = await renderReportPdf(report, { reportUrl: new URL(`/r/${slug}`, req.nextUrl.origin).toString(), screenshot });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${req.nextUrl.searchParams.has("inline") ? "inline" : "attachment"}; filename="${fileName(report.name)}"`,
        "Cache-Control": "private, max-age=300",
        "X-Robots-Tag": "noindex",
      },
    });
  });
}
