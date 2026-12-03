import { Noto_Sans_Sinhala } from "next/font/google";

// Sinhala reports: the browser may have no Sinhala font installed
const sinhala = Noto_Sans_Sinhala({ variable: "--font-sinhala", subsets: ["sinhala"], weight: ["400", "600", "700"], display: "swap" });

/** Prospect-facing pages: no app chrome, no login. */
export default function PublicReportLayout({ children }: LayoutProps<"/r">) {
  return <div className={`${sinhala.variable} flex min-h-dvh flex-col`}>{children}</div>;
}
