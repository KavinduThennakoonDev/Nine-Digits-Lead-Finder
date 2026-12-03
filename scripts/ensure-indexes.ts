/** Creates all MongoDB indexes (idempotent).  npm run db:indexes */
import { MongoClient } from "mongodb";
import { ensureIndexes } from "@/lib/db/indexes";

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Add it to .env.local first.");
  const client = await new MongoClient(uri).connect();
  try {
    const names = await ensureIndexes(client.db(process.env.MONGODB_DB || "ninedigits"));
    console.log(`✓ ${names.length} indexes ensured:\n  ${names.join("\n  ")}`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error("✗", err instanceof Error ? err.message : err);
  process.exit(1);
});
