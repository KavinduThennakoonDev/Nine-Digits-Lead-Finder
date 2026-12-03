import { Suspense } from "react";
import type { Metadata } from "next";
import { Database } from "lucide-react";
import { requireUser } from "@/lib/auth-guard";
import { env } from "@/lib/env";
import { isDbConfigured } from "@/lib/mongodb";
import { listPipeline } from "@/lib/leads/service";
import { listTemplates } from "@/lib/templates/service";
import { EmptyState, Panel, Skeleton } from "@/components/ui/primitives";
import { PipelineBoard } from "@/components/pipeline/pipeline-board";

export const metadata: Metadata = { title: "Pipeline" };

async function PipelineLoader() {
  const user = await requireUser();
  if (!isDbConfigured()) {
    return (
      <Panel>
        <EmptyState icon={<Database className="size-5" />} title="The pipeline needs a database">
          Set <code>MONGODB_URI</code> in <code>.env.local</code> to save leads and track outreach.
        </EmptyState>
      </Panel>
    );
  }
  const [items, templates] = await Promise.all([listPipeline(), listTemplates().catch(() => [])]);
  return <PipelineBoard initialItems={items} templates={templates} me={{ email: user.email, name: user.name }} team={env().ALLOWED_EMAILS} />;
}

function PipelineSkeleton() {
  return (
    <div aria-busy className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-panel" />
        ))}
      </div>
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[60vh] w-72 shrink-0 rounded-panel" />
        ))}
      </div>
    </div>
  );
}

export default function PipelinePage() {
  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-10 pt-24 sm:px-6">
      <Suspense fallback={<PipelineSkeleton />}>
        <PipelineLoader />
      </Suspense>
    </main>
  );
}
