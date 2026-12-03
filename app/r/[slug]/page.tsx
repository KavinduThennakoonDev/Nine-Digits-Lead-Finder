import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isDbConfigured } from "@/lib/mongodb";
import { getPublicReport } from "@/lib/audit/public";
import { Skeleton } from "@/components/ui/primitives";
import { PublicReportView } from "@/components/report/public-report";
import { ReportBeacon } from "@/components/report/report-beacon";

export const metadata: Metadata = {
  title: { absolute: "Website & online presence report · Nine Digits" },
  description: "A review of your website and online presence, prepared by Nine Digits.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

async function Report({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const report = isDbConfigured() ? await getPublicReport(slug) : null;
  if (!report) notFound();
  return (
    <>
      <PublicReportView r={report} />
      <ReportBeacon slug={slug} />
    </>
  );
}

export default function PublicReportPage({ params }: PageProps<"/r/[slug]">) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-10" aria-busy>
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-40 rounded-panel" />
          <Skeleton className="h-96 rounded-panel" />
        </main>
      }
    >
      <Report params={params} />
    </Suspense>
  );
}
