import { NextResponse, type NextRequest } from "next/server";
import { HttpError, withUser } from "@/lib/api";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { isDbConfigured } from "@/lib/mongodb";
import { getSettings, saveSettings, SettingsInputSchema } from "@/lib/audit/settings";

/** GET → current audit settings (defaults merged in). */
export async function GET() {
  return withUser(RATE_LIMITS.read, async () => NextResponse.json({ settings: await getSettings() }));
}

/** PUT AppSettings → save. Shared by the whole team; applies to new audits. */
export async function PUT(req: NextRequest) {
  return withUser(RATE_LIMITS.write, async (user) => {
    if (!isDbConfigured()) throw new HttpError(503, "Settings are stored in the database. Set MONGODB_URI first.");
    const input = SettingsInputSchema.parse(await req.json());
    return NextResponse.json({ settings: await saveSettings(input, user.email) });
  });
}
