// Key-value store for scenes, shows, moods, settings and so on.
//
// Same API and same key names as before (get / set / delete / list), but backed by IndexedDB.
// localStorage is capped at roughly 5-10 MB per app, which ~130 scenes with thumbnails fill up
// (that was the "STORAGE FULL!" message). IndexedDB has no such small cap.
//
// Anything already saved in localStorage is copied across once, automatically, checked, and then
// removed from localStorage to free the space. If IndexedDB isn't available or the copy fails, this
// quietly keeps using localStorage exactly like before, so nothing is ever lost.

const PREFIX = "cvd:";
const DB_NAME = "cartoon-verse-kv";
const STORE = "kv";
const META = "meta";
const MIGRATED = "migrated-from-localstorage";

function fullKey(key, shared) {
  return `${PREFIX}${shared ? "shared" : "personal"}:${key}`;
}

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
});

let backend = "pending"; // "indexeddb" | "localstorage"
let ready = null;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is not available")); return; }
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

async function migrateFromLocalStorage(db) {
  const already = await req(db.transaction(META, "readonly").objectStore(META).get(MIGRATED));
  if (already) return;
  const entries = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIX)) entries.push([k, window.localStorage.getItem(k)]);
    }
  } catch (e) { /* localStorage unavailable: nothing to copy */ }
  if (entries.length) {
    const tx = db.transaction(STORE, "readwrite");
    const os = tx.objectStore(STORE);
    for (const [k, v] of entries) os.put(v, k);
    await done(tx);
    // check every key really arrived before touching the old copy
    const keys = await req(db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys());
    const have = new Set(keys);
    if (!entries.every(([k]) => have.has(k))) throw new Error("Migration check failed");
    for (const [k] of entries) {
      try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ }
    }
  }
  const tx2 = db.transaction(META, "readwrite");
  tx2.objectStore(META).put(true, MIGRATED);
  await done(tx2);
}

function init() {
  if (!ready) {
    ready = (async () => {
      try {
        const db = await openDb();
        await migrateFromLocalStorage(db);
        backend = "indexeddb";
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* best effort */ }
        return db;
      } catch (e) {
        backend = "localstorage";
        return null;
      }
    })();
  }
  return ready;
}

export function storageBackend() {
  return backend;
}

export const storage = {
  async get(key, shared = false) {
    const db = await init();
    const fk = fullKey(key, shared);
    if (!db) {
      const raw = window.localStorage.getItem(fk);
      return raw === null ? null : { key, value: raw, shared };
    }
    const v = await req(db.transaction(STORE, "readonly").objectStore(STORE).get(fk));
    return v === undefined ? null : { key, value: v, shared };
  },

  async set(key, value, shared = false) {
    const db = await init();
    const fk = fullKey(key, shared);
    if (!db) {
      window.localStorage.setItem(fk, value);
      return { key, value, shared };
    }
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(String(value), fk);
    await done(tx);
    return { key, value, shared };
  },

  async delete(key, shared = false) {
    const db = await init();
    const fk = fullKey(key, shared);
    if (!db) {
      window.localStorage.removeItem(fk);
      return { key, deleted: true, shared };
    }
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(fk);
    await done(tx);
    return { key, deleted: true, shared };
  },

  async list(prefix = "", shared = false) {
    const db = await init();
    const searchPrefix = fullKey(prefix, shared);
    const stripLen = fullKey("", shared).length;
    const keys = [];
    if (!db) {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(searchPrefix)) keys.push(k.slice(stripLen));
      }
    } else {
      const all = await req(db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys());
      for (const k of all) if (typeof k === "string" && k.startsWith(searchPrefix)) keys.push(k.slice(stripLen));
    }
    return { keys, prefix, shared };
  },
};
