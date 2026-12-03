import { Suspense } from "react";
import type { Metadata } from "next";
import { Database } from "lucide-react";
import { requireUser } from "@/lib/auth-guard";
import { isDbConfigured } from "@/lib/mongodb";
import { env } from "@/lib/env";
import { listAudits } from "@/lib/audit/service";
import { EmptyState, Panel, Skeleton } from "@/components/ui/primitives";
import { AuditWorkspace } from "@/components/audit/audit-workspace";

export const metadata: Metadata = { title: "Website audit" };

async function AuditLoader() {
  await requireUser();
  if (!isDbConfigured()) {
    return (
      <Panel>
        <EmptyState icon={<Database className="size-5" />} title="Audits are stored in the database">
          Set <code>MONGODB_URI</code> in <code>.env.local</code> to run website audits.
        </EmptyState>
      </Panel>
    );
  }
  const initial = await listAudits({ limit: 50 });
  return <AuditWorkspace initial={initial} canLookup={Boolean(env().GOOGLE_PLACES_API_KEY)} />;
}

export default function AuditPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-24 sm:px-6">
      <h1 className="font-display text-3xl font-semibold">Website audit</h1>
      <p className="mt-1 text-sm text-ink-dim">Audit any business&apos;s website and online presence, then send the report as your opener.</p>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-[560px] rounded-panel" aria-busy />}>
          <AuditLoader />
        </Suspense>
      </div>
    </main>
  );
}
