// Drop-in replacement for the Claude-artifact `window.storage` API,
// backed by real browser localStorage. Same method signatures, same
// return shapes, so the ported app code barely had to change.
//
// NOTE: this is local-only (per browser, per device) for now. Swapping
// this module's internals for Supabase-backed calls later is the path
// to real cross-device account sync, without touching any component code.

const PREFIX = "cvd:";

function fullKey(key, shared) {
  return `${PREFIX}${shared ? "shared" : "personal"}:${key}`;
}

export const storage = {
  async get(key, shared = false) {
    const raw = window.localStorage.getItem(fullKey(key, shared));
    if (raw === null) return null;
    return { key, value: raw, shared };
  },

  async set(key, value, shared = false) {
    window.localStorage.setItem(fullKey(key, shared), value);
    return { key, value, shared };
  },

  async delete(key, shared = false) {
    window.localStorage.removeItem(fullKey(key, shared));
    return { key, deleted: true, shared };
  },

  async list(prefix = "", shared = false) {
    const searchPrefix = fullKey(prefix, shared);
    const stripLen = fullKey("", shared).length;
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(searchPrefix)) keys.push(k.slice(stripLen));
    }
    return { keys, prefix, shared };
  },
};
