// Full video clips live in IndexedDB (localStorage can't hold big files).
// db: "cartoon-verse-media", store: "clips", key: scene id.
const DB_NAME = "cartoon-verse-media";
const STORE = "clips";
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function run(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        let result;
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => { result = req.result; };
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error("IndexedDB transaction aborted"));
      })
  );
}

// Best effort: ask the browser not to evict our clips when storage runs low.
let persistAsked = false;
function askPersist() {
  if (persistAsked) return;
  persistAsked = true;
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) { /* ignore */ }
}

// Resolves true when stored, false when it failed (quota, unsupported, ...). Never throws.
export async function saveClipBlob(id, blob) {
  try {
    askPersist();
    await run("readwrite", (s) => s.put(blob, id));
    return true;
  } catch (e) {
    return false;
  }
}

export async function getClipBlob(id) {
  try {
    const b = await run("readonly", (s) => s.get(id));
    return b || null;
  } catch (e) {
    return null;
  }
}

export async function deleteClipBlob(id) {
  try {
    await run("readwrite", (s) => s.delete(id));
    return true;
  } catch (e) {
    return false;
  }
}
