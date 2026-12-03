import { ObjectId } from "mongodb";
import { collections } from "@/lib/db/collections";

export type NotificationDTO = { id: string; type: "report_opened"; title: string; auditId: string; businessId: string | null; createdAt: string; read: boolean };

/** The latest notifications for one staff member, newest first, plus the unread count. */
export async function listNotifications(recipient: string, limit = 20): Promise<{ items: NotificationDTO[]; unread: number }> {
  const c = await collections();
  const [docs, unread] = await Promise.all([
    c.notifications.find({ recipient }).sort({ createdAt: -1 }).limit(limit).toArray(),
    c.notifications.countDocuments({ recipient, readAt: null }),
  ]);
  return {
    unread,
    items: docs.map((n) => ({
      id: n._id.toHexString(),
      type: n.type,
      title: n.title,
      auditId: n.auditId.toHexString(),
      businessId: n.businessId?.toHexString() ?? null,
      createdAt: n.createdAt.toISOString(),
      read: n.readAt !== null,
    })),
  };
}

/** Marks some (or all) of one staff member's notifications read. Only their own. */
export async function markNotificationsRead(recipient: string, ids: string[] | "all", now = new Date()): Promise<number> {
  const c = await collections();
  const filter = ids === "all" ? { recipient, readAt: null } : { recipient, readAt: null, _id: { $in: ids.map((id) => new ObjectId(id)) } };
  const r = await c.notifications.updateMany(filter, { $set: { readAt: now } });
  return r.modifiedCount;
}
