// Shared data for the Tracker tab and the show folders in the Vault:
//   - episode tag parsing ("S2 · E6")
//   - TMDb show / season metadata, cached on the phone so browsing works offline
//   - the Tracker's own saved state (manual "watched" ticks, pinned shows)
//   - clip counts per episode, worked out straight from the vault's scenes
import { storage } from "./storage";

/* ------------------------------ episode tags ------------------------------ */

export const parseEpisodeTag = (str) => {
  const m = /S(\d+)\s*[·.\-_ ]*\s*E(\d+)/i.exec(str || "");
  return m ? { s: +m[1], e: +m[2] } : null;
};
export const fmtEpisodeTag = (s, e) => `S${s} · E${e}`;
export const epKey = (s, e) => `${s}:${e}`;

/* ------------------------------ tiny key-value helpers ------------------------------ */

async function kvGet(k) {
  try {
    const r = await storage.get(k, false);
    return r ? r.value : null;
  } catch (e) {
    return null;
  }
}
async function kvSet(k, v) {
  try {
    await storage.set(k, v, false);
    return true;
  } catch (e) {
    return false;
  }
}
const parse = (raw) => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};

/* ------------------------------ TMDb (cached) ------------------------------ */

const TM_PREFIX = "sv:tm:";
const STALE_MS = 7 * 24 * 60 * 60 * 1000; // refresh in the background after a week, but always show the cache first
const mem = new Map(); // cache key -> normalised data (also holds in-flight loads)

async function tmdbJson(path, apiKey) {
  const key = (apiKey || "").replace(/\s+/g, "");
  const isToken = key.length > 40; // v4 "read access token" goes in a header, the short v3 key in the URL
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  if (!isToken) url.searchParams.set("api_key", key);
  const res = await fetch(url.toString(), isToken ? { headers: { Authorization: `Bearer ${key}` } } : undefined);
  if (!res.ok) throw new Error(`TMDb ${res.status}`);
  return res.json();
}

// Returns cached data straight away; fetches when there is none. Never throws: null means "not available".
async function cachedTmdb(ck, apiKey, path, normalise) {
  if (mem.has(ck)) return mem.get(ck);
  const stored = parse(await kvGet(TM_PREFIX + ck));
  const refresh = async () => {
    try {
      const data = normalise(await tmdbJson(path, apiKey));
      mem.set(ck, data);
      await kvSet(TM_PREFIX + ck, JSON.stringify({ t: Date.now(), d: data }));
      return data;
    } catch (e) {
      return null;
    }
  };
  if (stored && stored.d) {
    mem.set(ck, stored.d);
    if (apiKey && Date.now() - (stored.t || 0) > STALE_MS) refresh(); // background top-up
    return stored.d;
  }
  if (!apiKey) return null;
  return refresh();
}

const showMetaKey = (tmdbId) => `tv:${tmdbId}`;
const seasonKey = (tmdbId, n) => `tv:${tmdbId}:s${n}`;

/** { name, genres:[names], seasons:[{n, count}], total } for a TV show, or null (movies, no key, offline + never cached). */
export function getShowMeta(apiKey, show) {
  if (!show || !show.tmdbId || show.media === "movie") return Promise.resolve(null);
  return cachedTmdb(showMetaKey(show.tmdbId), apiKey, `/tv/${show.tmdbId}`, (d) => {
    const seasons = (d.seasons || []).filter((s) => s.season_number > 0).map((s) => ({ n: s.season_number, count: s.episode_count || 0 }));
    return {
      name: d.name || "",
      genres: (d.genres || []).map((g) => g.name),
      seasons,
      total: seasons.reduce((a, s) => a + s.count, 0),
    };
  });
}

/** [{ n, name, overview, air }] for one season, or null. */
export function getSeason(apiKey, tmdbId, season) {
  if (!tmdbId) return Promise.resolve(null);
  return cachedTmdb(seasonKey(tmdbId, season), apiKey, `/tv/${tmdbId}/season/${season}`, (d) =>
    (d.episodes || []).map((e) => ({ n: e.episode_number, name: e.name || "", overview: (e.overview || "").trim(), air: e.air_date || "" }))
  );
}

/** Synchronous lookup of an episode title that is already in memory ("" when unknown). */
export function episodeTitle(tmdbId, s, e) {
  const list = mem.get(seasonKey(tmdbId, s));
  const hit = list && list.find((x) => x.n === e);
  return hit ? hit.name : "";
}

/** Loads the seasons a show's scenes use, so card bars can print "S2 · E6 · My Mom". Resolves true if anything new loaded. */
export async function ensureSeasonTitles(apiKey, show, seasonNumbers) {
  if (!show || !show.tmdbId || show.media === "movie") return false;
  let changed = false;
  for (const n of seasonNumbers) {
    const had = mem.has(seasonKey(show.tmdbId, n));
    const data = await getSeason(apiKey, show.tmdbId, n);
    if (data && !had) changed = true;
  }
  return changed;
}

/* ------------------------------ genre shelves ------------------------------ */

export const GENRE_PILLS = ["COMEDY", "ACTION", "FANTASY"];

/** Which of the shelf pills a list of TMDb genre names belongs to. */
export function genreBuckets(names) {
  const out = new Set();
  for (const raw of names || []) {
    const g = String(raw).toLowerCase();
    if (g.includes("comedy")) out.add("COMEDY");
    if (g.includes("action") || g.includes("adventure")) out.add("ACTION");
    if (g.includes("fantasy") || g.includes("sci-fi") || g.includes("science fiction")) out.add("FANTASY");
  }
  return out;
}

/* ------------------------------ clip counts, worked out from the vault ------------------------------ */

/**
 * For every show: how many saved items (clips, shots, cards) each episode has, and the most recent tagged scene.
 * Reads the scenes' own episode tags, so editing a tag or importing a backup changes the Tracker with no extra steps.
 */
export function deriveClipMap(scenes) {
  const byShow = {}; // showId -> { "s:e": count }
  const last = {}; // showId -> most recent scene that has an episode tag
  for (const sc of scenes || []) {
    if (!sc.showId) continue;
    const p = parseEpisodeTag(sc.episode);
    if (!p) continue;
    const m = byShow[sc.showId] || (byShow[sc.showId] = {});
    const k = epKey(p.s, p.e);
    m[k] = (m[k] || 0) + 1;
    if (!last[sc.showId] || (sc.ts || 0) > (last[sc.showId].ts || 0)) last[sc.showId] = sc;
  }
  return { byShow, last };
}

/* ------------------------------ the Tracker's own saved state ------------------------------ */

const TRACKER_KEY = "sv:tracker";

export async function loadTracker() {
  const t = parse(await kvGet(TRACKER_KEY)) || {};
  return {
    manual: t.manual && typeof t.manual === "object" ? t.manual : {}, // showId -> ["s:e", ...] ticked by hand (the "manualWatched" sets)
    pinned: Array.isArray(t.pinned) ? t.pinned : [], // shows added with ADD SHOW before they have any clips
    touched: t.touched && typeof t.touched === "object" ? t.touched : {}, // showId -> last time it was changed by hand
  };
}

export function saveTracker(t) {
  return kvSet(TRACKER_KEY, JSON.stringify(t));
}
