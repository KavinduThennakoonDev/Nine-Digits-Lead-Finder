import { LogoMark } from "@/components/brand/logo";

export default function ReportNotFound() {
  return (
    <main className="mx-auto grid w-full max-w-md flex-1 place-items-center px-4 py-24 text-center">
      <div>
        <LogoMark className="mx-auto h-10" />
        <h1 className="mt-6 font-display text-2xl font-semibold">Report not found</h1>
        <p className="mt-2 text-sm text-ink-dim">This link may be mistyped, or the report is still being prepared. Please check the link you were sent.</p>
      </div>
    </main>
  );
}
