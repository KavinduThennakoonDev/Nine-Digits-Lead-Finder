import { collections } from "@/lib/db/collections";
import { isDbConfigured } from "@/lib/mongodb";
import { DEFAULT_SETTINGS, SettingsSchema, type AppSettings } from "@/types/audit";

/**
 * App settings (score weights, AI language, audit limits) from the `settings`
 * collection, merged over the defaults. Edited on the Settings page.
 */
export async function getSettings(): Promise<AppSettings> {
  if (!isDbConfigured()) return DEFAULT_SETTINGS;
  const c = await collections();
  const doc = await c.settings.findOne({ _id: "app" });
  if (!doc) return DEFAULT_SETTINGS;
  const merged = {
    weights: { ...DEFAULT_SETTINGS.weights, ...doc.weights },
    aiLanguage: doc.aiLanguage ?? DEFAULT_SETTINGS.aiLanguage,
    audit: { ...DEFAULT_SETTINGS.audit, ...doc.audit },
  };
  const r = SettingsSchema.safeParse(merged);
  return r.success ? r.data : DEFAULT_SETTINGS;
}

/** Weights are rescaled when scoring, so they needn't add up to 100, but at least one must count. */
export const SettingsInputSchema = SettingsSchema.refine((s) => Object.values(s.weights).some((w) => w > 0), { message: "At least one score weight must be above 0", path: ["weights"] });

/** Saves the Settings page's audit section. Applies to audits started from now on. */
export async function saveSettings(input: AppSettings, by: string): Promise<AppSettings> {
  const c = await collections();
  await c.settings.updateOne({ _id: "app" }, { $set: { ...input, updatedAt: new Date(), updatedBy: by } }, { upsert: true });
  return input;
}
