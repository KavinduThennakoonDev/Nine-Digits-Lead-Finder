import { ObjectId, type WithId } from "mongodb";
import { HttpError } from "@/lib/http-error";
import { collections } from "@/lib/db/collections";
import { toBusinessDTO } from "@/lib/db/dto";
import type { BusinessDoc, BusinessDTO } from "@/types/business";
import type { Channel, LeadDoc, LeadDTO, LeadStatus, LeadSummary, LeadUpdate } from "@/types/lead";

export type PipelineItem = { lead: LeadDTO; business: BusinessDTO };

const CHANNEL_LABEL: Record<string, string> = { whatsapp: "WhatsApp", email: "Email", phone: "Phone call" };

export function toLeadDTO(l: WithId<LeadDoc>): LeadDTO {
  return {
    id: l._id.toHexString(),
    businessId: l.businessId.toHexString(),
    status: l.status,
    owner: l.owner ?? null,
    notes: (l.notes ?? []).map((n) => ({ ...n, at: n.at.toISOString() })),
    followUpAt: l.followUpAt ? l.followUpAt.toISOString() : null,
    lastContactedAt: l.lastContactedAt ? l.lastContactedAt.toISOString() : null,
    channel: l.channel ?? null,
    doNotContact: Boolean(l.doNotContact),
    history: (l.history ?? []).map((h) => ({ ...h, at: h.at.toISOString() })),
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

export function toLeadSummary(l: LeadDTO): LeadSummary {
  return { id: l.id, businessId: l.businessId, status: l.status, doNotContact: l.doNotContact, owner: l.owner, lastContactedAt: l.lastContactedAt };
}

function newLead(businessId: ObjectId, by: string, now: Date, action: string): LeadDoc {
  return {
    businessId,
    status: "New",
    owner: by.includes("@") ? by : null,
    notes: [],
    followUpAt: null,
    lastContactedAt: null,
    channel: null,
    doNotContact: false,
    history: [{ at: now, by, action }],
    createdAt: now,
    updatedAt: now,
  };
}

export async function listPipeline(filter: { owner?: string | null } = {}): Promise<PipelineItem[]> {
  const c = await collections();
  const match: Record<string, unknown> = {};
  if (filter.owner === "unassigned") match.owner = null;
  else if (filter.owner) match.owner = filter.owner;
  const rows = await c.leads
    .aggregate<WithId<LeadDoc> & { business: WithId<BusinessDoc>[] }>([
      { $match: match },
      { $sort: { updatedAt: -1 } },
      { $limit: 2000 },
      { $lookup: { from: "businesses", localField: "businessId", foreignField: "_id", as: "business" } },
    ])
    .toArray();
  return rows.filter((r) => r.business[0]).map(({ business, ...lead }) => ({ lead: toLeadDTO(lead), business: toBusinessDTO(business[0]) }));
}

export async function leadsForBusinesses(ids: ObjectId[]): Promise<LeadSummary[]> {
  if (!ids.length) return [];
  const c = await collections();
  const docs = await c.leads.find({ businessId: { $in: ids } }).toArray();
  return docs.map((d) => toLeadSummary(toLeadDTO(d)));
}

/** "Save to pipeline": creates New leads; existing leads are left as they are. */
export async function saveToPipeline(ids: ObjectId[], by: string): Promise<{ created: number; leads: LeadSummary[] }> {
  const c = await collections();
  const existing = await c.businesses.find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray();
  const now = new Date();
  let created = 0;
  if (existing.length) {
    const res = await c.leads.bulkWrite(
      existing.map((b) => ({
        updateOne: { filter: { businessId: b._id }, update: { $setOnInsert: newLead(b._id, by, now, "Saved to pipeline") }, upsert: true },
      })),
      { ordered: false },
    );
    created = res.upsertedCount;
  }
  return { created, leads: await leadsForBusinesses(existing.map((b) => b._id)) };
}

export async function updateLead(id: string, patch: LeadUpdate, by: string): Promise<LeadDTO> {
  const c = await collections();
  const lead = await c.leads.findOne({ _id: new ObjectId(id) });
  if (!lead) throw new HttpError(404, "Lead not found");
  const now = new Date();
  const set: Partial<LeadDoc> = { updatedAt: now };
  const history: LeadDoc["history"] = [];
  const push: Record<string, unknown> = {};

  if (patch.status && patch.status !== lead.status) {
    set.status = patch.status;
    history.push({ at: now, by, action: `Status: ${lead.status} → ${patch.status}` });
    if (patch.status === "Won" || patch.status === "Lost") set.followUpAt = null;
  }
  if (patch.owner !== undefined && patch.owner !== lead.owner) {
    set.owner = patch.owner;
    history.push({ at: now, by, action: patch.owner ? `Assigned to ${patch.owner}` : "Unassigned" });
  }
  if (patch.followUpAt !== undefined) {
    const next = patch.followUpAt ? new Date(patch.followUpAt) : null;
    if ((next?.getTime() ?? null) !== (lead.followUpAt?.getTime() ?? null)) {
      set.followUpAt = next;
      history.push({ at: now, by, action: next ? `Follow-up set for ${next.toISOString().slice(0, 10)}` : "Follow-up cleared" });
    }
  }
  if (patch.doNotContact !== undefined && patch.doNotContact !== lead.doNotContact) {
    set.doNotContact = patch.doNotContact;
    history.push({ at: now, by, action: patch.doNotContact ? "Marked do not contact (opt-out)" : "Do-not-contact removed" });
  }
  if (patch.note) {
    push.notes = { at: now, by, text: patch.note };
    history.push({ at: now, by, action: "Added a note" });
  }
  if (history.length) push.history = { $each: history };

  const updated = await c.leads.findOneAndUpdate(
    { _id: lead._id },
    { $set: set, ...(Object.keys(push).length ? { $push: push as never } : {}) },
    { returnDocument: "after" },
  );
  if (!updated) throw new HttpError(404, "Lead not found");
  return toLeadDTO(updated);
}

/**
 * Logs a WhatsApp / email / call click: adds a history entry, sets
 * lastContactedAt and moves a New lead to Contacted (creating the lead if the
 * business wasn't in the pipeline yet). Refused for do-not-contact leads.
 */
export async function logOutreach(businessId: ObjectId, channel: Channel, by: string, template?: string): Promise<LeadSummary> {
  const c = await collections();
  if (!(await c.businesses.countDocuments({ _id: businessId }, { limit: 1 }))) throw new HttpError(404, "Business not found");
  const now = new Date();
  const existing = await c.leads.findOne({ businessId });
  if (existing?.doNotContact) throw new HttpError(409, "This business opted out: do not contact");

  const action = `Contacted via ${CHANNEL_LABEL[channel] ?? channel}${template ? ` (template: ${template})` : ""}`;
  if (!existing) {
    const doc = newLead(businessId, by, now, "Added to pipeline by outreach");
    doc.status = "Contacted";
    doc.lastContactedAt = now;
    doc.channel = channel;
    doc.history.push({ at: now, by, action });
    try {
      await c.leads.insertOne(doc);
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err; // raced with another insert: fall through to update
      return logOutreach(businessId, channel, by, template);
    }
  } else {
    const status: LeadStatus = existing.status === "New" ? "Contacted" : existing.status;
    const history = [{ at: now, by, action }];
    if (status !== existing.status) history.push({ at: now, by, action: "Status: New → Contacted" });
    await c.leads.updateOne(
      { _id: existing._id, doNotContact: { $ne: true } },
      { $set: { status, lastContactedAt: now, channel, updatedAt: now }, $push: { history: { $each: history } } },
    );
  }
  const [summary] = await leadsForBusinesses([businessId]);
  return summary;
}

/** "Opt-out" quick action: create/mark the lead as do-not-contact. */
export async function optOut(businessId: ObjectId, by: string): Promise<LeadSummary> {
  const c = await collections();
  if (!(await c.businesses.countDocuments({ _id: businessId }, { limit: 1 }))) throw new HttpError(404, "Business not found");
  const now = new Date();
  await c.leads.updateOne({ businessId }, { $setOnInsert: newLead(businessId, by, now, "Added to pipeline") }, { upsert: true });
  await c.leads.updateOne(
    { businessId, doNotContact: { $ne: true } },
    { $set: { doNotContact: true, updatedAt: now }, $push: { history: { at: now, by, action: "Marked do not contact (opt-out)" } } },
  );
  const [summary] = await leadsForBusinesses([businessId]);
  return summary;
}

export async function getLead(id: string): Promise<PipelineItem> {
  const c = await collections();
  const lead = await c.leads.findOne({ _id: new ObjectId(id) });
  if (!lead) throw new HttpError(404, "Lead not found");
  const business = await c.businesses.findOne({ _id: lead.businessId });
  if (!business) throw new HttpError(404, "Business not found");
  return { lead: toLeadDTO(lead), business: toBusinessDTO(business) };
}

export async function getLeadByBusiness(businessId: ObjectId): Promise<LeadDTO | null> {
  const c = await collections();
  const lead = await c.leads.findOne({ businessId });
  return lead ? toLeadDTO(lead) : null;
}
