import { HttpError } from "@/lib/http-error";
import { requireEnv } from "@/lib/env";

export function requireDb() {
  requireEnv("MONGODB_URI", "The pipeline needs the database.");
}

export function assertObjectId(id: string): string {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw new HttpError(400, "Invalid id");
  return id;
}
