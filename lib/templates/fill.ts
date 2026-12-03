import type { TemplateInput } from "@/types/misc";

export type TemplateDTO = TemplateInput & { id: string; updatedAt: string; updatedBy: string | null };

export type TemplateVars = { business: string; category: string; city: string; my_name: string; company: string };

export const COMPANY_NAME = "Nine Digits";

/** Replaces {business} {category} {city} {my_name} {company}. Unknown placeholders are left as typed. */
export function fillTemplate(text: string, vars: TemplateVars): string {
  return text.replace(/\{(business|category|city|my_name|company)\}/g, (_, k: keyof TemplateVars) => vars[k] || fallback(k));
}

function fallback(k: keyof TemplateVars): string {
  return { business: "your business", category: "business", city: "your area", my_name: "the Nine Digits team", company: COMPANY_NAME }[k];
}

export function varsFor(
  b: { name: string; category: string; city: string | null },
  myName: string | null,
): TemplateVars {
  return {
    business: b.name,
    category: b.category.toLowerCase(),
    city: b.city ?? "",
    my_name: myName ?? "",
    company: COMPANY_NAME,
  };
}

/** Best template for a channel: the variant matching whether the business has a website, else any. */
export function pickTemplate<T extends Pick<TemplateInput, "channel" | "variant">>(templates: T[], channel: TemplateInput["channel"], hasWebsite: boolean): T | null {
  const forChannel = templates.filter((t) => t.channel === channel);
  return forChannel.find((t) => t.variant === (hasWebsite ? "has_website" : "no_website")) ?? forChannel[0] ?? null;
}
