import type { ObjectId } from "mongodb";
import { collections } from "@/lib/db/collections";
import type { AuditAssetKind } from "@/types/audit";

/**
 * Report screenshots, stored compressed in their own collection so audit
 * documents and list queries stay small (~20–60 KB per screenshot).
 * Moving to object storage later only means changing this file.
 */

export const SCREENSHOT_MAX_WIDTH = 720;

export type CompressedImage = { mime: string; data: string; bytes: number };

/** data:image/jpeg;base64,… → WebP (or the original when sharp isn't available). */
export async function compressScreenshot(dataUrl: string): Promise<CompressedImage | null> {
  const m = dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!m) return null;
  const input = Buffer.from(m[2], "base64");
  if (!input.length || input.length > 5_000_000) return null;
  try {
    const { default: sharp } = await import("sharp");
    const out = await sharp(input).resize({ width: SCREENSHOT_MAX_WIDTH, withoutEnlargement: true }).webp({ quality: 62 }).toBuffer();
    if (out.length < input.length) return { mime: "image/webp", data: out.toString("base64"), bytes: out.length };
  } catch {
    // sharp missing on this platform: keep the JPEG Google already compressed
  }
  return { mime: m[1], data: m[2], bytes: input.length };
}

export async function saveAsset(auditId: ObjectId, kind: AuditAssetKind, img: CompressedImage): Promise<void> {
  const c = await collections();
  await c.auditAssets.updateOne(
    { auditId, kind },
    { $set: { auditId, kind, mime: img.mime, data: img.data, bytes: img.bytes, createdAt: new Date() } },
    { upsert: true },
  );
}

export async function getAsset(auditId: ObjectId, kind: AuditAssetKind): Promise<{ mime: string; body: Buffer } | null> {
  const c = await collections();
  const doc = await c.auditAssets.findOne({ auditId, kind });
  return doc ? { mime: doc.mime, body: Buffer.from(doc.data, "base64") } : null;
}

export async function listAssetKinds(auditId: ObjectId): Promise<AuditAssetKind[]> {
  const c = await collections();
  const docs = await c.auditAssets.find({ auditId }, { projection: { kind: 1 } }).toArray();
  return docs.map((d) => d.kind);
}
