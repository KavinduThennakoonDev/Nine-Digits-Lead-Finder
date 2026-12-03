import { Suspense } from "react";
import type { Metadata } from "next";
import { Database } from "lucide-react";
import { requireUser } from "@/lib/auth-guard";
import { isDbConfigured } from "@/lib/mongodb";
import { listTemplates, previewBusinesses } from "@/lib/templates/service";
import { EmptyState, Panel, Skeleton } from "@/components/ui/primitives";
import { TemplateEditor } from "@/components/templates/template-editor";

export const metadata: Metadata = { title: "Templates" };

async function TemplatesLoader() {
  const user = await requireUser();
  if (!isDbConfigured()) {
    return (
      <Panel>
        <EmptyState icon={<Database className="size-5" />} title="Templates are stored in the database">
          Set <code>MONGODB_URI</code> in <code>.env.local</code> to edit message templates.
        </EmptyState>
      </Panel>
    );
  }
  const [templates, samples] = await Promise.all([listTemplates(), previewBusinesses().catch(() => [])]);
  return <TemplateEditor initial={templates} samples={samples} myName={user.name} />;
}

export default function TemplatesPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-24 sm:px-6">
      <h1 className="font-display text-3xl font-semibold">Templates</h1>
      <p className="mt-1 text-sm text-ink-dim">
        WhatsApp and email messages with placeholders, in a version for businesses with and without a website.
      </p>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-[560px] rounded-panel" aria-busy />}>
          <TemplatesLoader />
        </Suspense>
      </div>
    </main>
  );
}
