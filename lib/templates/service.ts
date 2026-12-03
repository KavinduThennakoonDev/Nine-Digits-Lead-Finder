import { ObjectId, type WithId } from "mongodb";
import { HttpError } from "@/lib/http-error";
import { collections } from "@/lib/db/collections";
import { DEFAULT_TEMPLATES } from "./defaults";
import type { TemplateDoc, TemplateInput } from "@/types/misc";
import type { TemplateDTO } from "./fill";

function toDTO(t: WithId<TemplateDoc>): TemplateDTO {
  return {
    id: t._id.toHexString(),
    name: t.name,
    channel: t.channel,
    variant: t.variant,
    subject: t.channel === "email" ? (t.subject ?? "") : null,
    body: t.body,
    updatedAt: t.updatedAt.toISOString(),
    updatedBy: t.updatedBy ?? null,
  };
}

/** Lists templates; inserts the four defaults the first time if the collection is empty. */
export async function listTemplates(): Promise<TemplateDTO[]> {
  const c = await collections();
  let docs = await c.templates.find().sort({ channel: 1, variant: 1, name: 1 }).toArray();
  if (!docs.length) {
    const now = new Date();
    await c.templates.insertMany(DEFAULT_TEMPLATES.map((t) => ({ ...t, createdAt: now, updatedAt: now, updatedBy: null })));
    docs = await c.templates.find().sort({ channel: 1, variant: 1, name: 1 }).toArray();
  }
  return docs.map(toDTO);
}

function clean(input: TemplateInput): TemplateInput {
  return { ...input, subject: input.channel === "email" ? (input.subject?.trim() || null) : null };
}

export async function createTemplate(input: TemplateInput, by: string): Promise<TemplateDTO> {
  const c = await collections();
  const now = new Date();
  const doc: TemplateDoc = { ...clean(input), createdAt: now, updatedAt: now, updatedBy: by };
  const { insertedId } = await c.templates.insertOne(doc);
  return toDTO({ ...doc, _id: insertedId });
}

export async function updateTemplate(id: string, input: TemplateInput, by: string): Promise<TemplateDTO> {
  const c = await collections();
  const updated = await c.templates.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { ...clean(input), updatedAt: new Date(), updatedBy: by } },
    { returnDocument: "after" },
  );
  if (!updated) throw new HttpError(404, "Template not found");
  return toDTO(updated);
}

export async function deleteTemplate(id: string): Promise<void> {
  const c = await collections();
  const res = await c.templates.deleteOne({ _id: new ObjectId(id) });
  if (!res.deletedCount) throw new HttpError(404, "Template not found");
}

/** The fields the template preview needs from a business. */
export type PreviewBusiness = { id: string; name: string; category: string; city: string | null; website: string | null; email: string | null };

/**
 * Real saved businesses for the live preview: the top-scored one without a website
 * and the top-scored one with a website. Empty when nothing has been searched yet.
 */
export async function previewBusinesses(): Promise<PreviewBusiness[]> {
  const c = await collections();
  const projection = { name: 1, category: 1, city: 1, website: 1, emails: 1 } as const;
  const [none, some] = await Promise.all([
    c.businesses.find({ website: null }, { projection, sort: { leadScore: -1 }, limit: 1 }).toArray(),
    c.businesses.find({ website: { $ne: null } }, { projection, sort: { leadScore: -1 }, limit: 1 }).toArray(),
  ]);
  return [...none, ...some].map((b) => ({
    id: b._id.toHexString(),
    name: b.name,
    category: b.category,
    city: b.city ?? null,
    website: b.website ?? null,
    email: b.emails?.[0]?.value ?? null,
  }));
}
