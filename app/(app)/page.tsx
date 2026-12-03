import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { providerAvailability } from "@/lib/env";
import { SEARCH_PROVIDERS } from "@/lib/search/types";
import { SearchExperience } from "@/components/search/search-experience";
import { requireUser } from "@/lib/auth-guard";
import { env } from "@/lib/env";
import { isDbConfigured } from "@/lib/mongodb";
import { listTemplates } from "@/lib/templates/service";

export const metadata: Metadata = { title: "Search" };

async function SearchLoader() {
  await connection();
  const available = providerAvailability();
  const providers = SEARCH_PROVIDERS.filter((p) => available[p]);
  const user = await requireUser();
  const outreachBase = isDbConfigured()
    ? { me: { email: user.email, name: user.name }, team: env().ALLOWED_EMAILS, templates: await listTemplates().catch(() => []) }
    : null;
  return <SearchExperience availableProviders={providers} outreachBase={outreachBase} />;
}

export default function SearchPage() {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<div className="min-h-dvh" aria-busy />}>
        <SearchLoader />
      </Suspense>
    </main>
  );
}
