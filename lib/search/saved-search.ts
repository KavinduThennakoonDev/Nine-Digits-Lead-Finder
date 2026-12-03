// The last search, saved in the browser's IndexedDB so the results are still there
// after a reload or reopening the browser. Results can run to hundreds of businesses,
// more than localStorage comfortably holds, and IndexedDB writes don't block the page.
// Everything here fails quietly: without storage (private mode, old browser) the
// search page just starts empty, as before.

const DB_NAME = "ninedigits-lead-finder";
const STORE = "kv";
const KEY = "last-search";
/** Older saved searches are dropped; the leads themselves live in the database. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Bump when the saved shape changes so old entries are ignored. */
const VERSION = 1;

type Entry<T> = { v: number; savedAt: number; data: T };

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<R>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<R>): Promise<R | undefined> {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(undefined);
      };
    } catch {
      db.close();
      resolve(undefined);
    }
  });
}

export async function loadSavedSearch<T>(): Promise<T | null> {
  const entry = (await run("readonly", (s) => s.get(KEY))) as Entry<T> | undefined;
  if (!entry || entry.v !== VERSION || Date.now() - entry.savedAt > MAX_AGE_MS) return null;
  return entry.data;
}

export async function saveSearch<T>(data: T): Promise<void> {
  const entry: Entry<T> = { v: VERSION, savedAt: Date.now(), data };
  await run("readwrite", (s) => s.put(entry, KEY));
}

export async function clearSavedSearch(): Promise<void> {
  await run("readwrite", (s) => s.delete(KEY));
}
