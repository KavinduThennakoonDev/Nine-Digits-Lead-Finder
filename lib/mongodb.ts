import { MongoClient, type Db } from "mongodb";
import { env, requireEnv } from "./env";

/**
 * Cached MongoClient. In development the promise lives on `globalThis` so hot
 * reloads don't open a new pool each time; in production (serverless) the
 * module-level cache is reused for the lifetime of the warm instance.
 */

const globalForMongo = globalThis as unknown as {
  _mongoClientPromise?: Promise<MongoClient>;
};

let prodPromise: Promise<MongoClient> | undefined;

function connect(): Promise<MongoClient> {
  const uri = requireEnv("MONGODB_URI", "Create an Atlas cluster and paste its connection string.");
  const client = new MongoClient(uri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 8000,
    appName: "ninedigits-lead-finder",
  });
  return client.connect();
}

export function getMongoClient(): Promise<MongoClient> {
  if (env().NODE_ENV === "development") {
    globalForMongo._mongoClientPromise ??= connect().catch((err) => {
      globalForMongo._mongoClientPromise = undefined;
      throw err;
    });
    return globalForMongo._mongoClientPromise;
  }
  prodPromise ??= connect().catch((err) => {
    prodPromise = undefined;
    throw err;
  });
  return prodPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db(env().MONGODB_DB);
}

export function isDbConfigured(): boolean {
  return Boolean(env().MONGODB_URI);
}
