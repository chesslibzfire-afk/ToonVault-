import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { storage } from "./storage";
import { searchTV, posterUrl, tmdbFetch } from "./tmdb";
import { SCENE_MOODS as MOODS, loadCustomMoods, saveCustomMoods, moodOnScene } from "./vaultData";
import { saveClipBlob, getClipBlob, deleteClipBlob } from "./videoStore";
import { shareFile, drawStoryCard } from "./shareTools2";
import { renderFramedStoryVideo, renderCombinedStoryVideo } from "./storyVideo2";
import { planCombine, isEmojiOnlyNote, moveItem, COMBINE_MAX, COMBINE_MAX_SECONDS, STILL_SECONDS, MIN_CLIP_SECONDS, FADE_SECONDS } from "./clipCombine";
import { APP_NAME, loadBrandLogo, drawBrandLogo } from "./brand";
import { MAX_COMMENT } from "./cardLayout";
import { useBackLayer } from "./backNav";
import { measureBlobDuration } from "./videoLength";
import { GENRE_PILLS, genreBuckets, getShowMeta, ensureSeasonTitles, episodeTitle } from "./tvData";
import { Capacitor } from "@capacitor/core";
import { Filesystem } from "@capacitor/filesystem";
import { SendIntent } from "@mindlib-capacitor/send-intent";

/* ------------------------------------------------------------------ */
/*  Scene Vault — Tab 1 for ToonVault                        */
/*  Drop-in: <SceneVault onBurst={(text) => yourComicBurst(text)} />   */
/*  (onBurst is optional; without it a built-in burst is used)         */
/* ------------------------------------------------------------------ */

// ---- Design tokens (swap these for your Themes if you want theming) ----
const C = {
  paper: "var(--paper)",
  bg: "var(--bg)",
  ink: "var(--ink)",
  shadow: "var(--shadow)",
  cyan: "var(--cyan)",
  magenta: "var(--magenta)",
  yellow: "var(--yellow)",
};
const CV = { paper: "#FAF9F5", ink: "#14140f", yellow: "#FFD93B" }; // literal colours for canvas drawing
const BORDER = `3px solid ${C.ink}`;
const SHADOW = `5px 5px 0 ${C.shadow}`;
const F = {
  display: "var(--font-display)",
  body: "var(--font-body)",
  mono: "var(--font-mono)",
};

const SESSION_GAP = 30 * 60 * 1000; // 30 minutes
const THUMB_W = 480;
const THUMB_Q = 0.7;
const MIN_LEARNED = 5; // scenes before color matching kicks in


// ---- Storage keys ----
const K_SHOWS = "sv:shows";
const K_PENDING = "sv:pending";
const K_INDEX = "sv:index";
const K_SCENE = "sv:scene:";

// ---- Storage: the app's own ./storage module (localStorage, cvd: prefix) ----
const store = {
  async get(k) {
    try {
      const r = await storage.get(k, false);
      return r ? r.value : null;
    } catch {
      return null;
    }
  },
  async set(k, v) {
    try {
      await storage.set(k, v, false);
      return true;
    } catch {
      return false; // usually quota
    }
  },
  async del(k) {
    try {
      await storage.delete(k, false);
    } catch {
      /* ignore */
    }
  },
};
const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// ---- Thumbnail + 4x4x4 color histogram ----
function renderThumb(source, w, h) {
  const scale = Math.min(1, THUMB_W / w);
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  c.getContext("2d").drawImage(source, 0, 0, cw, ch);
  const thumb = c.toDataURL("image/jpeg", THUMB_Q);

  const s = document.createElement("canvas");
  s.width = 32;
  s.height = 32;
  const sx = s.getContext("2d", { willReadFrequently: true });
  sx.drawImage(source, 0, 0, 32, 32);
  const d = sx.getImageData(0, 0, 32, 32).data;
  const bins = new Array(64).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    bins[(d[i] >> 6) * 16 + (d[i + 1] >> 6) * 4 + (d[i + 2] >> 6)]++;
  }
  return { thumb, hist: bins.map((b) => Math.round((b / 1024) * 1000) / 1000) };
}

function imageThumb(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let out = null;
      try {
        out = renderThumb(img, img.naturalWidth, img.naturalHeight);
      } catch {
        /* fall through */
      }
      URL.revokeObjectURL(url);
      resolve(out);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

// ---- Media detection (MIME type first, file extension as fallback) ----
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;
const isVideoFile = (f) => (f.type || "").startsWith("video/") || /\.(mp4|mov|mkv|webm|avi|3gp|m4v)$/i.test(f.name || "");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Android names captures like Screenshot_20261203_103244_app.jpg or Screenrecorder-2026-12-03-10-32-44-123.mp4
const tsFromName = (name) => {
  const m = String(name || "").match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[-_. T]?(\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
  if (!m) return 0;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return t && t < Date.now() + 86400000 ? t : 0;
};
const MIME_BY_EXT = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", webm: "video/webm", "3gp": "video/3gpp", avi: "video/x-msvideo", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic" };
const mimeFromName = (name) => MIME_BY_EXT[(String(name || "").split(".").pop() || "").toLowerCase()] || "";
const isImageFile = (f) => (f.type || "").startsWith("image/") || IMAGE_EXT.test(f.name || "");

const VIDEO_TIMEOUT = 3000; // a stubborn codec must never block the batch

const fmtDuration = (sec) => {
  if (!sec || !isFinite(sec)) return "";
  const m = Math.floor(sec / 60);
  const r = Math.floor(sec % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
};

// Retro comic-book "VIDEO CLIP" card, drawn on a canvas, used when no frame can be read
async function placeholderThumb(name, duration) {
  try {
    await Promise.all([document.fonts.load("56px Bangers"), document.fonts.load("bold 18px 'Space Mono'")]);
  } catch (e) {
    /* fonts may not be available; fall back below */
  }
  const W = 480;
  const H = 270;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = CV.yellow;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(20,20,15,0.09)";
  for (let x = -H; x < W; x += 26) {
    g.beginPath();
    g.moveTo(x, H);
    g.lineTo(x + 14, H);
    g.lineTo(x + 14 + H, 0);
    g.lineTo(x + H, 0);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = CV.ink;
  g.lineWidth = 10;
  g.strokeRect(5, 5, W - 10, H - 10);
  g.fillStyle = CV.ink;
  g.fillRect(66, 70, W - 116, 96);
  g.fillStyle = CV.paper;
  g.fillRect(58, 62, W - 116, 96);
  g.lineWidth = 5;
  g.strokeRect(58, 62, W - 116, 96);
  g.fillStyle = CV.ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "56px Bangers, Impact, sans-serif";
  g.fillText("🎬 VIDEO CLIP", W / 2, 112);

  g.font = "bold 18px 'Space Mono', monospace";
  let label = name || "clip";
  const maxW = W - 70;
  if (g.measureText(label).width > maxW) {
    while (label.length > 4 && g.measureText(label + "…").width > maxW) label = label.slice(0, -1);
    label += "…";
  }
  g.fillText(label, W / 2, 196);
  const dur = fmtDuration(duration);
  if (dur) {
    g.font = "bold 20px 'Space Mono', monospace";
    g.fillText(dur, W / 2, 234);
  }
  return c.toDataURL("image/jpeg", THUMB_Q);
}

// Never throws and never hangs: resolves with a real frame, or a placeholder after 3s / on any failure
async function videoThumb(file) {
  const url = URL.createObjectURL(file);
  let duration = null;
  try {
    const frame = await new Promise((resolve) => {
      const v = document.createElement("video");
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.setAttribute("muted", "");
      v.setAttribute("playsinline", "");
      let settled = false;
      let seeking = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (isFinite(v.duration) && v.duration > 0) duration = v.duration;
        try {
          v.pause();
          v.removeAttribute("src");
          v.load();
        } catch (e) {
          /* ignore */
        }
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), VIDEO_TIMEOUT);
      const seek = () => {
        if (seeking || settled) return;
        seeking = true;
        try {
          const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
          v.currentTime = Math.min(0.5, d / 4);
        } catch (e) {
          finish(null);
        }
      };
      v.onloadeddata = seek;
      v.oncanplay = seek;
      v.onerror = () => finish(null);
      v.onseeked = () => {
        try {
          if (!v.videoWidth) return finish(null);
          finish(renderThumb(v, v.videoWidth, v.videoHeight));
        } catch (e) {
          finish(null);
        }
      };
      v.src = url;
    });
    if (frame) return { thumb: frame.thumb, hist: frame.hist, duration, placeholder: false };
    let thumb = null;
    try {
      thumb = await placeholderThumb(file.name, duration);
    } catch (e) {
      thumb = null;
    }
    return { thumb, hist: null, duration, placeholder: true };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---- Sessions + matcher ----
function clusterSessions(items) {
  const sorted = [...items].sort((a, b) => a.ts - b.ts);
  const out = [];
  for (const it of sorted) {
    const last = out[out.length - 1];
    if (last && it.ts - last.end <= SESSION_GAP) {
      last.items.push(it);
      last.end = it.ts;
    } else {
      out.push({ id: "s_" + it.id, start: it.ts, end: it.ts, items: [it] });
    }
  }
  return out.reverse(); // newest first
}

function cosine(a, b) {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function predict(session, shows, scenes) {
  const cands = [];

  // 1) Session context: a confirmed scene within 30 min of this session
  let best = null;
  for (const sc of scenes) {
    if (!sc.showId) continue;
    const gap =
      sc.ts < session.start ? session.start - sc.ts : sc.ts > session.end ? sc.ts - session.end : 0;
    if (gap <= SESSION_GAP && (!best || gap < best.gap)) best = { gap, showId: sc.showId };
  }
  if (best) cands.push({ showId: best.showId, conf: 90, why: "Same watch session" });

  // 2) Filename keywords vs saved show titles
  const names = session.items.map((i) => norm(i.name)).join(" ");
  for (const sh of shows) {
    const n = norm(sh.name);
    if (n.length >= 4 && names.includes(n)) {
      cands.push({ showId: sh.id, conf: 75, why: "Filename match" });
    } else if (n.split(" ").some((w) => w.length >= 4 && names.includes(w))) {
      cands.push({ showId: sh.id, conf: 60, why: "Filename hint" });
    }
  }

  // 3) Color fingerprint, only for shows with enough confirmed scenes
  const hs = session.items.map((i) => i.hist).filter(Boolean);
  if (hs.length) {
    const avg = new Array(64).fill(0);
    hs.forEach((h) => h.forEach((v, i) => (avg[i] += v / hs.length)));
    for (const sh of shows) {
      if (sh.profile && sh.profile.n >= MIN_LEARNED) {
        const p = sh.profile.sum.map((v) => v / sh.profile.n);
        const sim = cosine(avg, p);
        const conf = Math.round(Math.max(0, Math.min(1, (sim - 0.5) / 0.5)) * 80);
        if (conf >= 25) cands.push({ showId: sh.id, conf, why: "Color match" });
      }
    }
  }

  cands.sort((a, b) => b.conf - a.conf);
  return cands[0] || null;
}

const fmtDate = (ts) =>
  new Date(ts).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
const fmtTime = (ts) =>
  new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/* ============================ UI pieces ============================ */

const SOFT = `color-mix(in srgb, ${C.ink} 9%, ${C.paper})`; // a slightly lifted tile colour that works in every theme
const btn = (bg = C.paper) => ({
  fontFamily: F.display,
  letterSpacing: 0.5,
  fontSize: 17,
  background: bg === C.yellow ? "#FFD400" : bg,
  color: bg === C.paper ? C.ink : "#111111",
  border: bg === C.paper ? `3px solid ${C.ink}` : "3px solid #000000",
  boxShadow: "3px 3px 0 #000000",
  padding: "8px 14px",
  cursor: "pointer",
  borderRadius: 2,
});

function Poster({ show, w = 84, h = 126 }) {
  const [bad, setBad] = useState(false);
  const url = show && show.poster && !bad ? show.poster : null;
  return url ? (
    <img
      src={url}
      alt={show.name}
      loading="lazy"
      onError={() => setBad(true)}
      style={{ width: w, height: h, objectFit: "cover", display: "block" }}
    />
  ) : (
    <div
      style={{
        width: w,
        height: h,
        background: C.cyan,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: F.display,
        fontSize: w / 2.4,
        color: "var(--on-accent)",
      }}
    >
      {(show?.name || "?").slice(0, 2).toUpperCase()}
    </div>
  );
}

function Sheet({ title, onClose, children, z = 900 }) {
  useBackLayer(true, onClose);
  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.62)",
        zIndex: z,
        display: "flex",
        alignItems: "flex-end",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxHeight: "86vh",
          overflowY: "auto",
          background: C.paper,
          borderTop: `4px solid ${C.ink}`,
          padding: 16,
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 10 }}>
          <div style={{ fontFamily: F.display, fontSize: 22, letterSpacing: 0.5, minWidth: 0 }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ ...btn(C.yellow), width: 40, height: 40, padding: 0, fontSize: 18, lineHeight: 1, flex: "0 0 auto" }}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  fontFamily: F.mono,
  fontSize: 14,
  padding: "10px 12px",
  border: "3px solid #000000",
  background: "#fff",
  color: "#111111",
  borderRadius: 0,
};

const TMDB_ANIMATION = 16; // TMDb's genre id for "Animation" (covers cartoons and anime)
const isAnimation = (r) => (Array.isArray(r.genre_ids) ? r.genre_ids.includes(TMDB_ANIMATION) : true);

// kind: "tv" or "movie". Results are normalised to one shape so the grid can show both.
async function searchTmdbPages(kind, key, q) {
  const lists = await Promise.all(
    [1, 2].map(async (page) => {
      const j = await tmdbFetch(`/search/${kind}`, key, { query: q, include_adult: "false", page: String(page) });
      return j.results || [];
    })
  );
  const seen = new Set();
  const out = [];
  for (const r of lists.flat()) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(
      kind === "movie"
        ? { id: r.id, name: r.title || r.original_title || "", poster_path: r.poster_path, first_air_date: r.release_date || "", genre_ids: r.genre_ids, media: "movie" }
        : { id: r.id, name: r.name || "", poster_path: r.poster_path, first_air_date: r.first_air_date || "", genre_ids: r.genre_ids, media: "tv" }
    );
  }
  return out;
}

function AddShowSheet({ tmdbKey, onSaveKey, onPick, onPickMany, owned = [], onClose, title = "ADD SHOW" }) {
  const multi = !!onPickMany;
  const [picked, setPicked] = useState([]); // multi-select: kept while you search again
  const keyOfResult = (r) => `${r.media === "movie" ? "m" : "t"}${r.id}`;
  const isOwned = (r) => owned.some((s) => (s.tmdbId && s.tmdbId === r.id && (s.media || "tv") === (r.media || "tv")) || norm(s.name) === norm(r.name));
  const togglePick = (r) =>
    setPicked((p) =>
      p.some((x) => x.key === keyOfResult(r))
        ? p.filter((x) => x.key !== keyOfResult(r))
        : [...p, { key: keyOfResult(r), name: r.name, tmdbId: r.id, poster: posterUrl(r.poster_path), media: r.media || "tv" }]
    );
  const [q, setQ] = useState("");
  const [raw, setRaw] = useState(null); // everything TMDb returned
  const [cartoonsOnly, setCartoonsOnlyState] = useState(true);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  useEffect(() => {
    store.get("sv:cartoonsOnly").then((v) => { if (v === "0") setCartoonsOnlyState(false); });
  }, []);
  const setCartoonsOnly = (v) => {
    setCartoonsOnlyState(v);
    store.set("sv:cartoonsOnly", v ? "1" : "0");
  };
  const [kind, setKindState] = useState("both"); // both | tv | movie
  useEffect(() => {
    store.get("sv:showKind").then((v) => { if (v === "tv" || v === "movie") setKindState(v); });
  }, []);
  const setKind = (v) => {
    setKindState(v);
    store.set("sv:showKind", v);
  };
  const wanted = raw ? raw.filter((r) => kind === "both" || (r.media || "tv") === kind) : null;
  const shown = wanted ? (cartoonsOnly ? wanted.filter(isAnimation) : wanted) : null;
  const cap = multi ? 18 : 12;
  const tvList = shown ? shown.filter((r) => (r.media || "tv") === "tv").slice(0, cap) : [];
  const movieList = shown ? shown.filter((r) => r.media === "movie").slice(0, cap) : [];
  const results = shown ? [...tvList, ...movieList] : null;
  const hidden = wanted && shown ? wanted.length - shown.length : 0;
  const [custom, setCustom] = useState("");

  const search = async () => {
    if (!q.trim() || !tmdbKey) return;
    setLoading(true);
    setErr("");
    try {
      let tv = [];
      let movies = [];
      let tvErr = null;
      let movieErr = null;
      await Promise.all([
        searchTmdbPages("tv", tmdbKey, q.trim()).then((l) => { tv = l; }).catch((e) => { tvErr = e; }),
        searchTmdbPages("movie", tmdbKey, q.trim()).then((l) => { movies = l; }).catch((e) => { movieErr = e; }),
      ]);
      if (tvErr && movieErr) {
        // both direct lookups failed: try the plain TV search before giving up
        tv = (await searchTV(tmdbKey, q.trim())).map((r) => ({ ...r, media: "tv" }));
      }
      setRaw([...tv, ...movies]);
    } catch (e) {
      setErr(e.message || "Search failed.");
      setRaw(null);
    }
    setLoading(false);
  };

  const addCustom = () => {
    const n = custom.trim();
    if (!n) return;
    if (multi) {
      setPicked((p) => (p.some((x) => x.key === "c:" + norm(n)) ? p : [...p, { key: "c:" + norm(n), name: n, tmdbId: null, poster: null }]));
      setCustom("");
    } else {
      onPick({ name: n, tmdbId: null, poster: null });
    }
  };

  return (
    <Sheet title={multi ? "ADD SHOWS" : title} onClose={onClose}>
      {!tmdbKey ? (
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontFamily: F.body, fontSize: 14, marginBottom: 8 }}>
            Paste your TMDb API key to search shows with real posters.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              style={inputStyle}
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder="TMDb API key"
              autoCapitalize="off"
              autoCorrect="off"
            />
            <button
              className="sv-btn"
              style={btn(C.cyan)}
              onClick={() => keyDraft.trim() && onSaveKey(keyDraft.trim())}
            >
              SAVE
            </button>
          </div>
        </div>
      ) : (
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              style={inputStyle}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && search()}
              placeholder="Search cartoons & movies…"
            />
            <button className="sv-btn" style={btn(C.cyan)} onClick={search}>
              GO
            </button>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button onClick={() => setCartoonsOnly(true)} aria-pressed={cartoonsOnly} style={{ fontFamily: F.mono, fontSize: 12, fontWeight: 700, padding: "5px 10px", border: `2px solid ${C.ink}`, background: cartoonsOnly ? C.yellow : C.paper, color: cartoonsOnly ? "var(--on-accent)" : C.ink, cursor: "pointer" }}>🎨 Cartoons &amp; anime</button>
            <button onClick={() => setCartoonsOnly(false)} aria-pressed={!cartoonsOnly} style={{ fontFamily: F.mono, fontSize: 12, fontWeight: 700, padding: "5px 10px", border: `2px solid ${C.ink}`, background: !cartoonsOnly ? C.yellow : C.paper, color: !cartoonsOnly ? "var(--on-accent)" : C.ink, cursor: "pointer" }}>📺 All TV</button>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
            {[["both", "TV + Movies"], ["tv", "TV series"], ["movie", "🎬 Movies"]].map(([id, label]) => (
              <button key={id} onClick={() => setKind(id)} aria-pressed={kind === id} style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, padding: "4px 9px", border: `2px solid ${C.ink}`, background: kind === id ? C.cyan : C.paper, color: C.ink, cursor: "pointer" }}>{label}</button>
            ))}
          </div>
          {loading && <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 10 }}>Searching…</div>}
          {err && <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 10, color: C.magenta }}>{err}</div>}
          {results && results.length === 0 && (
            <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 10 }}>
              {hidden > 0 ? `No cartoons found for that. ${hidden} live-action result${hidden === 1 ? " is" : "s are"} hidden. Tap "All TV" to see them.` : "No shows found. Try another title."}
            </div>
          )}
          {results && results.length > 0 && cartoonsOnly && hidden > 0 && (
            <div style={{ fontFamily: F.mono, fontSize: 11, marginTop: 10, opacity: 0.75 }}>{hidden} live-action result{hidden === 1 ? "" : "s"} hidden.</div>
          )}
          {multi && results && results.length > 0 && (
            <div style={{ fontFamily: F.mono, fontSize: 11, marginTop: 10 }}>Tap every show you want. You can search again and keep picking.</div>
          )}
          {[["tv", "TV SERIES", tvList], ["movie", "MOVIES", movieList]].map(([id, heading, list]) =>
            list.length > 0 ? (
              <div key={id} style={{ marginTop: 14 }}>
                {tvList.length > 0 && movieList.length > 0 && (
                  <div style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, marginBottom: 8 }}>{heading}</div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
                  {list.map((r) => {
                const on = multi && picked.some((x) => x.key === keyOfResult(r));
                const have = multi && isOwned(r);
                return (
                <button
                  key={r.id}
                  onClick={() => (multi ? (have ? null : togglePick(r)) : onPick({ name: r.name, tmdbId: r.id, poster: posterUrl(r.poster_path), media: r.media || "tv" }))}
                  aria-pressed={multi ? on : undefined}
                  aria-label={multi ? `${on ? "Deselect" : "Select"} ${r.name}` : undefined}
                  style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: have ? "default" : "pointer", opacity: have ? 0.5 : 1, position: "relative" }}
                >
                  <div style={{ border: on ? `4px solid ${C.magenta}` : BORDER, boxShadow: "3px 3px 0 " + (on ? C.magenta : C.shadow), lineHeight: 0, position: "relative" }}>
                    <Poster show={{ name: r.name, poster: posterUrl(r.poster_path) }} w="100%" h={130} />
                    {(on || have) && (
                      <span style={{ position: "absolute", top: 6, right: 6, minWidth: 26, height: 26, padding: "0 6px", boxSizing: "border-box", borderRadius: 13, background: have ? C.ink : C.magenta, color: "#fff", fontFamily: F.mono, fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                        {have ? "IN VAULT" : "✓"}
                      </span>
                    )}
                  </div>
                  <div style={{ fontFamily: F.body, fontWeight: 700, fontSize: 12, marginTop: 6, color: C.ink }}>
                    {r.name}
                  </div>
                  <div style={{ fontFamily: F.mono, fontSize: 10, color: C.ink }}>
                    {(r.first_air_date || "").slice(0, 4)}
                  </div>
                </button>
                );
              })}
                </div>
              </div>
            ) : null
          )}
        </div>
      )}

      <div style={{ borderTop: "3px dashed " + C.ink, paddingTop: 14 }}>
        <div style={{ fontFamily: F.body, fontSize: 14, marginBottom: 8 }}>Or add a show by name:</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            style={inputStyle}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Custom show name"
          />
          <button
            className="sv-btn"
            style={btn(C.yellow)}
            onClick={addCustom}
          >
            {multi ? "＋" : "ADD"}
          </button>
        </div>
      </div>

      {multi && picked.length > 0 && (
        <div style={{ position: "sticky", bottom: -16, margin: "14px -16px -16px", padding: "10px 16px 16px", background: C.paper, borderTop: `3px solid ${C.ink}` }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
            {picked.map((p) => (
              <button key={p.key} onClick={() => setPicked((x) => x.filter((y) => y.key !== p.key))} aria-label={`Remove ${p.name}`} style={{ fontFamily: F.mono, fontSize: 11, border: `2px solid ${C.ink}`, background: C.yellow, color: "var(--on-accent)", padding: "2px 8px", cursor: "pointer" }}>
                {p.name} ✕
              </button>
            ))}
          </div>
          <button className="sv-btn" onClick={() => onPickMany(picked)} style={{ ...btn(C.cyan), width: "100%", fontSize: 20, padding: "6px 0" }}>
            ADD {picked.length} SHOW{picked.length === 1 ? "" : "S"}
          </button>
        </div>
      )}
    </Sheet>
  );
}

function SwitchShowSheet({ shows, onChoose, onSearchNew, onClose }) {
  return (
    <Sheet title="SWITCH SHOW" onClose={onClose}>
      {shows.length === 0 && (
        <div style={{ fontFamily: F.body, fontSize: 14, marginBottom: 12 }}>
          No shows saved yet. Add the first one below.
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {shows.map((sh) => (
          <button
            key={sh.id}
            className="sv-btn"
            onClick={() => onChoose(sh.id)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: C.paper,
              border: BORDER,
              boxShadow: "4px 4px 0 " + C.shadow,
              padding: 8,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            <div style={{ border: BORDER, lineHeight: 0 }}>
              <Poster show={sh} w={40} h={60} />
            </div>
            <div style={{ fontFamily: F.body, fontWeight: 800, fontSize: 16, color: C.ink }}>{sh.name}</div>
          </button>
        ))}
        <button className="sv-btn" onClick={onSearchNew} style={{ ...btn(C.yellow), textAlign: "center" }}>
          + SEARCH / ADD NEW SHOW
        </button>
      </div>
    </Sheet>
  );
}

function SessionCard({ session, pred, show, onConfirm, onSwitch, onDiscard }) {
  const shown = session.items.slice(0, 4);
  const extra = session.items.length - shown.length;
  const span =
    session.start === session.end ? fmtTime(session.start) : `${fmtTime(session.start)} – ${new Date(session.end).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  return (
    <div style={{ background: C.paper, border: BORDER, boxShadow: SHADOW, marginBottom: 20 }}>
      <div
        style={{
          background: C.yellow, color: "var(--on-accent)",
          borderBottom: BORDER,
          padding: "6px 12px",
          fontFamily: F.display,
          fontSize: 22,
          letterSpacing: 1,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>NEW WATCH SESSION</span>
        <span style={{ fontFamily: F.mono, fontSize: 12 }}>{session.items.length} captures</span>
      </div>
      <div style={{ padding: 12 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          {shown.map((it) => (
            <div
              key={it.id}
              style={{ width: 64, height: 64, border: BORDER, background: C.bg, position: "relative", overflow: "hidden", flex: "0 0 auto" }}
            >
              {it.thumb ? (
                <img src={it.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              ) : (
                <div style={{ fontFamily: F.display, fontSize: 14, textAlign: "center", paddingTop: 20 }}>VIDEO</div>
              )}
              {it.kind === "video" && (
                <span
                  style={{
                    position: "absolute",
                    left: 0,
                    bottom: 0,
                    background: C.ink,
                    color: C.paper,
                    fontSize: 10,
                    padding: "0 4px",
                  }}
                >
                  ▶
                </span>
              )}
            </div>
          ))}
          {extra > 0 && (
            <div
              style={{
                width: 64,
                height: 64,
                border: BORDER,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: F.display,
                fontSize: 22,
                background: C.cyan, color: "var(--on-accent)",
                flex: "0 0 auto",
              }}
            >
              +{extra}
            </div>
          )}
        </div>
        <div style={{ fontFamily: F.mono, fontSize: 11, marginBottom: 10 }}>{span}</div>

        {pred && show ? (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontFamily: F.body, fontWeight: 800, fontSize: 18 }}>Looks like {show.name}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
              <div style={{ flex: 1, height: 14, border: BORDER, background: "#fff" }}>
                <div style={{ width: pred.conf + "%", height: "100%", background: C.magenta }} />
              </div>
              <div style={{ fontFamily: F.display, fontSize: 22 }}>{pred.conf}%</div>
            </div>
            <div style={{ fontFamily: F.mono, fontSize: 11, marginTop: 4 }}>{pred.why}</div>
          </div>
        ) : (
          <div style={{ fontFamily: F.body, fontSize: 14, marginBottom: 12 }}>
            No match yet. Pick the show once and the vault starts learning it.
          </div>
        )}

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {pred && show && (
            <button className="sv-btn" style={btn(C.cyan)} onClick={onConfirm}>
              ✓ CONFIRM
            </button>
          )}
          <button className="sv-btn" style={btn()} onClick={onSwitch}>
            ✎ {pred && show ? "SWITCH SHOW" : "PICK SHOW"}
          </button>
          <button
            onClick={onDiscard}
            style={{ background: "none", border: "none", fontFamily: F.mono, fontSize: 12, textDecoration: "underline", cursor: "pointer", color: C.ink }}
          >
            discard
          </button>
        </div>
      </div>
    </div>
  );
}

function Burst({ burst, onDone }) {
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(onDone, 950);
    return () => clearTimeout(t);
  }, [burst, onDone]);
  if (!burst) return null;
  return createPortal(
    <div style={{ position: "fixed", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 1000 }}>
      <div
        className="sv-pop"
        style={{
          fontFamily: F.display,
          fontSize: 46,
          letterSpacing: 2,
          background: C.yellow, color: "var(--on-accent)",
          border: BORDER,
          boxShadow: "8px 8px 0 " + C.shadow,
          padding: "6px 22px",
          transform: "rotate(-6deg)",
        }}
      >
        {burst.text}
      </div>
    </div>,
    document.body
  );
}

/* ============================== Main =============================== */

/* ===================== Full-screen player + story share ===================== */

function Lightbox({ scene, show, onClose }) {
  useBackLayer(true, onClose);
  const isVideo = scene.mediaType === "video" || scene.kind === "video";
  const mood = moodOnScene(scene);
  const [src, setSrc] = useState(null);
  const [state, setState] = useState(isVideo ? "loading" : "ready"); // loading | ready | missing | broken
  const [reload, setReload] = useState(0);
  const [attachMsg, setAttachMsg] = useState("");
  const attachRef = useRef(null);
  const attach = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const ok = await saveClipBlob(scene.id, f);
    if (ok) {
      setAttachMsg("");
      setState("loading");
      setReload((n) => n + 1);
    } else {
      setAttachMsg("Couldn't save that file. The phone may be out of space.");
    }
  };

  useEffect(() => {
    if (!isVideo) return undefined;
    let alive = true;
    let url = null;
    (async () => {
      const blob = await getClipBlob(scene.id);
      if (!alive) return;
      if (!blob) {
        setState("missing");
        return;
      }
      url = URL.createObjectURL(blob);
      setSrc(url);
      setState("ready");
    })();
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [scene.id, isVideo, reload]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const note =
    state === "loading"
      ? "Loading clip…"
      : state === "missing"
      ? "No video file is saved for this scene (it was imported before clips were stored, or the phone was out of space)."
      : state === "broken"
      ? "This phone can't play this video format inside the app. Try Share Clip to open it somewhere else."
      : "";
  const showVideo = isVideo && state === "ready" && src;

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 960,
        background: "rgba(10,10,12,0.96)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: "max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom))",
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, color: "#FAF9F5" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: F.display, fontSize: 24, letterSpacing: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {show ? show.name : "Unsorted"}
          </div>
          <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.75 }}>
            {fmtDate(scene.ts)}
            {mood ? ` · ${mood.icon}${mood.label ? ` ${mood.label}` : ""}` : ""}
          </div>
        </div>
        <button
          className="sv-btn"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close"
          style={{ ...btn(), padding: "2px 12px", fontSize: 22, flex: "0 0 auto" }}
        >
          ✕
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12 }}>
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ maxWidth: "100%", maxHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 0 }}
        >
          {showVideo ? (
            <video
              src={src}
              poster={scene.thumb || undefined}
              controls
              autoPlay
              playsInline
              onError={() => setState("broken")}
              style={{ maxWidth: "100%", maxHeight: "74vh", background: "#000", border: `3px solid ${"#FAF9F5"}` }}
            />
          ) : scene.thumb ? (
            <img src={scene.thumb} alt="" style={{ maxWidth: "100%", maxHeight: "74vh", objectFit: "contain", border: `3px solid ${"#FAF9F5"}` }} />
          ) : (
            <div style={{ fontFamily: F.display, fontSize: 32, color: "#FAF9F5" }}>NO PREVIEW</div>
          )}
        </div>
        {note && <div style={{ fontFamily: F.mono, fontSize: 12, color: "#FAF9F5", textAlign: "center", maxWidth: 420 }}>{note}</div>}
        {state === "missing" && (
          <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <input ref={attachRef} type="file" accept="video/*" onChange={attach} style={{ display: "none" }} />
            <button className="sv-btn" onClick={() => attachRef.current && attachRef.current.click()} style={{ ...btn(C.yellow), fontSize: 16 }}>RE-ATTACH VIDEO</button>
            {attachMsg && <div style={{ fontFamily: F.mono, fontSize: 11, color: "#FAF9F5" }}>{attachMsg}</div>}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

/* ============================ Display modes: wall, timeline, mood board, viewer, wrapped ============================ */

const isVideoScene = (s) => s.mediaType === "video" || s.kind === "video";
const dayKey = (ts) => new Date(ts).toDateString();
// Reads a video file's duration in seconds (null if the phone can't read it).
const videoDuration = (file) => measureBlobDuration(file);
const fmtDay = (ts) => new Date(ts).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const fmtClock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const THEME_ICONS = { scene: "🎬", comic: "💥", film: "🎞️", polaroid: "📸", minimal: "⚪", neon: "💡", tv: "📺", vhs: "📼", manga: "📖", sticker: "⭐", glass: "🧊" };
const SHARE_THEMES = [
  { id: "scene", label: "Scene" },
  { id: "comic", label: "Comic" },
  { id: "film", label: "Film" },
  { id: "polaroid", label: "Polaroid" },
  { id: "minimal", label: "Minimal" },
  { id: "tv", label: "Retro TV" },
  { id: "vhs", label: "VHS" },
  { id: "glass", label: "Glass" },
];

function MoodBoard({ scenes, active, onPick, onAddMood }) {
  const counts = {};
  scenes.forEach((s) => { if (s.mood) counts[s.mood] = (counts[s.mood] || 0) + 1; });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const list = MOODS.filter((m) => counts[m.id] || active === m.id);
  const seen = new Set(list.map((m) => m.id));
  scenes.forEach((s) => {
    if (s.mood && !seen.has(s.mood)) {
      const m = moodOnScene(s);
      if (m) { list.push(m); seen.add(m.id); }
    }
  });
  return (
    <div style={{ marginBottom: 16 }}>
      {total > 0 && (
        <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", marginBottom: 12, background: `color-mix(in srgb, ${C.ink} 10%, transparent)` }}>
          {list.filter((m) => counts[m.id]).map((m) => (
            <div key={m.id} style={{ flex: counts[m.id], background: m.color }} />
          ))}
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {list.map((m) => {
          const n = counts[m.id] || 0;
          return (
            <Bubble key={m.id} icon={m.icon} label={`${m.label || m.icon}${n ? ` (${n})` : ""}`} toggle active={active === m.id} ring={m.color} badge={n || null} dim={n === 0 && active !== m.id} size={44} onClick={() => onPick(m.id)} />
          );
        })}
        <Bubble icon="＋" label="Add your own mood" dashed size={44} onClick={onAddMood} />
      </div>
    </div>
  );
}

/* ============================ Mood editor + season/episode picker ============================ */

// Emojis kept to ones older Android phones can draw.
const MOOD_EMOJI_CHOICES = [
  "😀","😃","😄","😁","😆","😅","😂","🤣","🙂","🙃","😉","😊","😇","🥰","😍","🤩","😘","😋","😛","😜","🤪","🤑","🤗","🤭","🤫","🤔","🤨","😐","😑","😶","😏","😒","🙄","😬","😌","😔","😪","😴","🤢","🤮","🥵","🥶","😵","🤯","🤠","🥳","😎","🤓","😕","🙁","☹️","😮","😯","😲","😳","🥺","😨","😰","😥","😢","😭","😱","😖","😣","😞","😩","😫","🥱","😤","😡","😠","🤬","😈","👿","💀","☠️","🤡","👻","👽","🤖","🎃","😺","😹","😻","😿","😾","🙈","🙉","🙊","💋","💘","💝","💖","💗","💓","💕","💔","❤️","🧡","💛","💚","💙","💜","🖤","💯","💢","💥","💫","💦","💬","💤","👀","🧠","💪","👏","🙌","🙏","👍","👎","👊","👑","🎉","🎊","🎈","🎁","🏆","🥇","⭐","🌟","✨","🔥","⚡","🌈","☀️","🌙","🌧️","⛈️","🌪️","❄️","🍿","🎬","📺","🎮","🎯","🎵","🎶","🎤","🎧","📸","💎","🕹️","🚀","🦸","🐉","🦖","🍕","🍔","🍩","☕",
];
const MOOD_COLOR_CHOICES = ["#FF5A36", "#FFD93B", "#FF7EB6", "#00D2FF", "#7B8CDE", "#FF3B30", "#B86BFF", "#2EE59D", "#FF9F1C", "#8AC926", "#1982C4", "#F15BB5"];

function MoodEditor({ onAdd, onRemove, onClose, applyTo = null, onAddOnce = null }) {
  const [icon, setIcon] = useState("");
  const [label, setLabel] = useState("");
  const [color, setColor] = useState(MOOD_COLOR_CHOICES[0]);
  const [keep, setKeep] = useState(false); // off = one-off mood for this scene only
  const custom = MOODS.filter((m) => m.custom);
  const canSave = !!icon.trim();
  const oneOff = !!applyTo && !keep && !!onAddOnce;
  const save = () => {
    if (!canSave) return;
    const m = { id: "m" + Date.now().toString(36), icon: icon.trim(), label: label.trim().slice(0, 22), color };
    if (oneOff) {
      onAddOnce(m);
      setIcon("");
      setLabel("");
      onClose();
      return;
    }
    onAdd(m);
    setIcon("");
    setLabel("");
  };
  return (
    <Sheet title={applyTo ? "MOOD FOR THIS SCENE" : "NEW MOOD"} onClose={onClose} z={947}>
      <div style={{ display: "flex", gap: 8, alignItems: "stretch", marginBottom: 10 }}>
        <input
          value={icon}
          onChange={(e) => setIcon(e.target.value)}
          maxLength={8}
          placeholder="🙂"
          aria-label="Mood emoji"
          style={{ width: 64, textAlign: "center", fontSize: 28, border: "3px solid #000000", borderRadius: 0, background: SOFT, color: C.ink, padding: 4 }}
        />
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={22}
          placeholder="Name (optional)"
          aria-label="Mood name"
          style={{ flex: 1, minWidth: 0, fontFamily: F.mono, fontSize: 14, border: "3px solid #000000", borderRadius: 0, background: SOFT, color: C.ink, padding: "4px 8px" }}
        />
      </div>
      <div style={{ fontFamily: F.mono, fontSize: 11, marginBottom: 6 }}>PICK AN EMOJI (or type any from your keyboard)</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
        {MOOD_EMOJI_CHOICES.map((e) => (
          <button key={e} onClick={() => setIcon(e)} aria-label={`Use ${e}`} style={{ fontSize: 20, width: 38, height: 38, borderRadius: 2, border: "3px solid #000000", background: icon === e ? "#FFD400" : SOFT, boxShadow: "2px 2px 0 #000000", cursor: "pointer", padding: 0, lineHeight: 1 }}>{e}</button>
        ))}
      </div>
      <div style={{ fontFamily: F.mono, fontSize: 11, marginBottom: 6 }}>COLOUR</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        {MOOD_COLOR_CHOICES.map((c) => (
          <button key={c} onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color === c} style={{ width: 32, height: 32, borderRadius: 2, background: c, border: color === c ? `3px solid ${C.ink}` : "3px solid #000000", boxShadow: color === c ? "3px 3px 0 #000000" : "2px 2px 0 #000000", cursor: "pointer", padding: 0 }} />
        ))}
      </div>
      {applyTo && (
        <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontFamily: F.mono, fontSize: 12, lineHeight: 1.35, marginBottom: 12, cursor: "pointer" }}>
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, flex: "0 0 auto", accentColor: "#FFD400" }} />
          <span>Save to my moods to use it again. Leave off to use it on this scene only.</span>
        </label>
      )}
      <button className="sv-btn" onClick={save} disabled={!canSave} style={{ ...btn(C.yellow), width: "100%", fontSize: 18, padding: "10px 0", opacity: canSave ? 1 : 0.5 }}>
        {oneOff ? "USE ONCE" : "ADD"} {icon.trim() || "MOOD"} {label.trim()}
      </button>
      {custom.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontFamily: F.mono, fontSize: 11, marginBottom: 6 }}>YOUR MOODS</div>
          <div style={{ display: "grid", gap: 6 }}>
            {custom.map((m) => (
              <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, border: "3px solid #000000", boxShadow: "3px 3px 0 #000000", padding: "6px 8px", background: SOFT }}>
                <span style={{ width: 32, height: 32, flex: "0 0 auto", borderRadius: 2, background: m.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, border: "2px solid #000000" }}>{m.icon}</span>
                <span style={{ flex: 1, minWidth: 0, fontFamily: F.mono, fontSize: 13, lineHeight: 1.25, overflowWrap: "anywhere" }}>{m.label}</span>
                <button onClick={() => { if (window.confirm(`Delete the "${m.label}" mood? Scenes tagged with it become untagged.`)) onRemove(m.id); }} aria-label={`Delete ${m.label}`} style={{ ...btn(), width: 36, height: 36, padding: 0, fontSize: 15, lineHeight: 1, flex: "0 0 auto" }}>🗑️</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

const tmdbCache = {};
async function tmdbGet(path, key) {
  return tmdbFetch(path, key);
}
const parseEpisodeTag = (str) => {
  const m = /S(\d+)\s*[·.\-_ ]*\s*E(\d+)/i.exec(str || "");
  return m ? { s: +m[1], e: +m[2] } : null;
};
const fmtEpisodeTag = (s, e) => `S${s} · E${e}`;
const clampNum = (v) => Math.min(99, Math.max(1, parseInt(String(v).replace(/\D/g, ""), 10) || 1));

function Stepper({ label, value, onChange }) {
  const b = { ...btn(), width: 42, height: 42, fontSize: 22, padding: 0, lineHeight: 1 };
  return (
    <div style={{ flex: 1, textAlign: "center" }}>
      <div style={{ fontFamily: F.mono, fontSize: 11, marginBottom: 4 }}>{label}</div>
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 6 }}>
        <button onClick={() => onChange(clampNum(value - 1))} aria-label={`${label} minus`} style={b}>−</button>
        <input
          value={value}
          inputMode="numeric"
          onChange={(e) => onChange(clampNum(e.target.value))}
          aria-label={label}
          style={{ width: 54, height: 42, boxSizing: "border-box", textAlign: "center", fontFamily: F.display, fontSize: 22, border: "3px solid #000000", borderRadius: 0, background: SOFT, color: C.ink }}
        />
        <button onClick={() => onChange(clampNum(value + 1))} aria-label={`${label} plus`} style={b}>＋</button>
      </div>
    </div>
  );
}

function EpisodePicker({ scene, show, tmdbKey, onSave, onClose }) {
  const parsed = parseEpisodeTag(scene.episode);
  const [season, setSeason] = useState(parsed ? parsed.s : 1);
  const [episode, setEpisode] = useState(parsed ? parsed.e : 1);
  const [custom, setCustom] = useState(scene.episode && !parsed ? scene.episode : "");
  const [seasons, setSeasons] = useState(null); // null = not loaded yet
  const [eps, setEps] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | loading | error
  const tmdbId = show && show.tmdbId;
  const canTmdb = !!(tmdbKey && tmdbId && !(show && show.media === "movie"));

  useEffect(() => {
    if (!canTmdb) return undefined;
    let alive = true;
    setStatus("loading");
    (async () => {
      try {
        const ck = `tv:${tmdbId}`;
        const data = tmdbCache[ck] || (tmdbCache[ck] = await tmdbGet(`/tv/${tmdbId}`, tmdbKey));
        if (!alive) return;
        setSeasons((data.seasons || []).filter((s) => s.season_number > 0).map((s) => ({ n: s.season_number, count: s.episode_count })));
        setStatus("idle");
      } catch (e) {
        if (alive) setStatus("error");
      }
    })();
    return () => { alive = false; };
  }, [canTmdb, tmdbId, tmdbKey]);

  useEffect(() => {
    if (!canTmdb || !seasons || !seasons.length) return undefined;
    let alive = true;
    setEps(null);
    (async () => {
      try {
        const ck = `tv:${tmdbId}:s${season}`;
        const data = tmdbCache[ck] || (tmdbCache[ck] = await tmdbGet(`/tv/${tmdbId}/season/${season}`, tmdbKey));
        if (alive) setEps((data.episodes || []).map((e) => ({ n: e.episode_number, name: e.name })));
      } catch (e) {
        if (alive) setEps([]);
      }
    })();
    return () => { alive = false; };
  }, [seasons, season, canTmdb, tmdbId, tmdbKey]);

  const hint = { fontFamily: F.mono, fontSize: 11, marginBottom: 6 };
  return (
    <Sheet title="SEASON & EPISODE" onClose={onClose} z={947}>
      <div style={{ fontFamily: F.mono, fontSize: 12, marginBottom: 12 }}>{show ? show.name : "Unsorted scene"}{scene.episode ? ` · now ${scene.episode}` : ""}</div>

      {canTmdb && (
        <div style={{ marginBottom: 16 }}>
          <div style={hint}>FROM TMDB · tap an episode to save it</div>
          {status === "loading" && <div style={{ fontFamily: F.mono, fontSize: 12 }}>Loading seasons…</div>}
          {status === "error" && <div style={{ fontFamily: F.mono, fontSize: 12 }}>Couldn't reach TMDb. Use the numbers below instead.</div>}
          {seasons && seasons.length === 0 && <div style={{ fontFamily: F.mono, fontSize: 12 }}>TMDb has no seasons for this show. Use the numbers below.</div>}
          {seasons && seasons.length > 0 && (
            <>
              <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8 }}>
                {seasons.map((s) => (
                  <button key={s.n} onClick={() => setSeason(s.n)} aria-pressed={season === s.n} style={{ flex: "0 0 auto", fontFamily: F.mono, fontWeight: 700, fontSize: 13, padding: "6px 12px", border: "3px solid #000000", borderRadius: 2, boxShadow: "2px 2px 0 #000000", background: season === s.n ? "#FFD400" : SOFT, color: season === s.n ? "#111111" : C.ink, cursor: "pointer" }}>
                    Season {s.n}
                  </button>
                ))}
              </div>
              <div style={{ maxHeight: "34vh", overflowY: "auto", border: "3px solid #000000", background: SOFT }}>
                {eps === null && <div style={{ padding: 10, fontFamily: F.mono, fontSize: 12 }}>Loading episodes…</div>}
                {eps && eps.length === 0 && <div style={{ padding: 10, fontFamily: F.mono, fontSize: 12 }}>No episode list for this season.</div>}
                {eps && eps.map((e) => (
                  <button key={e.n} onClick={() => onSave(fmtEpisodeTag(season, e.n))} style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 10px", border: "none", borderBottom: "2px solid #000000", borderRadius: 0, background: parsed && parsed.s === season && parsed.e === e.n ? "#FFD400" : "transparent", color: parsed && parsed.s === season && parsed.e === e.n ? "#111111" : C.ink, fontFamily: F.mono, fontSize: 13, lineHeight: 1.3, cursor: "pointer" }}>
                    <b style={{ background: "#000000", color: "#FFD400", padding: "1px 6px", marginRight: 8 }}>E{e.n}</b>{e.name || "Untitled"}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div style={hint}>{canTmdb ? "OR SET THE NUMBERS YOURSELF" : "SET THE NUMBERS"}</div>
      <div style={{ display: "flex", gap: 12, marginBottom: 12 }}>
        <Stepper label="SEASON" value={season} onChange={setSeason} />
        <Stepper label="EPISODE" value={episode} onChange={setEpisode} />
      </div>
      <button className="sv-btn" onClick={() => onSave(fmtEpisodeTag(season, episode))} style={{ ...btn(C.yellow), width: "100%", fontSize: 18, padding: "10px 0", marginBottom: 16 }}>
        SAVE {fmtEpisodeTag(season, episode)}
      </button>

      <div style={hint}>OR TYPE ANYTHING (Book 1 · Ep. 5, Movie, Special…)</div>
      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={24} placeholder="Custom label" style={{ flex: 1, minWidth: 0, fontFamily: F.mono, fontSize: 14, border: "3px solid #000000", borderRadius: 0, background: SOFT, color: C.ink, padding: "4px 8px" }} />
        <button className="sv-btn" disabled={!custom.trim()} onClick={() => onSave(custom.trim().slice(0, 24))} style={{ ...btn(C.yellow), fontSize: 16, padding: "4px 14px", opacity: custom.trim() ? 1 : 0.5 }}>SAVE</button>
      </div>
      {scene.episode && (
        <button className="sv-btn" onClick={() => onSave("")} style={{ ...btn(), width: "100%", fontSize: 15, padding: "4px 0" }}>🗑️ REMOVE EPISODE TAG</button>
      )}
    </Sheet>
  );
}

function ReelRailItem({ icon, label, onClick, on }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
      <button
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        aria-label={label}
        style={{ width: 46, height: 46, borderRadius: 2, border: "3px solid #000000", background: on ? "#FFD400" : "#141418", color: "#fff", fontSize: 22, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0, lineHeight: 1, boxShadow: "3px 3px 0 #000000" }}
      >
        {icon}
      </button>
      <span style={{ fontFamily: F.mono, fontSize: 9, fontWeight: 700, color: "#fff", background: "#000000", padding: "1px 5px", lineHeight: 1.3 }}>{label}</span>
    </div>
  );
}

function ViewerPage({ scene, show, index, total, onMood, onEpisodeOpen, onShare, onDelete, onAddMood, onNoteOpen = () => {} }) {
  const ref = useRef(null);
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const [active, setActive] = useState(false);
  const [src, setSrc] = useState(null);
  const [vstate, setVstate] = useState("idle"); // idle | loading | ready | missing | broken
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [trayOpen, setTrayOpen] = useState(false);
  const isVid = isVideoScene(scene);
  const mood = moodOnScene(scene);
  const light = "#FAF9F5";

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setActive(true); return undefined; }
    const io = new IntersectionObserver(([e]) => setActive(e.intersectionRatio > 0.6), { threshold: [0, 0.6, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!active) { setSrc(null); setVstate("idle"); setPaused(false); setProgress(0); setTrayOpen(false); }
  }, [active]);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const play = async () => {
    setVstate("loading");
    const blob = await getClipBlob(scene.id);
    if (!blob) { setVstate("missing"); return; }
    setSrc(URL.createObjectURL(blob));
    setVstate("ready");
  };
  // Reels-style: a clip starts by itself when it scrolls into view.
  useEffect(() => {
    if (active && isVid && vstate === "idle") play();
  }, [active, isVid, vstate]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !src) return;
    v.muted = muted;
  }, [muted, src]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !src) return;
    const p = v.play();
    if (p && p.catch) {
      p.catch(() => {
        // browsers can refuse sound without a tap: retry silently, then wait for a tap
        v.muted = true;
        setMuted(true);
        const q = v.play();
        if (q && q.catch) q.catch(() => setPaused(true));
      });
    }
  }, [src]);

  const toggle = () => {
    const v = videoRef.current;
    if (!isVid || vstate !== "ready" || !v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  const seek = (e) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v || !v.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    v.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * v.duration;
  };
  const attach = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const ok = await saveClipBlob(scene.id, f);
    if (ok) { setVstate("idle"); setSrc(null); }
    else setVstate("broken");
  };
  const note = vstate === "loading" ? "Loading clip…" : vstate === "broken" ? "This phone can't play this video here." : "";

  return (
    <div ref={ref} style={{ height: "100%", flex: "0 0 auto", scrollSnapAlign: "start", scrollSnapStop: "always", position: "relative", overflow: "hidden", background: "#000", color: light }}>
      {scene.thumb && (
        <img src={scene.thumb} alt="" aria-hidden="true" style={{ position: "absolute", left: "-10%", top: "-10%", width: "120%", height: "120%", objectFit: "cover", filter: "blur(28px) brightness(0.5)" }} />
      )}
      <div onClick={toggle} style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {vstate === "ready" && src ? (
          <video
            ref={videoRef}
            src={src}
            poster={scene.thumb || undefined}
            autoPlay
            loop
            playsInline
            onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
            onPlay={() => setPaused(false)}
            onPause={() => setPaused(true)}
            onError={() => setVstate("broken")}
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
        ) : scene.thumb ? (
          <img src={scene.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        ) : (
          <div style={{ fontFamily: F.display, fontSize: 30 }}>NO PREVIEW</div>
        )}
      </div>

      {isVid && vstate === "ready" && paused && (
        <div style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 72, height: 72, borderRadius: 2, border: "4px solid #000000", background: "#FFD400", boxShadow: "4px 4px 0 #000000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, color: "#111111", paddingLeft: 6, pointerEvents: "none" }}>▶</div>
      )}
      {note && <div style={{ position: "absolute", left: 0, right: 0, top: "50%", textAlign: "center", fontFamily: F.mono, fontSize: 12, textShadow: "0 1px 3px #000" }}>{note}</div>}
      {vstate === "missing" && (
        <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: "min(82%, 320px)", textAlign: "center", background: "rgba(0,0,0,0.7)", border: `2px solid ${light}`, padding: 14 }}>
          <div style={{ fontFamily: F.mono, fontSize: 12, marginBottom: 10 }}>No video file is saved for this scene.</div>
          <input ref={fileRef} type="file" accept="video/*" onChange={attach} style={{ display: "none" }} />
          <button className="sv-btn" onClick={() => fileRef.current && fileRef.current.click()} style={{ ...btn(C.yellow), fontSize: 16, color: "var(--on-accent)" }}>RE-ATTACH VIDEO</button>
        </div>
      )}

      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "46%", background: "linear-gradient(to top, rgba(0,0,0,0.82), rgba(0,0,0,0))", pointerEvents: "none" }} />

      <div style={{ position: "absolute", left: 66, right: 14, top: "max(14px, env(safe-area-inset-top))", height: 44, display: "flex", alignItems: "center", justifyContent: "space-between", pointerEvents: "none" }}>
        <span style={{ fontFamily: F.display, fontSize: 18, letterSpacing: 0.5, background: "#000000", color: "#FFD400", padding: "4px 10px", border: "2px solid #000000" }}>SCENES</span>
        <span style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 12, background: "#000000", color: "#ffffff", padding: "4px 8px" }}>{index + 1} / {total}</span>
      </div>

      <div style={{ position: "absolute", right: 10, bottom: "calc(150px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <ReelRailItem icon={mood ? mood.icon : "🙂"} label={mood ? "mood" : "set mood"} on={!!mood} onClick={() => setTrayOpen(true)} />
        <ReelRailItem icon="💬" label={scene.note ? "comment" : "add note"} on={!!scene.note} onClick={onNoteOpen} />
        <ReelRailItem icon="📤" label="share" onClick={onShare} />
        <ReelRailItem icon="🔖" label={scene.episode ? "episode" : "add ep."} on={!!scene.episode} onClick={onEpisodeOpen} />
        <ReelRailItem icon="🗑️" label="delete" onClick={onDelete} />
        {isVid && vstate === "ready" && <ReelRailItem icon={muted ? "🔇" : "🔊"} label={muted ? "muted" : "sound"} onClick={() => setMuted((m) => !m)} />}
      </div>

      <div style={{ position: "absolute", left: 12, right: 12, bottom: "calc(26px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", gap: 8 }}>
        {scene.note && (
          <div style={{ alignSelf: "flex-start", maxWidth: "88%", background: "#FFFDF0", color: "#111111", border: "3px solid #000000", boxShadow: "4px 4px 0 #000000", padding: "8px 10px", fontFamily: F.mono, fontWeight: 700, fontSize: 13, lineHeight: 1.3, overflowWrap: "anywhere" }}>{scene.note}</div>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <button onClick={(e) => { e.stopPropagation(); onEpisodeOpen(); }} style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 11, color: scene.episode ? "#111111" : "#ffffff", background: scene.episode ? "#FFD400" : "#141418", border: "2px solid #000000", borderRadius: 2, padding: "3px 8px", cursor: "pointer", boxShadow: "2px 2px 0 #000000" }}>
            {scene.episode ? `🔖 ${scene.episode}` : "＋ season / episode"}
          </button>
          {mood && (
            <button onClick={(e) => { e.stopPropagation(); setTrayOpen(true); }} style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 11, color: "#111111", background: mood.color || "#FFD400", border: "2px solid #000000", borderRadius: 2, padding: "3px 8px", cursor: "pointer", boxShadow: "2px 2px 0 #000000" }}>
              {mood.icon}{mood.label ? ` ${mood.label}` : ""}
            </button>
          )}
          {scene.duration ? <span style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 11, color: "#ffffff", background: "#000000", padding: "4px 8px" }}>▶ {fmtDuration(scene.duration)}</span> : null}
        </div>
        <div style={{ display: "flex", alignItems: "stretch", background: "#FFD400", border: "3px solid #000000", boxShadow: "4px 4px 0 #000000", minWidth: 0 }}>
          <span style={{ width: 40, flex: "0 0 auto", borderRight: "3px solid #000000", overflow: "hidden", background: "#141418", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>
            {show && show.poster ? <img src={show.poster} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : "🎬"}
          </span>
          <span style={{ flex: 1, minWidth: 0, padding: "8px 10px", fontFamily: F.display, fontSize: 16, letterSpacing: 0, color: "#111111", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", alignSelf: "center" }}>{show ? show.name : "Unsorted"}</span>
        </div>
      </div>

      {isVid && vstate === "ready" && (
        <div onClick={seek} style={{ position: "absolute", left: 0, right: 0, bottom: "env(safe-area-inset-bottom, 0px)", height: 18, display: "flex", alignItems: "flex-end", cursor: "pointer" }}>
          <div style={{ width: "100%", height: 5, background: "#000000" }}>
            <div style={{ width: `${progress * 100}%`, height: "100%", background: "#FFD400" }} />
          </div>
        </div>
      )}

      {trayOpen && (
        <div onClick={(e) => { e.stopPropagation(); setTrayOpen(false); }} style={{ position: "absolute", inset: 0, zIndex: 5, display: "flex", alignItems: "flex-end", background: "rgba(0,0,0,0.35)" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxHeight: "60%", overflowY: "auto", boxSizing: "border-box", background: "#141418", borderTop: "4px solid #000000", padding: "14px 12px calc(14px + env(safe-area-inset-bottom, 0px))" }}>
            <div style={{ fontFamily: F.mono, fontSize: 12, textAlign: "center", marginBottom: 10 }}>How does this scene feel?</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 14, justifyItems: "center" }}>
              {MOODS.map((m) => (
                <div key={m.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, width: "100%" }}>
                  <button onClick={() => { onMood(m.id); setTrayOpen(false); }} aria-label={m.label} aria-pressed={scene.mood === m.id} style={{ width: 52, height: 52, borderRadius: 2, border: "3px solid #000000", background: scene.mood === m.id ? "#FFD400" : "#1d1d22", boxShadow: "3px 3px 0 #000000", fontSize: 24, lineHeight: 1, cursor: "pointer", padding: 0 }}>{m.icon}</button>
                  <span style={{ fontFamily: F.mono, fontSize: 9, lineHeight: 1.15, textAlign: "center", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }}>{m.label}</span>
                </div>
              ))}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, width: "100%" }}>
                <button onClick={() => { setTrayOpen(false); onAddMood(scene); }} aria-label="Add your own mood" style={{ width: 52, height: 52, borderRadius: 2, border: "3px solid #000000", background: "#FAF9F5", color: "#111111", boxShadow: "3px 3px 0 #000000", fontSize: 26, lineHeight: 1, cursor: "pointer", padding: 0 }}>+</button>
                <span style={{ fontFamily: F.mono, fontSize: 9 }}>new mood</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Viewer({ scenes, startId, showById, onClose, onMood, onEpisodeOpen, onShare, onDelete, onAddMood, onNoteOpen = () => {} }) {
  useBackLayer(true, onClose);
  const boxRef = useRef(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const i = Math.max(0, scenes.findIndex((s) => s.id === startId));
    el.scrollTop = i * el.clientHeight;
  }, []);
  useEffect(() => {
    if (!scenes.length) onClose();
  }, [scenes.length]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 930, background: "#000" }}>
      <div ref={boxRef} style={{ height: "100%", overflowY: "auto", scrollSnapType: "y mandatory", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch" }}>
        {scenes.map((sc, i) => (
          <ViewerPage
            key={sc.id}
            scene={sc}
            show={showById(sc.showId)}
            index={i}
            total={scenes.length}
            onMood={(m) => onMood(sc, m)}
            onEpisodeOpen={() => onEpisodeOpen(sc)}
            onNoteOpen={() => onNoteOpen(sc)}
            onShare={() => onShare(sc)}
            onDelete={() => onDelete(sc)}
            onAddMood={onAddMood}
          />
        ))}
      </div>
      <button onClick={onClose} aria-label="Close viewer" style={{ position: "absolute", left: 10, top: "max(14px, env(safe-area-inset-top))", width: 44, height: 44, borderRadius: 2, border: "3px solid #000000", background: "#FFD400", color: "#111111", boxShadow: "3px 3px 0 #000000", fontSize: 24, fontWeight: 700, cursor: "pointer", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>←</button>
    </div>,
    document.body
  );
}

async function drawWrappedCard(st) {
  const W = 1080;
  const H = 1920;
  try {
    await Promise.all([document.fonts.load("96px Bangers"), document.fonts.load("bold 40px 'Space Mono'")]);
  } catch (e) { /* fonts unavailable */ }
  const logo = await loadBrandLogo();
  const display = "Bangers, Impact, sans-serif";
  const mono = "'Space Mono', monospace";
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = CV.yellow;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(20,20,15,0.09)";
  for (let y = 18; y < H; y += 36) for (let x = 18; x < W; x += 36) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = CV.ink;
  g.font = `bold 40px ${mono}`;
  g.fillText("MY", W / 2, 190);
  g.font = `150px ${display}`;
  g.fillText("TOONVAULT", W / 2, 330);
  g.fillText("WRAPPED", W / 2, 460);
  const rows = [["SCENES SAVED", String(st.total)], ["CLIPS · SCREENSHOTS", `${st.videos} · ${st.photos}`]];
  if (st.topShow) rows.push(["TOP SHOW", st.topShow.name]);
  if (st.topMood) rows.push(["TOP MOOD", `${st.topMood.icon} ${st.topMood.label}`]);
  if (st.busiest) rows.push(["BUSIEST DAY", st.busiest.label]);
  let y = 540;
  const rh = 210;
  rows.forEach(([k, v]) => {
    g.fillStyle = CV.ink;
    g.fillRect(104, y + 14, W - 180, rh - 30);
    g.fillStyle = CV.paper;
    g.fillRect(90, y, W - 180, rh - 30);
    g.strokeStyle = CV.ink;
    g.lineWidth = 8;
    g.strokeRect(90, y, W - 180, rh - 30);
    g.fillStyle = CV.ink;
    g.font = `bold 32px ${mono}`;
    g.fillText(k, W / 2, y + 56);
    let fs = 96;
    g.font = `${fs}px ${display}`;
    while (g.measureText(v).width > W - 260 && fs > 40) { fs -= 4; g.font = `${fs}px ${display}`; }
    g.fillText(v, W / 2, y + 146);
    y += rh;
  });
  g.textAlign = "left";
  g.font = `64px ${display}`;
  if ("letterSpacing" in g) g.letterSpacing = "4px";
  const nameW = g.measureText(APP_NAME.toUpperCase()).width;
  const ls = logo ? 100 : 0;
  const gap = logo ? 22 : 0;
  const x0 = (W - (ls + gap + nameW)) / 2;
  drawBrandLogo(g, logo, x0, 1770, ls);
  g.fillStyle = CV.ink;
  g.fillText(APP_NAME.toUpperCase(), x0 + ls + gap, 1826);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
  return c;
}

function WrappedModal({ scenes, shows, onClose }) {
  useBackLayer(true, onClose);
  const st = useMemo(() => {
    const total = scenes.length;
    const videos = scenes.filter(isVideoScene).length;
    const showCounts = {};
    const moodCounts = {};
    const dayCounts = {};
    scenes.forEach((s) => {
      if (s.showId) showCounts[s.showId] = (showCounts[s.showId] || 0) + 1;
      if (s.mood) moodCounts[s.mood] = (moodCounts[s.mood] || 0) + 1;
      const k = dayKey(s.ts);
      dayCounts[k] = dayCounts[k] || { n: 0, ts: s.ts };
      dayCounts[k].n += 1;
    });
    const best = (obj) => Object.entries(obj).sort((a, b) => (b[1].n ?? b[1]) - (a[1].n ?? a[1]))[0];
    const ts = best(showCounts);
    const tm = best(moodCounts);
    const bd = best(dayCounts);
    const topShow = ts && shows.find((s) => s.id === ts[0]) ? { name: shows.find((s) => s.id === ts[0]).name, n: ts[1] } : null;
    const mm = tm ? (() => { const sc = scenes.find((s) => s.mood === tm[0]); return sc ? moodOnScene(sc) : MOODS.find((m) => m.id === tm[0]); })() : null;
    return {
      total,
      videos,
      photos: total - videos,
      topShow,
      topMood: mm ? { ...mm, n: tm[1] } : null,
      busiest: bd ? { label: fmtDay(bd[1].ts), n: bd[1].n } : null,
      episodes: scenes.filter((s) => s.episode).length,
    };
  }, [scenes, shows]);

  const slides = useMemo(() => {
    const list = [{ bg: CV.yellow, kicker: "YOUR", big: "TOONVAULT WRAPPED", sub: st.total ? "Tap to see your year in scenes" : "Save a few scenes first" }];
    if (st.total) {
      list.push({ bg: "#00D2FF", kicker: "YOU SAVED", big: String(st.total), sub: `${st.videos} clips · ${st.photos} screenshots` });
      if (st.topShow) list.push({ bg: "#FF7EB6", kicker: "YOUR TOP SHOW", big: st.topShow.name, sub: `${st.topShow.n} scene${st.topShow.n === 1 ? "" : "s"}` });
      if (st.topMood) list.push({ bg: st.topMood.color, kicker: "YOUR TOP MOOD", big: `${st.topMood.icon}${st.topMood.label ? ` ${st.topMood.label}` : ""}`, sub: `${st.topMood.n} scene${st.topMood.n === 1 ? "" : "s"}` });
      if (st.busiest) list.push({ bg: "#2EE59D", kicker: "BUSIEST DAY", big: st.busiest.label, sub: `${st.busiest.n} scene${st.busiest.n === 1 ? "" : "s"} saved` });
      if (st.episodes) list.push({ bg: "#B86BFF", kicker: "TAGGED", big: String(st.episodes), sub: "scenes with a season & episode" });
      list.push({ bg: CV.yellow, kicker: "THAT'S A WRAP", big: "SHARE IT", sub: "", last: true });
    }
    return list;
  }, [st]);

  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const slide = slides[Math.min(i, slides.length - 1)];
  const go = (d) => setI((p) => Math.max(0, Math.min(slides.length - 1, p + d)));

  const share = async () => {
    setBusy(true);
    setMsg("");
    try {
      const c = await drawWrappedCard(st);
      const blob = await new Promise((res) => c.toBlob(res, "image/png"));
      if (!blob) throw new Error("render failed");
      const file = new File([blob], "toonvault-wrapped.png", { type: "image/png" });
      await shareFile(file, { title: "My ToonVault Wrapped", text: "My ToonVault Wrapped" });
    } catch (e) {
      setMsg("Couldn't build the share image. Try again.");
    }
    setBusy(false);
  };

  return createPortal(
    <div
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX - r.left < r.width * 0.33) go(-1); else go(1); }}
      style={{ position: "fixed", inset: 0, zIndex: 935, background: slide.bg, color: "#14140f", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "24px", boxSizing: "border-box", transition: "background 0.2s ease" }}
    >
      <div style={{ position: "absolute", left: 12, right: 12, top: "max(12px, env(safe-area-inset-top))", display: "flex", gap: 4 }}>
        {slides.map((_, k) => (
          <div key={k} style={{ flex: 1, height: 5, background: k <= i ? "#14140f" : "rgba(20,20,15,0.25)" }} />
        ))}
      </div>
      <button onClick={(e) => { e.stopPropagation(); onClose(); }} aria-label="Close" className="sv-btn" style={{ ...btn(), position: "absolute", right: 12, top: "calc(max(12px, env(safe-area-inset-top)) + 16px)", padding: "2px 12px", fontSize: 22 }}>✕</button>
      <div style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 14, letterSpacing: 4, marginBottom: 14 }}>{slide.kicker}</div>
      <div style={{ fontFamily: F.display, fontSize: slide.big.length > 14 ? 52 : 84, lineHeight: 1.02, letterSpacing: 1, maxWidth: "100%", overflowWrap: "anywhere" }}>{slide.big}</div>
      {slide.sub && <div style={{ fontFamily: F.mono, fontSize: 14, marginTop: 16, maxWidth: 320 }}>{slide.sub}</div>}
      {slide.last && (
        <div style={{ display: "flex", gap: 10, marginTop: 24 }} onClick={(e) => e.stopPropagation()}>
          <button className="sv-btn" disabled={busy} onClick={share} style={{ ...btn(C.cyan), opacity: busy ? 0.7 : 1 }}>{busy ? "PREPARING…" : "SHARE"}</button>
          <button className="sv-btn" onClick={onClose} style={btn()}>CLOSE</button>
        </div>
      )}
      {msg && <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 12 }}>{msg}</div>}
    </div>,
    document.body
  );
}

function CommentEditor({ scene, onSave, onClose }) {
  useBackLayer(true, onClose);
  const [text, setText] = useState(scene.note || "");
  const taRef = useRef(null);
  useEffect(() => {
    if (taRef.current) taRef.current.focus();
  }, []);
  const stop = (e) => e.stopPropagation();
  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 950, background: "rgba(10,10,12,0.88)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box" }}>
      <div onClick={stop} style={{ width: "min(420px, 100%)", background: "#14140f", border: "2px solid #FAF9F5", borderRadius: 16, padding: 16, color: "#FAF9F5", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontFamily: F.display, fontSize: 24, letterSpacing: 1 }}>💬 Your comment</div>
        <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.8 }}>Shows on the card when you share this scene.</div>
        <textarea
          ref={taRef}
          value={text}
          maxLength={MAX_COMMENT}
          rows={3}
          onChange={(e) => setText(e.target.value)}
          placeholder="What do you think about this scene?"
          style={{ width: "100%", boxSizing: "border-box", resize: "none", fontFamily: F.mono, fontSize: 14, color: "#FAF9F5", background: "rgba(255,255,255,0.08)", border: "2px solid rgba(255,255,255,0.4)", borderRadius: 10, padding: 10 }}
        />
        <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.7, textAlign: "right" }}>{text.length}/{MAX_COMMENT}</div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
          {scene.note && (
            <button className="sv-btn" onClick={() => onSave("")} style={btn()}>
              CLEAR
            </button>
          )}
          <button className="sv-btn" onClick={onClose} style={btn()}>
            CANCEL
          </button>
          <button className="sv-btn" onClick={() => onSave(text.trim())} style={btn(C.yellow)}>
            SAVE
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function ShareAction({ icon, label, onClick, disabled, primary }) {
  return (
    <button
      className="sv-btn"
      onClick={onClick}
      disabled={disabled}
      style={{ flex: 1, minWidth: 0, height: 58, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, border: "3px solid #000000", borderRadius: 2, background: primary ? "#FFD400" : "#FAF9F5", color: "#111111", boxShadow: "3px 3px 0 #000000", cursor: "pointer", padding: 0, opacity: disabled ? 0.55 : 1 }}
    >
      <span style={{ fontSize: 20, lineHeight: 1 }}>{icon}</span>
      <span style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 11 }}>{label}</span>
    </button>
  );
}

function ShareLabel({ children }) {
  return (
    <div style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 10, letterSpacing: 1, color: "#111111", background: "#FFD400", display: "inline-block", padding: "1px 7px", marginBottom: 6 }}>{children}</div>
  );
}

const FRAME_SHORT = { scene: "Scene", comic: "Comic", film: "Film", polaroid: "Polaroid", minimal: "Minimal", tv: "Retro TV", vhs: "VHS", glass: "Glass" };

function ShareModal({ scene, show, onClose, onMood = () => {}, onAddMood = () => {}, onNote = () => {} }) {
  const isVideo = scene.mediaType === "video" || scene.kind === "video";
  const mood = moodOnScene(scene) || null;
  const title = show ? show.name : "ToonVault";
  const episodeTag = (scene.episode || "").trim();
  const [theme, setTheme] = useState("scene");
  const [draft, setDraft] = useState(scene.note || "");
  const [captionMode, setCaptionMode] = useState("text"); // text | emoji
  const [moodPick, setMoodPick] = useState(false);
  const [crop, setCrop] = useState("auto"); // off | auto | z1 | z2
  const draftRef = useRef(scene.note || "");
  const savedRef = useRef(scene.note || "");
  const noteTimer = useRef(null);
  const onNoteRef = useRef(onNote);
  onNoteRef.current = onNote;
  const info = { title, comment: draft, emojiOnly: captionMode === "emoji", mood, isVideo, duration: scene.duration, episode: episodeTag, episodeTag, theme, crop };
  const cardScene = { ...scene, episode: episodeTag, episodeTag };
  const [preview, setPreview] = useState(null);
  const [clipReady, setClipReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [renderPct, setRenderPct] = useState(null); // null = not rendering
  const [renderInfo, setRenderInfo] = useState(null); // { t, total } seconds
  const [framed, setFramed] = useState(null); // { url, file } once the story video is ready
  const [clipMode, setClipMode] = useState("full"); // full | ig15 | ig15_part2
  const [realDur, setRealDur] = useState(0); // the clip's true length, measured here (the saved one can be missing)
  const [trim, setTrim] = useState(null); // { start, end } in seconds of the clip file; null = whole clip
  const [peek, setPeek] = useState(null); // { at, label }: frame shown above the trim bar while a handle moves

  useEffect(() => {
    store.get("sv:theme2").then((v) => {
      if (v && SHARE_THEMES.some((t) => t.id === v)) setTheme(v);
    });
  }, []);
  const pickTheme = (id) => {
    setTheme(id);
    setFramed(null);
    store.set("sv:theme2", id);
  };
  useEffect(() => {
    store.get("sv:len").then((v) => {
      if (v === "full" || v === "ig15" || v === "ig15_part2") setClipMode(v);
    });
  }, []);
  const pickLen = (id) => {
    setClipMode(id);
    store.set("sv:len", id);
  };
  useEffect(() => {
    store.get("sv:crop").then((v) => {
      if (v === "off" || v === "auto" || v === "z1" || v === "z2") setCrop(v);
    });
  }, []);
  const pickCrop = (id) => {
    setCrop(id);
    setFramed(null);
    store.set("sv:crop", id);
  };

  const flushNote = () => {
    if (noteTimer.current) {
      clearTimeout(noteTimer.current);
      noteTimer.current = null;
    }
    if (draftRef.current !== savedRef.current) {
      savedRef.current = draftRef.current;
      onNoteRef.current(draftRef.current);
    }
  };
  const changeNote = (v) => {
    const t = v.slice(0, MAX_COMMENT);
    draftRef.current = t;
    setDraft(t);
    setFramed(null);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(flushNote, 600);
  };
  const splitGraphemes = (s) => {
    try {
      if (typeof Intl !== "undefined" && Intl.Segmenter) {
        return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment);
      }
    } catch (e) { /* fall through */ }
    return Array.from(s);
  };
  const setEmojiCaption = (v) => changeNote(splitGraphemes(String(v || "").trim()).slice(0, 3).join(""));
  const addEmoji = (e) => {
    const parts = splitGraphemes(String(draftRef.current || "").trim());
    if (parts.length >= 3) return;
    changeNote([...parts, e].join(""));
  };

  const abortRef = useRef(null);
  const framedUrlRef = useRef(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      flushNote();
      if (abortRef.current) abortRef.current.abort();
      if (framedUrlRef.current) URL.revokeObjectURL(framedUrlRef.current);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const c = await drawStoryCard(cardScene, info, 0.4);
        if (alive) setPreview(c.toDataURL("image/jpeg", 0.85));
      } catch (e) {
        if (alive) setMsg("Couldn't build the preview, but you can still try sharing.");
      }
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [scene.id, scene.mood, scene.episode, title, theme, draft, crop, captionMode]);

  useEffect(() => {
    if (!isVideo) return undefined;
    let alive = true;
    setTrim(null);
    setPeek(null);
    getClipBlob(scene.id).then((b) => {
      if (!alive) return;
      setClipReady(!!b);
      if (b) measureBlobDuration(b).then((d) => { if (alive && d) setRealDur(d); });
    });
    return () => {
      alive = false;
    };
  }, [scene.id, isVideo]);

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "scene";
  const shareText = captionMode === "emoji" && draft.trim() ? `${title} ${draft.trim()} • ToonVault` : `${title} • ToonVault`;
  const outcome = (r, what) =>
    r === "downloaded" ? `Saved the ${what} to your downloads: this phone couldn't open the share sheet from the app.` : "";

  const shareStory = async () => {
    flushNote();
    setBusy("story");
    setMsg("");
    try {
      const c = await drawStoryCard(cardScene, info, 1);
      const blob = await new Promise((res) => c.toBlob(res, "image/png"));
      if (!blob) throw new Error("render failed");
      const file = new File([blob], `toonvault-${slug}.png`, { type: "image/png" });
      const r = await shareFile(file, { title, text: shareText });
      setMsg(outcome(r, "story image"));
    } catch (e) {
      setMsg("Couldn't share the story image. Try again.");
    }
    setBusy("");
  };

  // The clip, playing inside the 9:16 card, recorded as a real video
  const makeFramedVideo = async () => {
    flushNote();
    setBusy("render");
    setMsg("");
    setRenderPct(0);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const blob = await getClipBlob(scene.id);
      if (!blob) {
        setClipReady(false);
        setMsg("The clip file isn't stored on this phone any more.");
      } else {
        // The trim handles pick the window inside the clip; LENGTH then picks which part of that window goes in.
        const startOffset = tStart + (mode === "ig15_part2" ? 15 : 0);
        const maxSeconds = mode === "full" ? Math.min(Math.max(inner, MIN_CLIP_SECONDS), 600) : mode === "ig15" ? Math.min(15, Math.max(inner, MIN_CLIP_SECONDS)) : Math.min(15, Math.max(inner - 15, MIN_CLIP_SECONDS));
        const capHit = mode === "full" && inner > 600.25;
        const res = await renderFramedStoryVideo(cardScene, blob, { title, comment: draftRef.current, emojiOnly: captionMode === "emoji", mood, episodeTag, theme, crop, startOffset, maxSeconds, onProgress: (p, t, total) => { if (!aliveRef.current) return; setRenderPct(p); if (total) setRenderInfo({ t, total }); }, signal: ac.signal });

        if (!aliveRef.current || ac.signal.aborted) return;
        const file = new File([res.blob], `toonvault-${slug}-story${res.ext}`, { type: res.mimeType });
        const url = URL.createObjectURL(res.blob);
        if (framedUrlRef.current) URL.revokeObjectURL(framedUrlRef.current);
        framedUrlRef.current = url;
        setFramed({ url, file });
        const notes = [];
        if (capHit) notes.push("Clips longer than 10 minutes are trimmed to the first 10 minutes.");
        if (res.ext === ".webm") notes.push("This phone recorded a WebM file. Instagram may not accept WebM; if it fails, share the story image instead.");
        setMsg([`Ready: a ${fmtDuration(res.seconds) || res.seconds + "s"} video.`, ...notes].join(" "));
      }
    } catch (e) {
      if (!aliveRef.current || (e && e.name === "AbortError")) return;
      setMsg(e && e.message ? e.message : "Couldn't render the story video.");
    }
    if (aliveRef.current) {
      setBusy("");
      setRenderPct(null);
      setRenderInfo(null);
    }
  };

  const shareFramed = async () => {
    if (!framed) return;
    setBusy("share");
    setMsg("");
    const r = await shareFile(framed.file, { title, text: shareText });
    if (aliveRef.current) {
      setMsg(outcome(r, "story video"));
      setBusy("");
    }
  };

  const shareOriginalClip = async () => {
    setBusy("original");
    setMsg("");
    try {
      const blob = await getClipBlob(scene.id);
      if (!blob) {
        setClipReady(false);
        setMsg("The clip file isn't stored on this phone any more.");
      } else {
        const ext = ((scene.name || "").match(/\.(mp4|mov|mkv|webm|avi|3gp|m4v)$/i) || [".mp4"])[0].toLowerCase();
        const file = new File([blob], `toonvault-${slug}${ext}`, { type: blob.type || "video/mp4" });
        const r = await shareFile(file, { title, text: shareText });
        setMsg(outcome(r, "clip"));
      }
    } catch (e) {
      setMsg("Couldn't share the clip. Try again.");
    }
    setBusy("");
  };

  const rendering = renderPct !== null;
  const close = () => {
    flushNote();
    onClose();
  };
  useBackLayer(true, close);

  const dur = realDur || scene.duration || 0;
  const full = dur > 0 ? Math.round(dur * 10) / 10 : 0;
  const trimmedOn = !!(trim && full > 0 && (trim.start > 0.001 || trim.end < full - 0.001));
  const tStart = Math.min(Math.max(0, trim && typeof trim.start === "number" ? trim.start : 0), Math.max(0, full - MIN_CLIP_SECONDS));
  const tEnd = full > 0 ? Math.min(full, Math.max(trim && typeof trim.end === "number" ? trim.end : full, tStart + MIN_CLIP_SECONDS)) : 0;
  const trimWin = Math.max(0, tEnd - tStart);
  const inner = full > 0 ? trimWin : dur; // length the LENGTH tabs work on
  const showTrim = isVideo && clipReady && !framed && full > MIN_CLIP_SECONDS + 0.05;
  const lengthOpts = [
    { id: "ig15", label: "15s · Pt 1" },
    ...(inner > 15.5 ? [{ id: "ig15_part2", label: "15s · Pt 2" }] : []),
    { id: "full", label: "Full clip" },
  ];
  const mode = lengthOpts.some((o) => o.id === clipMode) ? clipMode : "full";
  const outSeconds = !inner ? 0 : mode === "full" ? Math.min(inner, 600) : mode === "ig15" ? Math.min(15, inner) : Math.min(15, Math.max(0, inner - 15));

  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 940, background: "#0d0d10", color: "#FAF9F5", display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top, 0px)", boxSizing: "border-box" }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "12px 14px 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
        <div style={{ width: "min(420px, 100%)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontFamily: F.display, fontSize: 22, letterSpacing: 0.5 }}>SHARE</div>
          <button className="sv-btn" onClick={close} aria-label="Close" style={{ ...btn(C.yellow), width: 40, height: 40, padding: 0, fontSize: 18, lineHeight: 1 }}>✕</button>
        </div>

        <div style={{ height: "min(36vh, 340px)", flex: "0 0 auto", aspectRatio: "9 / 16", maxWidth: "100%", border: "3px solid #FFD400", boxShadow: "4px 4px 0 #000000", background: "#0a0a0c", overflow: "hidden" }}>
          {framed ? (
            <video src={framed.url} autoPlay muted loop playsInline controls style={{ width: "100%", height: "100%", display: "block", objectFit: "contain", background: "#000" }} />
          ) : preview ? (
            <img src={preview} alt="Story card preview" style={{ width: "100%", height: "100%", display: "block", objectFit: "cover" }} />
          ) : (
            <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F.mono, fontSize: 12 }}>Building card…</div>
          )}
        </div>

        {!rendering && (
          <div style={{ width: "min(420px, 100%)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <ShareLabel>CAPTION</ShareLabel>
              <div role="tablist" aria-label="Caption type" style={{ display: "flex", border: "3px solid #000000", background: "#1d1d22", marginBottom: 8 }}>
                {[["text", "TEXT"], ["emoji", "EMOJI ONLY"]].map(([id, lab], i) => {
                  const on = captionMode === id;
                  return (
                    <button key={id} role="tab" aria-selected={on} onClick={() => setCaptionMode(id)} style={{ flex: 1, height: 36, border: "none", borderLeft: i ? "3px solid #000000" : "none", borderRadius: 0, background: on ? "#FFD400" : "transparent", color: on ? "#111111" : "#FAF9F5", fontFamily: F.mono, fontWeight: 700, fontSize: 12, cursor: "pointer", padding: 0 }}>
                      {lab}
                    </button>
                  );
                })}
              </div>
              {captionMode === "text" ? (
                <>
                  <textarea
                    value={draft}
                    maxLength={MAX_COMMENT}
                    rows={2}
                    onChange={(e) => changeNote(e.target.value)}
                    placeholder="Write your thoughts on this scene…"
                    aria-label="Your comment on this scene"
                    style={{ width: "100%", boxSizing: "border-box", resize: "none", fontFamily: F.mono, fontSize: 14, color: "#FAF9F5", background: "#1d1d22", border: "3px solid #000000", borderRadius: 0, padding: "8px 10px" }}
                  />
                  <div style={{ fontFamily: F.mono, fontSize: 10, opacity: 0.65, textAlign: "right", marginTop: 2 }}>{draft.length}/{MAX_COMMENT}</div>
                </>
              ) : (
                <>
                  <input
                    value={draft}
                    onChange={(e) => setEmojiCaption(e.target.value)}
                    placeholder="🔥😭💀"
                    aria-label="Emoji caption (up to 3 emojis)"
                    style={{ width: "100%", boxSizing: "border-box", fontFamily: F.mono, fontSize: 26, color: "#FAF9F5", background: "#1d1d22", border: "3px solid #000000", borderRadius: 0, padding: "8px 10px" }}
                  />
                  <div style={{ fontFamily: F.mono, fontSize: 10, opacity: 0.65, marginTop: 2 }}>Up to 3 emojis. No words needed.</div>
                  <div className="sv-shelf" style={{ display: "flex", gap: 6, overflowX: "auto", padding: "8px 2px 4px", scrollbarWidth: "none" }}>
                    {MOOD_EMOJI_CHOICES.map((e) => (
                      <button key={e} type="button" onClick={() => addEmoji(e)} aria-label={`Add ${e}`} style={{ flex: "0 0 auto", width: 38, height: 38, borderRadius: 2, border: "3px solid #000000", background: "#1d1d22", fontSize: 20, lineHeight: 1, cursor: "pointer", padding: 0 }}>{e}</button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div>
              <ShareLabel>MOOD</ShareLabel>
              <div style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, border: "3px solid #000000", background: "#1d1d22", padding: "6px 8px" }}>
                  {mood ? (
                    <>
                      <span style={{ width: 30, height: 30, flex: "0 0 auto", display: "flex", alignItems: "center", justifyContent: "center", background: mood.color || "#FFD400", border: "2px solid #000000", fontSize: 17 }}>{mood.icon}</span>
                      {mood.label ? <span style={{ fontFamily: F.mono, fontSize: 13, lineHeight: 1.25, overflowWrap: "anywhere" }}>{mood.label}</span> : <span style={{ fontFamily: F.mono, fontSize: 13, opacity: 0.7 }}>Emoji only</span>}
                    </>
                  ) : (
                    <span style={{ fontFamily: F.mono, fontSize: 13, opacity: 0.6 }}>No mood picked</span>
                  )}
                </div>
                <button className="sv-btn" onClick={() => setMoodPick(true)} style={{ ...btn(), fontSize: 14, padding: "0 12px", flex: "0 0 auto" }}>{mood ? "CHANGE" : "PICK"}</button>
              </div>
            </div>

            <div>
              <ShareLabel>FRAME</ShareLabel>
              <div className="sv-shelf" style={{ display: "flex", gap: 10, overflowX: "auto", padding: "2px 8px 8px 2px", scrollbarWidth: "none" }}>
                {SHARE_THEMES.map((t) => {
                  const on = theme === t.id;
                  return (
                    <button key={t.id} className="sv-btn" onClick={() => pickTheme(t.id)} aria-pressed={on} aria-label={`${t.label} frame`} style={{ flex: "0 0 auto", width: 62, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "7px 2px 5px", border: "3px solid #000000", borderRadius: 2, background: on ? "#FFD400" : "#1d1d22", color: on ? "#111111" : "#FAF9F5", boxShadow: "2px 2px 0 #000000", cursor: "pointer" }}>
                      <span style={{ fontSize: 20, lineHeight: 1 }}>{THEME_ICONS[t.id] || "🖼️"}</span>
                      <span style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 9 }}>{FRAME_SHORT[t.id] || t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <ShareLabel>CROP</ShareLabel>
              <div role="tablist" style={{ display: "flex", border: "3px solid #000000", background: "#1d1d22" }}>
                {[["off", "Off"], ["auto", "Auto"], ["z1", "Zoom"], ["z2", "Zoom +"]].map(([id, label], i) => {
                  const on = crop === id;
                  return (
                    <button key={id} role="tab" aria-selected={on} onClick={() => pickCrop(id)} style={{ flex: 1, height: 36, border: "none", borderLeft: i ? "3px solid #000000" : "none", borderRadius: 0, background: on ? "#FFD400" : "transparent", color: on ? "#111111" : "#FAF9F5", fontFamily: F.mono, fontWeight: 700, fontSize: 12, cursor: "pointer", padding: 0 }}>
                      {label}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.7, marginTop: 6, lineHeight: 1.4 }}>Auto cuts off black bars. Zoom also trims the edges, handy for a stray timestamp or avatar.</div>
            </div>

            {showTrim && (
              <div>
                <ShareLabel>TRIM</ShareLabel>
                <ClipFramePreview scene={scene} at={peek ? peek.at : tStart} caption={`Clip · ${peek && peek.label ? peek.label + " " : ""}${fmtTrimSec(peek ? peek.at : tStart)}`} />
                <div style={{ fontFamily: F.mono, fontSize: 10, fontWeight: 700, marginTop: 8 }}>
                  {trimmedOn ? `✂ ${fmtTrimSec(tStart)} to ${fmtTrimSec(tEnd)} (${fmtTrimSec(trimWin)})` : "✂ Full clip · drag the yellow handles"}
                </div>
                <ClipTrimBar
                  sceneId={scene.id}
                  full={full}
                  start={tStart}
                  end={tEnd}
                  index={0}
                  onTrim={(tr_) => { setTrim({ start: tr_.start, end: tr_.end }); setFramed(null); }}
                  onPeek={(at, label) => setPeek({ at, label })}
                />
                <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.7, marginTop: 6, lineHeight: 1.4 }}>
                  Drag a yellow handle to cut the start or end. "Share clip" uses this trim. "Send the original clip" still sends the whole file.
                </div>
              </div>
            )}

            {isVideo && clipReady && !framed && (
              <div>
                <ShareLabel>LENGTH</ShareLabel>
                <div role="tablist" style={{ display: "flex", border: "3px solid #000000", background: "#1d1d22" }}>
                  {lengthOpts.map((opt, i) => {
                    const on = mode === opt.id;
                    return (
                      <button key={opt.id} role="tab" aria-selected={on} onClick={() => pickLen(opt.id)} style={{ flex: 1, height: 36, border: "none", borderLeft: i ? "3px solid #000000" : "none", borderRadius: 0, background: on ? "#FFD400" : "transparent", color: on ? "#111111" : "#FAF9F5", fontFamily: F.mono, fontWeight: 700, fontSize: 12, cursor: "pointer", padding: 0 }}>
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.8, marginTop: 6, lineHeight: 1.4 }}>
                  {inner ? `${trimmedOn ? `Trimmed clip is ${fmtTrimSec(inner)} of ${fmtTrimSec(full)}.` : `Clip is ${fmtDuration(dur)}.`} This makes a ${fmtDuration(outSeconds) || Math.round(outSeconds) + "s"} video.` : "Checking the clip's length…"}
                  {mode === "full" && outSeconds > 45 ? " Rendering takes about as long as the clip." : ""}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ flex: "0 0 auto", borderTop: "4px solid #000000", background: "#141418", padding: "10px 14px calc(12px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        {msg && <div style={{ fontFamily: F.mono, fontSize: 12, textAlign: "center", maxWidth: 420 }}>{msg}</div>}
        {rendering ? (
          <div style={{ width: "min(420px, 100%)", textAlign: "center" }}>
            <div style={{ fontFamily: F.display, fontSize: 18, letterSpacing: 0.5, marginBottom: 8 }}>Rendering story video… {renderPct}%</div>
            <div style={{ height: 16, border: "3px solid #000000", background: "#0a0a0c" }}>
              <div style={{ width: `${Math.max(renderPct, 2)}%`, height: "100%", background: "#FFD400", transition: "width 0.2s linear" }} />
            </div>
            <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.8, marginTop: 8 }}>
              {renderInfo ? `${fmtDuration(renderInfo.t) || "0:00"} / ${fmtDuration(renderInfo.total)} · ` : ""}Keep this screen open until it finishes.
            </div>
            <button className="sv-btn" onClick={close} style={{ ...btn(), marginTop: 10 }}>CANCEL</button>
          </div>
        ) : (
          <>
            <div style={{ width: "min(420px, 100%)", display: "flex", gap: 10 }}>
              {framed ? (
                <ShareAction icon="🚀" label={busy === "share" ? "Sharing…" : "Send video"} primary disabled={!!busy} onClick={shareFramed} />
              ) : (
                isVideo && clipReady && <ShareAction icon="🎬" label="Share clip" primary disabled={!!busy} onClick={makeFramedVideo} />
              )}
              <ShareAction icon="🖼️" label={busy === "story" ? "Preparing…" : "Share image"} primary={!(isVideo && clipReady) && !framed} disabled={!!busy} onClick={shareStory} />
              <ShareAction icon="✕" label="Close" onClick={close} />
            </div>
            {isVideo && clipReady && !framed && (
              <button onClick={shareOriginalClip} disabled={!!busy} style={{ background: "none", border: "none", fontFamily: F.mono, fontSize: 11, textDecoration: "underline", color: "#FAF9F5", opacity: 0.8, cursor: "pointer", padding: "4px 0" }}>
                send the original clip instead
              </button>
            )}
          </>
        )}
      </div>

      {moodPick && (
        <MoodPicker
          scenes={[scene]}
          hideCounts
          clearText="NO MOOD"
          active={scene.mood}
          onPick={(id) => { onMood(id); setMoodPick(false); }}
          onClear={() => { if (scene.mood) onMood(scene.mood); setMoodPick(false); }}
          onNew={() => { setMoodPick(false); onAddMood(); }}
          onClose={() => setMoodPick(false)}
        />
      )}
    </div>,
    document.body
  );
}

/* ============================ Neo-brutalist Scenes screen ============================ */

const NB = { ink: "#000000", dark: "#141418", yellow: "#FFD400", onYellow: "#111111", paper: "#FAF9F5" };
const nbBorder = `3px solid ${NB.ink}`;
const nbShadow = (n = 3) => `${n}px ${n}px 0 ${NB.ink}`;

// Short names so a show pill never has to cut its title off.
const SHORT_TITLES = {
  "batman: the animated series": "Batman TAS",
  "batman: the caped crusader": "Caped Crusader",
  "the batman": "The Batman",
  "teen titans go!": "Teen Titans Go",
  "star wars: the clone wars": "Clone Wars",
  "avatar: the last airbender": "Avatar TLA",
  "the legend of korra": "Korra",
  "adventure time": "Adventure Time",
  "regular show": "Regular Show",
};
function shortTitle(show) {
  if (!show) return "";
  if (show.shortTitle) return show.shortTitle;
  const full = String(show.name || "").trim();
  const known = SHORT_TITLES[full.toLowerCase()];
  if (known) return known;
  let t = full.replace(/\s*\(\d{4}\)\s*$/, "");
  if (t.length > 16 && t.includes(":")) {
    const [a, b] = t.split(/:\s*/, 2);
    t = a.length >= 6 ? a : b || a;
  }
  if (t.length > 20) {
    const words = t.split(/\s+/);
    let out = "";
    for (const w of words) {
      if ((out + " " + w).trim().length > 20) break;
      out = (out + " " + w).trim();
    }
    t = out || t.slice(0, 20);
  }
  return t;
}

function SceneHeader({ nothingYet, total, onlyNew, lastImport, onToggleNew, onWrapped, missing, restoring, onRestore, busy, onImport }) {
  const sq = { width: 36, height: 36, border: nbBorder, borderRadius: 2, background: NB.paper, boxShadow: nbShadow(2), padding: 0, fontSize: 17, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: NB.ink, position: "relative", flex: "0 0 auto" };
  return (
    <div className="halftone" style={{ margin: "-14px -14px 12px", padding: "12px 14px 10px", borderBottom: `4px solid ${NB.ink}` }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h1 className="misreg" style={{ fontFamily: F.display, fontSize: "clamp(20px, 6vw, 26px)", letterSpacing: 0, margin: 0, lineHeight: 1, whiteSpace: "nowrap", flex: "0 1 auto", minWidth: 0 }}>TOONVAULT</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "0 0 auto" }}>
          <button className="sv-btn" aria-label={`Only files newer than my last import${lastImport ? ` (${fmtDate(lastImport)})` : ""}`} aria-pressed={onlyNew} onClick={onToggleNew} style={{ ...sq, background: onlyNew ? NB.yellow : NB.paper }}>🕒</button>
          {!nothingYet && (
            <button className="sv-btn" aria-label="Wrapped" onClick={onWrapped} style={{ ...sq, width: "auto", padding: "0 8px", gap: 4, fontFamily: F.mono, fontWeight: 700, fontSize: 13 }}>
              <span style={{ fontSize: 15 }}>🎁</span>
              {total}
            </button>
          )}
          {missing > 0 && (
            <button className="sv-btn" aria-label={`Restore ${missing} clip${missing === 1 ? "" : "s"} with no video file: select your original recordings`} disabled={restoring} onClick={onRestore} style={{ ...sq, background: NB.yellow }}>
              {restoring ? "⏳" : "🩹"}
            </button>
          )}
          <button className="sv-btn" aria-label="Import captures" disabled={!!busy} onClick={onImport} style={{ ...sq, background: NB.yellow, opacity: busy ? 0.7 : 1 }}>
            {busy ? "⏳" : "📥"}
            {busy && <span style={{ position: "absolute", right: -6, top: -8, background: NB.ink, color: "#fff", fontFamily: F.mono, fontSize: 9, fontWeight: 700, padding: "1px 4px" }}>{busy.done + 1}/{busy.total}</span>}
          </button>
        </div>
      </div>
      <div style={{ fontFamily: F.mono, fontSize: 11, marginTop: 6, opacity: 0.75 }}>your moods · a little playground</div>
    </div>
  );
}

function ShowPill({ selected, onClick, name, count, children }) {
  return (
    <button
      className="sv-btn"
      onClick={onClick}
      aria-pressed={selected}
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        gap: 7,
        height: 38,
        padding: "0 6px 0 4px",
        border: nbBorder,
        borderRadius: 2,
        background: selected ? NB.yellow : NB.dark,
        color: selected ? NB.onYellow : "#ffffff",
        boxShadow: nbShadow(2),
        cursor: "pointer",
        whiteSpace: "nowrap",
        fontFamily: F.display,
        fontSize: 13,
        letterSpacing: 0,
      }}
    >
      <span style={{ width: 26, height: 26, border: `2px solid ${NB.ink}`, overflow: "hidden", flex: "0 0 auto", display: "flex", alignItems: "center", justifyContent: "center", background: NB.yellow, lineHeight: 0 }}>{children}</span>
      <span>{name}</span>
      <span style={{ border: `2px solid ${selected ? NB.ink : "#ffffff"}`, padding: "0 5px", minWidth: 12, textAlign: "center", fontFamily: F.mono, fontWeight: 700, fontSize: 11, lineHeight: "15px", color: selected ? NB.onYellow : "#ffffff" }}>{count}</span>
    </button>
  );
}

function SeasonPills({ groups, active, onPick }) {
  const total = groups.reduce((n, g) => n + g.scenes.length, 0);
  const items = [["all", "ALL", total], ...groups.map((g) => [g.s === null ? "none" : g.s, g.s === null ? "NO SEASON" : `S${g.s}`, g.scenes.length])];
  return (
    <div className="sv-shelf" role="tablist" aria-label="Filter by season" style={{ display: "flex", gap: 10, overflowX: "auto", padding: "2px 8px 6px 2px", marginBottom: 2, scrollbarWidth: "none", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}>
      {items.map(([id, label, n]) => {
        const on = active === id;
        return (
          <button
            key={id}
            role="tab"
            aria-selected={on}
            className="sv-btn"
            onClick={() => onPick(id)}
            style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 10px", border: nbBorder, borderRadius: 2, background: on ? NB.yellow : NB.dark, color: on ? NB.onYellow : "#ffffff", boxShadow: nbShadow(3), fontFamily: F.display, fontSize: 14, letterSpacing: 0.3, cursor: "pointer", whiteSpace: "nowrap" }}
          >
            {label}
            <span style={{ border: `2px solid ${on ? NB.ink : "#ffffff"}`, padding: "0 5px", fontFamily: F.mono, fontWeight: 700, fontSize: 11, lineHeight: "15px" }}>{n}</span>
          </button>
        );
      })}
    </div>
  );
}

function SeasonHeader({ label, count }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "5px 10px", margin: "4px 0 10px", background: NB.dark, color: "#ffffff", border: nbBorder, boxShadow: nbShadow(2), fontFamily: F.display, fontSize: 15, letterSpacing: 0.5 }}>
      <span>{label}</span>
      <span style={{ background: NB.yellow, color: NB.onYellow, border: nbBorder, padding: "0 6px", fontFamily: F.mono, fontWeight: 700, fontSize: 11, lineHeight: "18px" }}>{count}</span>
    </div>
  );
}

function MoodSquare({ mood, count, on, onClick }) {
  return (
    <button
      className="sv-btn"
      onClick={onClick}
      aria-label={`${mood.label || mood.icon} (${count})`}
      aria-pressed={on}
      title={mood.label || mood.icon}
      style={{ position: "relative", flex: "0 0 auto", width: 40, height: 40, border: nbBorder, borderRadius: 2, background: on ? NB.yellow : NB.dark, boxShadow: nbShadow(2), fontSize: 20, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}
    >
      {mood.icon}
      <span style={{ position: "absolute", right: -6, top: -7, minWidth: 16, height: 16, padding: "0 3px", boxSizing: "border-box", background: NB.ink, color: "#ffffff", border: "2px solid #ffffff", fontFamily: F.mono, fontWeight: 700, fontSize: 9, lineHeight: "12px", textAlign: "center" }}>{count}</span>
    </button>
  );
}

function MoodStrip({ scenes, active, onPick, onOpenPicker }) {
  const counts = {};
  scenes.forEach((s) => { if (s.mood) counts[s.mood] = (counts[s.mood] || 0) + 1; });
  const list = MOODS.filter((m) => counts[m.id] || active === m.id);
  const seen = new Set(list.map((m) => m.id));
  scenes.forEach((s) => {
    if (s.mood && !seen.has(s.mood)) {
      const m = moodOnScene(s);
      if (m) { list.push(m); seen.add(m.id); }
    }
  });
  return (
    <div className="sv-shelf" style={{ display: "flex", gap: 12, overflowX: "auto", padding: "8px 10px 10px 3px", margin: "0 0 4px", scrollbarWidth: "none", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}>
      {list.map((m) => (
        <MoodSquare key={m.id} mood={m} count={counts[m.id] || 0} on={active === m.id} onClick={() => onPick(m.id)} />
      ))}
      <button
        className="sv-btn"
        onClick={onOpenPicker}
        aria-label="All moods: pick or add a mood"
        style={{ flex: "0 0 auto", width: 40, height: 40, border: nbBorder, borderRadius: 2, background: NB.paper, color: NB.ink, boxShadow: nbShadow(2), fontFamily: F.display, fontSize: 24, lineHeight: 1, cursor: "pointer", padding: 0 }}
      >
        +
      </button>
    </div>
  );
}

function MoodPicker({ scenes, active, onPick, onClear, onNew, onClose, hideCounts = false, clearText = "CLEAR FILTER" }) {
  useBackLayer(true, onClose);
  const counts = {};
  scenes.forEach((s) => { if (s.mood) counts[s.mood] = (counts[s.mood] || 0) + 1; });
  const extra = [];
  const seenIds = new Set(MOODS.map((m) => m.id));
  scenes.forEach((s) => {
    if (s.mood && !seenIds.has(s.mood)) {
      const m = moodOnScene(s);
      if (m) { extra.push(m); seenIds.add(m.id); }
    }
  });
  const allMoods = [...MOODS, ...extra];
  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 945, background: "rgba(10,10,12,0.85)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(480px, 100%)", maxHeight: "78vh", overflowY: "auto", boxSizing: "border-box", background: NB.dark, borderTop: `4px solid ${NB.ink}`, borderLeft: nbBorder, borderRight: nbBorder, padding: "14px 14px calc(16px + env(safe-area-inset-bottom, 0px))", color: "#ffffff" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontFamily: F.display, fontSize: 24, letterSpacing: 1 }}>ALL MOODS</div>
          <button className="sv-btn" onClick={onClose} aria-label="Close" style={{ width: 36, height: 36, border: nbBorder, borderRadius: 2, background: NB.paper, color: NB.ink, fontFamily: F.display, fontSize: 20, cursor: "pointer", padding: 0, boxShadow: nbShadow(2) }}>✕</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          {allMoods.map((m) => {
            const n = counts[m.id] || 0;
            const on = active === m.id;
            return (
              <button key={m.id} className="sv-btn" onClick={() => onPick(m.id)} aria-pressed={on} aria-label={`${m.label || m.icon} (${n})`} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "8px 2px 6px", border: nbBorder, borderRadius: 2, background: on ? NB.yellow : "#1d1d22", color: on ? NB.onYellow : "#ffffff", boxShadow: nbShadow(3), cursor: "pointer", opacity: !hideCounts && n === 0 && !on ? 0.6 : 1 }}>
                <span style={{ fontSize: 26, lineHeight: 1 }}>{m.icon}</span>
                <span style={{ fontFamily: F.mono, fontSize: 9, lineHeight: 1.15, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label}</span>
                {!hideCounts && <span style={{ position: "absolute", right: -6, top: -8, minWidth: 18, height: 18, padding: "0 4px", boxSizing: "border-box", background: NB.ink, color: "#ffffff", border: "2px solid #ffffff", fontFamily: F.mono, fontWeight: 700, fontSize: 10, lineHeight: "14px", textAlign: "center" }}>{n}</span>}
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          <button className="sv-btn" onClick={onNew} style={{ flex: 1, height: 44, border: nbBorder, borderRadius: 2, background: NB.yellow, color: NB.onYellow, fontFamily: F.display, fontSize: 18, letterSpacing: 1, cursor: "pointer", boxShadow: nbShadow(3) }}>＋ NEW MOOD</button>
          {active && (
            <button className="sv-btn" onClick={onClear} style={{ flex: 1, height: 44, border: nbBorder, borderRadius: 2, background: NB.paper, color: NB.ink, fontFamily: F.display, fontSize: 18, letterSpacing: 1, cursor: "pointer", boxShadow: nbShadow(3) }}>{clearText}</button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

function SceneCard({ scene, show, label, onOpen, selecting = false, selected = false, onToggle }) {
  const mood = moodOnScene(scene);
  const vid = isVideoScene(scene);
  const chip = { position: "absolute", fontFamily: F.mono, fontWeight: 700, lineHeight: 1.2, background: "#111111", color: "#ffffff", border: "2px solid #000000", borderRadius: 2 };
  const dimmed = selecting && scene.combined;
  return (
    <button
      className="sv-btn"
      onClick={selecting ? onToggle : onOpen}
      aria-label={selecting ? `${selected ? "Unselect" : "Select"} ${scene.name || "clip"}${scene.combined ? " (already combined)" : ""}` : `Open scene${show ? ` from ${show.name}` : ""}`}
      aria-pressed={selecting ? selected : undefined}
      style={{ display: "flex", flexDirection: "column", padding: 0, border: nbBorder, borderRadius: 0, background: NB.ink, boxShadow: selected ? `0 0 0 4px #FFD400, ${nbShadow(3)}` : nbShadow(3), cursor: "pointer", textAlign: "left", color: NB.onYellow, minWidth: 0, opacity: dimmed ? 0.55 : 1 }}
    >
      <div style={{ position: "relative", aspectRatio: "4 / 3", background: NB.dark, overflow: "hidden" }}>
        {scene.thumb ? (
          <img src={scene.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F.display, fontSize: 22, color: "#ffffff" }}>{vid ? "CLIP" : "SHOT"}</div>
        )}
        {scene.episode && <span style={{ ...chip, left: 6, top: 6, fontSize: 10, padding: "1px 6px", maxWidth: selecting ? "55%" : "75%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scene.episode}</span>}
        {vid && <span style={{ ...chip, left: 6, bottom: 6, fontSize: 10, padding: "2px 6px", whiteSpace: "nowrap" }}>▶ CLIP{scene.duration ? ` ${fmtDuration(scene.duration)}` : ""}</span>}
        {scene.combined && !selecting && <span style={{ ...chip, right: 6, top: 6, fontSize: 9, padding: "1px 5px", whiteSpace: "nowrap" }}>COMBINED</span>}
        {selecting && (
          <span style={{ position: "absolute", right: 6, top: 6, width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", background: selected ? NB.yellow : scene.combined ? "rgba(0,0,0,0.35)" : "rgba(0,0,0,0.6)", color: selected ? NB.onYellow : "#ffffff", border: "2px solid #000000", boxShadow: "2px 2px 0 #000000", fontFamily: F.mono, fontWeight: 700, fontSize: 15, lineHeight: 1 }}>{selected ? "✓" : scene.combined ? "–" : ""}</span>
        )}
        {(mood || scene.note) && (
          <span style={{ position: "absolute", right: 6, bottom: 6, display: "flex", gap: 4 }}>
            {scene.note && <span style={{ width: 24, height: 24, background: "#111111", border: "2px solid #000000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, lineHeight: 1 }}>💬</span>}
            {mood && <span style={{ width: 24, height: 24, background: mood.color || NB.yellow, border: "2px solid #000000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, lineHeight: 1 }}>{mood.icon}</span>}
          </span>
        )}
      </div>
      <div style={{ background: NB.yellow, borderTop: nbBorder, padding: "5px 8px", fontFamily: F.display, fontSize: 13, letterSpacing: 0, lineHeight: 1.15, color: NB.onYellow, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", boxSizing: "border-box" }}>
        {label != null ? label : show ? show.name : "Unsorted"}
      </div>
    </button>
  );
}

const bigPoster = (url) => (url ? url.replace("/w200/", "/w342/").replace("/w92/", "/w342/") : url);

function FolderCard({ title, count, show, onOpen }) {
  return (
    <button
      className="sv-btn"
      onClick={onOpen}
      aria-label={`Open ${title}, ${count} saved`}
      style={{ display: "flex", flexDirection: "column", padding: 0, border: nbBorder, borderRadius: 0, background: NB.ink, boxShadow: nbShadow(4), cursor: "pointer", textAlign: "left", minWidth: 0 }}
    >
      <div style={{ position: "relative", aspectRatio: "2 / 3", background: NB.dark, overflow: "hidden" }}>
        {show && show.poster ? (
          <Poster show={{ ...show, poster: bigPoster(show.poster) }} w="100%" h="100%" />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: show ? C.cyan : NB.dark, fontFamily: F.display, fontSize: 40, color: show ? "#111111" : "#ffffff" }}>
            {show ? (show.name || "?").slice(0, 2).toUpperCase() : "📂"}
          </div>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, background: NB.yellow, borderTop: nbBorder, padding: "6px 8px", width: "100%", boxSizing: "border-box" }}>
        <span style={{ flex: 1, minWidth: 0, fontFamily: F.display, fontSize: 14, lineHeight: 1.1, color: NB.onYellow, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
        <span style={{ flex: "0 0 auto", minWidth: 26, textAlign: "center", background: "#111111", color: "#ffffff", fontFamily: F.mono, fontWeight: 700, fontSize: 12, padding: "2px 6px", border: "2px solid #000000" }}>{count}</span>
      </div>
    </button>
  );
}

function AddFolderCard({ onClick }) {
  return (
    <button
      className="sv-btn"
      onClick={onClick}
      aria-label="Add a show"
      style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, aspectRatio: "2 / 3", padding: 0, border: `3px dashed ${C.ink}`, borderRadius: 0, background: "transparent", color: C.ink, cursor: "pointer" }}
    >
      <span style={{ fontFamily: F.display, fontSize: 44, lineHeight: 1 }}>+</span>
      <span style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 12 }}>ADD SHOW</span>
    </button>
  );
}

function GenrePills({ active, onPick, counts }) {
  const pills = ["ALL", ...GENRE_PILLS, "RECENT"];
  return (
    <div className="sv-shelf" style={{ display: "flex", gap: 10, overflowX: "auto", padding: "2px 8px 10px 2px", marginBottom: 4, scrollbarWidth: "none", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}>
      {pills.map((p) => {
        const on = active === p;
        return (
          <button
            key={p}
            className="sv-btn"
            onClick={() => onPick(p)}
            aria-pressed={on}
            style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 12px", border: nbBorder, borderRadius: 2, background: on ? NB.yellow : NB.dark, color: on ? NB.onYellow : "#ffffff", boxShadow: nbShadow(3), fontFamily: F.display, fontSize: 14, letterSpacing: 0.3, cursor: "pointer", whiteSpace: "nowrap" }}
          >
            {p === "ALL" && <span style={{ fontSize: 15, lineHeight: 1 }}>🌈</span>}
            {p}
            {p === "ALL" && <span style={{ border: `2px solid ${on ? NB.ink : "#ffffff"}`, padding: "0 5px", fontFamily: F.mono, fontWeight: 700, fontSize: 11, lineHeight: "15px" }}>{counts.all}</span>}
          </button>
        );
      })}
    </div>
  );
}

function ShowBanner({ title, sub, count, onBack, onRemove }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", marginBottom: 12, background: NB.dark, color: "#ffffff", border: nbBorder, boxShadow: nbShadow(4) }}>
      <button className="sv-btn" onClick={onBack} aria-label="Back to all shows" style={{ flex: "0 0 auto", width: 42, height: 42, border: nbBorder, borderRadius: 2, background: NB.yellow, color: NB.onYellow, boxShadow: nbShadow(2), fontSize: 22, fontWeight: 700, lineHeight: 1, cursor: "pointer", padding: 0 }}>←</button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: F.display, fontSize: 20, letterSpacing: 0.2, textTransform: "uppercase", lineHeight: 1.1, overflowWrap: "anywhere" }}>{title}</div>
        <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.75, marginTop: 3, textTransform: "uppercase" }}>{sub}</div>
      </div>
      {onRemove && (
        <button className="sv-btn" onClick={onRemove} aria-label={`Remove ${title} from the shelf`} style={{ flex: "0 0 auto", width: 34, height: 34, border: nbBorder, borderRadius: 2, background: NB.paper, boxShadow: nbShadow(2), cursor: "pointer", padding: 0, fontSize: 15, lineHeight: 1 }}>🗑️</button>
      )}
      <div style={{ flex: "0 0 auto", minWidth: 46, textAlign: "center", background: NB.yellow, color: NB.onYellow, border: nbBorder, fontFamily: F.display, fontSize: 22, padding: "4px 8px" }}>{count}</div>
    </div>
  );
}


/* ============================ Combine clips ============================ */

const combineMiniBtn = {
  width: 34,
  height: 30,
  padding: 0,
  border: nbBorder,
  borderRadius: 2,
  background: NB.paper,
  color: NB.ink,
  boxShadow: nbShadow(2),
  fontFamily: F.mono,
  fontWeight: 700,
  fontSize: 14,
  lineHeight: 1,
  cursor: "pointer",
  flex: "0 0 auto",
};

// Seconds shown on the trim controls: m:ss.d (0.1 second steps).
const fmtTrimSec = (sec) => {
  const s = Math.max(0, Math.round(sec * 10) / 10);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};

// Trim window of one combine entry, in seconds of the clip file. Screenshots stay at the still length.
// Returns { kind, scene, full, start, end, win }.
function entryWindow(e, trims) {
  const kind = e.kind === "video" ? "video" : "image";
  const scene = e.scene;
  if (kind === "image") { const win = STILL_SECONDS; return { kind, scene, full: 0, start: 0, end: win, win }; }
  const full = typeof e.dur === "number" && e.dur > 0 ? Math.round(e.dur * 10) / 10 : 0;
  const tr = (trims && trims[scene.id]) || {};
  const start = Math.min(Math.max(0, typeof tr.start === "number" ? tr.start : 0), Math.max(0, full - MIN_CLIP_SECONDS));
  const end = Math.min(full, Math.max(typeof tr.end === "number" ? tr.end : full, start + MIN_CLIP_SECONDS));
  return { kind, scene, full, start, end, win: Math.max(0, end - start) };
}

/* ---------------- trim preview helpers (strip pictures, frame preview, cut player) ---------------- */

// Small pictures along a clip for the trim bar. Built once per clip and kept in memory.
const stripCache = new Map(); // scene id -> Promise<string[]>
const STRIP_FRAMES = 8;

async function buildClipStrip(sceneId) {
  const blob = await getClipBlob(sceneId);
  if (!blob) return [];
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  video.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;";
  document.body.appendChild(video);
  const once = (name, ms) =>
    new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (done) return; done = true; clearTimeout(timer); video.removeEventListener(name, onEv); video.removeEventListener("error", onBad); resolve(ok); };
      const onEv = () => finish(true);
      const onBad = () => finish(false);
      const timer = setTimeout(() => finish(false), ms);
      video.addEventListener(name, onEv);
      video.addEventListener("error", onBad);
    });
  try {
    const ready = once("loadeddata", 8000);
    video.src = url;
    if (!(await ready)) return [];
    const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (!dur || !video.videoWidth || !video.videoHeight) return [];
    const cw = 96, ch = 54;
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const g = c.getContext("2d");
    const out = [];
    for (let j = 0; j < STRIP_FRAMES; j++) {
      const t = Math.min(dur - 0.05, Math.max(0, dur * ((j + 0.5) / STRIP_FRAMES)));
      if (Math.abs(video.currentTime - t) >= 0.02 || video.readyState < 2) {
        const seeked = once("seeked", 1500);
        try { video.currentTime = t; } catch (e) { break; }
        if (!(await seeked) || !video.videoWidth) break;
      }
      const s = Math.max(cw / video.videoWidth, ch / video.videoHeight);
      const sw = cw / s, sh = ch / s;
      g.fillStyle = "#000";
      g.fillRect(0, 0, cw, ch);
      g.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, cw, ch);
      try { out.push(c.toDataURL("image/jpeg", 0.6)); } catch (e) { break; }
    }
    return out;
  } catch (e) {
    return [];
  } finally {
    try { video.pause(); } catch (e) { /* ignore */ }
    video.removeAttribute("src");
    try { video.load(); } catch (e) { /* ignore */ }
    video.remove();
    URL.revokeObjectURL(url);
  }
}

function getClipStrip(sceneId) {
  if (!stripCache.has(sceneId)) {
    if (stripCache.size >= 30) { const oldest = stripCache.keys().next().value; stripCache.delete(oldest); }
    stripCache.set(sceneId, buildClipStrip(sceneId).catch(() => []));
  }
  return stripCache.get(sceneId);
}

// Waits until a preview <video> has a picture to show. Rejects after timeoutMs or on a load error.
function waitMediaReady(video, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 2) return resolve();
    let done = false;
    const fin = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(tm);
      video.removeEventListener("loadeddata", onOk);
      video.removeEventListener("canplay", onOk);
      video.removeEventListener("error", onBad);
      if (ok) resolve(); else reject(new Error("media not ready"));
    };
    const onOk = () => fin(true);
    const onBad = () => fin(false);
    const tm = setTimeout(() => fin(false), timeoutMs);
    video.addEventListener("loadeddata", onOk);
    video.addEventListener("canplay", onOk);
    video.addEventListener("error", onBad);
  });
}

// Paused picture of the source clip at one time. Used while the user drags a trim handle.
function ClipFramePreview({ scene, at, caption }) {
  const videoRef = useRef(null);
  const atRef = useRef(0);
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState(false);
  const target = Math.max(0, Number(at) || 0);
  atRef.current = target;
  const sceneId = scene ? scene.id : null;
  useEffect(() => {
    let alive = true;
    let objUrl = null;
    setUrl(null);
    setErr(false);
    (async () => {
      const blob = sceneId ? await getClipBlob(sceneId) : null;
      if (!alive) return;
      if (!blob) { setErr(true); return; }
      objUrl = URL.createObjectURL(blob);
      setUrl(objUrl);
    })();
    return () => { alive = false; if (objUrl) URL.revokeObjectURL(objUrl); };
  }, [sceneId]);
  const jump = () => {
    const v = videoRef.current;
    if (!v || !(v.readyState >= 1)) return;
    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (!dur) return;
    try { v.currentTime = Math.min(Math.max(0, atRef.current), Math.max(0, dur - 0.05)); } catch (e) { /* ignore */ }
  };
  useEffect(() => { jump(); }, [target, url]);
  return (
    <div style={{ position: "relative", width: "100%", height: 140, background: "#0a0a0c", border: nbBorder, boxShadow: nbShadow(2), overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box" }}>
      {url && !err ? (
        <video ref={videoRef} src={url} muted playsInline preload="auto" onLoadedMetadata={jump} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", background: "#000" }} />
      ) : (
        <div style={{ fontFamily: F.mono, fontSize: 11, color: "#FAF9F5", opacity: 0.75 }}>{err ? "No picture: the clip file is missing." : "Loading picture…"}</div>
      )}
      <div style={{ position: "absolute", left: 0, bottom: 0, background: "rgba(0,0,0,0.72)", color: "#FFFFFF", fontFamily: F.mono, fontSize: 10, fontWeight: 700, padding: "2px 6px" }}>{caption}</div>
    </div>
  );
}

// One bar with two yellow handles for trimming a clip. Shows small pictures along the clip, darkens
// the parts cut away, and reports each handle move so the sheet preview can show that frame.
function ClipTrimBar({ sceneId, full, start, end, index, onTrim, onPeek }) {
  const barRef = useRef(null);
  const dragRef = useRef(null);
  const [frames, setFrames] = useState([]);
  useEffect(() => {
    let alive = true;
    setFrames([]);
    Promise.resolve(getClipStrip(sceneId)).then((list) => { if (alive) setFrames(Array.isArray(list) ? list : []); }).catch(() => {});
    return () => { alive = false; };
  }, [sceneId]);
  const pct = (t) => (full > 0 ? Math.min(100, Math.max(0, (t / full) * 100)) : 0);
  const timeAt = (clientX) => {
    const r = barRef.current ? barRef.current.getBoundingClientRect() : null;
    if (!r || !r.width) return 0;
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * full;
  };
  const setStartTo = (t) => {
    const ns = Math.min(Math.max(0, Math.round(t * 10) / 10), Math.max(0, end - MIN_CLIP_SECONDS));
    onTrim({ start: ns, end });
    if (onPeek) onPeek(ns, "start");
  };
  const setEndTo = (t) => {
    const ne = Math.min(full, Math.max(start + MIN_CLIP_SECONDS, Math.round(t * 10) / 10));
    onTrim({ start, end: ne });
    if (onPeek) onPeek(Math.max(start, ne - 0.05), "end");
  };
  const down = (which) => (ev) => {
    ev.preventDefault();
    dragRef.current = which;
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  };
  const move = (which) => (ev) => {
    if (dragRef.current !== which) return;
    ev.preventDefault();
    const t = timeAt(ev.clientX);
    if (which === "start") setStartTo(t); else setEndTo(t);
  };
  const up = (which) => () => { if (dragRef.current === which) dragRef.current = null; };
  const key = (which) => (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    const step = (ev.shiftKey ? 1 : 0.1) * (ev.key === "ArrowRight" ? 1 : -1);
    if (which === "start") setStartTo(start + step); else setEndTo(end + step);
  };
  const handleStyle = (t) => ({
    position: "absolute", top: -5, bottom: -5, left: `${pct(t)}%`, width: 24, transform: "translateX(-50%)",
    background: NB.yellow, border: nbBorder, borderRadius: 2, boxShadow: nbShadow(1),
    display: "flex", alignItems: "center", justifyContent: "center",
    fontFamily: F.mono, fontSize: 10, fontWeight: 700, color: NB.onYellow,
    touchAction: "none", cursor: "ew-resize", userSelect: "none", zIndex: 2, boxSizing: "border-box",
  });
  const common = (which) => ({
    role: "slider",
    tabIndex: 0,
    "data-handle": which,
    "aria-label": `${which === "start" ? "Trim start" : "Trim end"} of clip ${index + 1}`,
    "aria-valuemin": which === "start" ? 0 : start + MIN_CLIP_SECONDS,
    "aria-valuemax": which === "start" ? Math.max(0, end - MIN_CLIP_SECONDS) : full,
    "aria-valuenow": which === "start" ? start : end,
    "aria-valuetext": fmtTrimSec(which === "start" ? start : end),
    onPointerDown: down(which),
    onPointerMove: move(which),
    onPointerUp: up(which),
    onPointerCancel: up(which),
    onLostPointerCapture: up(which),
    onKeyDown: key(which),
  });
  return (
    <div style={{ marginTop: 5, padding: "0 12px" }}>
      <div ref={barRef} style={{ position: "relative", height: 46, background: NB.dark, border: nbBorder, boxSizing: "content-box", touchAction: "pan-y" }}>
        <div style={{ position: "absolute", inset: 0, display: "flex", overflow: "hidden", pointerEvents: "none" }}>
          {frames.map((src, k) => (
            <img key={k} src={src} alt="" draggable={false} style={{ flex: "1 1 0", width: 0, minWidth: 0, height: "100%", objectFit: "cover", display: "block", pointerEvents: "none" }} />
          ))}
        </div>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pct(start)}%`, background: "rgba(0,0,0,0.66)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: `${pct(end)}%`, right: 0, top: 0, bottom: 0, background: "rgba(0,0,0,0.66)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", top: 0, bottom: 0, left: `${pct(start)}%`, width: `${Math.max(0, pct(end) - pct(start))}%`, borderTop: "3px solid #FFD400", borderBottom: "3px solid #FFD400", boxSizing: "border-box", pointerEvents: "none" }} />
        <div {...common("start")} style={handleStyle(start)}>◀</div>
        <div {...common("end")} style={handleStyle(end)}>▶</div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F.mono, fontSize: 9, fontWeight: 700, marginTop: 3 }}>
        <span>start {fmtTrimSec(start)}</span>
        <span>✂ {fmtTrimSec(Math.max(0, end - start))}</span>
        <span>end {fmtTrimSec(end)}</span>
      </div>
    </div>
  );
}

// Waits until a preview <video> has a picture, then jumps it to `t`. Does nothing for a screenshot.
async function parkAt(video, t, isVideo) {
  if (!isVideo) return;
  if (!video) throw new Error("preview player missing");
  await waitMediaReady(video, 8000);
  await new Promise((resolve) => {
    let done = false;
    const fin = () => { if (done) return; done = true; clearTimeout(tm); video.removeEventListener("seeked", fin); resolve(); };
    const tm = setTimeout(fin, 1500);
    if (Math.abs(video.currentTime - t) < 0.02 && video.readyState >= 2) { fin(); return; }
    video.addEventListener("seeked", fin);
    try { video.currentTime = t; } catch (e) { fin(); }
  });
}

// Small player that shows one cut: the last second of a clip, then the first second of the next clip,
// with the fade through black (or the hard cut) that the sheet has picked. Picture is the plain clip frame.
function CutPreview({ entries, cutIndex, trims, fade, onClose }) {
  useBackLayer(true, onClose);
  const leftE = entries[cutIndex - 1];
  const rightE = entries[cutIndex];
  const L = useMemo(() => entryWindow(leftE, trims), [leftE, trims]);
  const R = useMemo(() => entryWindow(rightE, trims), [rightE, trims]);
  const preLen = Math.min(1, L.win);
  const postLen = Math.min(1, R.win);
  const total = preLen + postLen;
  const fadeOutLen = fade ? Math.min(FADE_SECONDS, L.win / 2) : 0;
  const fadeInLen = fade ? Math.min(FADE_SECONDS, R.win / 2) : 0;
  const leftFrom = Math.max(L.start, L.end - preLen);
  const rightFrom = R.start;
  const secText = fmtTrimSec;

  const [leftSrc, setLeftSrc] = useState(null);
  const [rightSrc, setRightSrc] = useState(null);
  const [phase, setPhase] = useState("loading"); // loading | playing | ended | error
  const [runId, setRunId] = useState(0);
  const [shown, setShown] = useState("left");
  const [errMsg, setErrMsg] = useState("");
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const blackRef = useRef(null);

  // 1. Read both clips from the phone.
  useEffect(() => {
    let alive = true;
    const urls = [];
    setPhase("loading");
    setErrMsg("");
    setLeftSrc(null);
    setRightSrc(null);
    (async () => {
      try {
        for (const [i, side] of [[0, L], [1, R]]) {
          if (side.kind === "video") {
            const blob = await getClipBlob(side.scene.id);
            if (!alive) return;
            if (!blob) throw new Error(`Clip ${cutIndex + i} has no video file on this phone any more.`);
            const u = URL.createObjectURL(blob);
            urls.push(u);
            if (i === 0) setLeftSrc(u); else setRightSrc(u);
          } else if (i === 0) setLeftSrc(side.scene.thumb || "");
          else setRightSrc(side.scene.thumb || "");
        }
      } catch (e) {
        if (alive) { setErrMsg(e && e.message ? e.message : "Couldn't open these clips."); setPhase("error"); }
      }
    })();
    return () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [cutIndex]);

  // 2. Wait for both players, then park them on their cut frames.
  useEffect(() => {
    if (phase !== "loading" || leftSrc == null || rightSrc == null) return undefined;
    let alive = true;
    (async () => {
      try {
        await Promise.all([
          parkAt(leftRef.current, leftFrom, L.kind === "video"),
          parkAt(rightRef.current, rightFrom, R.kind === "video"),
        ]);
        if (alive) { setRunId((n) => n + 1); setPhase("playing"); }
      } catch (e) {
        if (alive) { setErrMsg("Couldn't get the cut ready on this phone. Close this preview and try again."); setPhase("error"); }
      }
    })();
    return () => { alive = false; };
  }, [phase, leftSrc, rightSrc]);

  // 3. Play. The left clip runs up to the cut and goes to black; the right clip starts on its first
  // frame and comes out of black. Sound follows the same fade. With fades off it is a hard switch.
  useEffect(() => {
    if (phase !== "playing") return undefined;
    let raf = 0;
    let stopped = false;
    let switched = false;
    let cur = "left";
    const startT = performance.now();
    const ov = blackRef.current;
    const setOv = (a) => { if (ov) ov.style.opacity = String(Math.min(1, Math.max(0, a))); };
    const lv = L.kind === "video" ? leftRef.current : null;
    const rv = R.kind === "video" ? rightRef.current : null;
    const startVideo = (v, t) => {
      if (!v) return;
      try { v.pause(); } catch (e) { /* ignore */ }
      try { v.currentTime = t; } catch (e) { /* ignore */ }
      v.volume = 1;
      v.muted = false;
      const p = v.play();
      if (p && p.catch) p.catch(() => { v.muted = true; try { v.play().catch(() => {}); } catch (e) { /* ignore */ } });
    };
    setShown("left");
    setOv(0);
    startVideo(lv, leftFrom);
    const tick = () => {
      if (stopped) return;
      const t = (performance.now() - startT) / 1000;
      if (t < preLen) {
        if (cur !== "left") { cur = "left"; setShown("left"); }
        let a = 0;
        if (fadeOutLen > 0 && t > preLen - fadeOutLen) a = (t - (preLen - fadeOutLen)) / fadeOutLen;
        a = Math.min(1, Math.max(0, a));
        setOv(a);
        if (lv) lv.volume = 1 - a;
        raf = requestAnimationFrame(tick);
        return;
      }
      if (!switched) {
        switched = true;
        cur = "right";
        setShown("right");
        if (lv) { try { lv.pause(); } catch (e) { /* ignore */ } }
        startVideo(rv, rightFrom);
      }
      const lt = t - preLen;
      let a = 0;
      if (fadeInLen > 0 && lt < fadeInLen) a = 1 - lt / fadeInLen;
      a = Math.min(1, Math.max(0, a));
      setOv(a);
      if (rv) rv.volume = 1 - a;
      if (t >= total) {
        if (lv) { try { lv.pause(); } catch (e) { /* ignore */ } }
        if (rv) { try { rv.pause(); } catch (e) { /* ignore */ } }
        setPhase("ended");
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      if (lv) { try { lv.pause(); } catch (e) { /* ignore */ } }
      if (rv) { try { rv.pause(); } catch (e) { /* ignore */ } }
    };
  }, [phase, runId]);

  const replay = () => {
    if (phase === "loading" || phase === "error") return;
    if (L.kind === "video" && leftRef.current) { try { leftRef.current.pause(); leftRef.current.currentTime = leftFrom; } catch (e) { /* ignore */ } }
    if (R.kind === "video" && rightRef.current) { try { rightRef.current.pause(); rightRef.current.currentTime = rightFrom; } catch (e) { /* ignore */ } }
    setRunId((n) => n + 1);
    setPhase("playing");
  };

  const layer = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "block" };
  const busy = phase === "loading" || phase === "error";
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 960, background: "rgba(8,8,10,0.95)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: "16px 14px calc(16px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box" }}>
      <div style={{ fontFamily: F.display, fontSize: 20, letterSpacing: 0.5, color: "#FAF9F5", textAlign: "center" }}>CUT · CLIP {cutIndex} → CLIP {cutIndex + 1}</div>
      <div style={{ position: "relative", width: "min(360px, 100%)", height: "min(50vh, 440px)", border: "3px solid #FFD400", boxShadow: "4px 4px 0 #000000", background: "#000", overflow: "hidden", flex: "0 1 auto" }}>
        {L.kind === "video" ? (
          <video ref={leftRef} src={leftSrc || undefined} playsInline preload="auto" style={{ ...layer, opacity: shown === "left" ? 1 : 0 }} />
        ) : (
          <img src={leftSrc || L.scene.thumb || ""} alt="" style={{ ...layer, opacity: shown === "left" ? 1 : 0 }} />
        )}
        {R.kind === "video" ? (
          <video ref={rightRef} src={rightSrc || undefined} playsInline preload="auto" style={{ ...layer, opacity: shown === "right" ? 1 : 0 }} />
        ) : (
          <img src={rightSrc || R.scene.thumb || ""} alt="" style={{ ...layer, opacity: shown === "right" ? 1 : 0 }} />
        )}
        <div ref={blackRef} style={{ position: "absolute", inset: 0, background: "#000", opacity: 0, pointerEvents: "none" }} />
        {busy && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box", textAlign: "center", color: "#FAF9F5", fontFamily: F.mono, fontSize: 12, background: "#0a0a0c" }}>
            {phase === "error" ? errMsg : "Getting the cut ready…"}
          </div>
        )}
        <div style={{ position: "absolute", left: 0, top: 0, background: "rgba(0,0,0,0.72)", color: "#FFFFFF", fontFamily: F.mono, fontSize: 10, fontWeight: 700, padding: "2px 6px" }}>
          Last {secText(preLen)} of clip {cutIndex} → first {secText(postLen)} of clip {cutIndex + 1}
        </div>
      </div>
      <div style={{ maxWidth: 360, textAlign: "center", fontFamily: F.mono, fontSize: 11, lineHeight: 1.5, color: "#FAF9F5", opacity: 0.85 }}>
        {fade ? `Fade through black at the cut (${secText(Math.max(fadeOutLen, fadeInLen))}).` : "Hard cut: no fade."} Plain clip picture; the card frame is added on export when Style is Card frame.
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <button className="sv-btn" onClick={replay} disabled={busy} style={{ ...btn(NB.yellow), opacity: busy ? 0.5 : 1 }}>▶ PLAY AGAIN</button>
        <button className="sv-btn" onClick={onClose} style={btn()}>CLOSE</button>
      </div>
    </div>,
    document.body
  );
}

// Small two-way choice button used by the combine sheet (fade / hard cut, card / plain).
function CombineChoice({ label, active, onClick }) {
  return (
    <button
      type="button"
      className="sv-btn"
      aria-pressed={active}
      onClick={onClick}
      style={{ flex: 1, padding: "7px 6px", border: nbBorder, borderRadius: 2, background: active ? NB.yellow : NB.paper, color: active ? NB.onYellow : NB.ink, boxShadow: nbShadow(2), fontFamily: F.mono, fontWeight: 700, fontSize: 11, lineHeight: 1.2, cursor: "pointer", textAlign: "center" }}
    >
      {label}
    </button>
  );
}

// Order list for the selected clips: shows what each clip's card will say and lets the user reorder,
// trim each clip, and pick fades at the cuts and the card-frame or plain (no card) look.
function CombineSheet({ entries, showTitle, plan, trims, fade, plain, onTrim, onFade, onPlain, onClose, onMove, onRemove, onStart }) {
  const canStart = plan.ok && entries.length >= 2;
  const secText = fmtTrimSec;
  const [peek, setPeek] = useState(null); // { id, at, label }: frame shown in the preview box while a handle moves
  const [cutAt, setCutAt] = useState(null); // index of the right clip of the cut being previewed
  const firstVid = entries.find((e) => e.kind === "video" && typeof e.dur === "number" && e.dur > 0) || null;
  const peekEntry = (peek && entries.find((e) => e.scene.id === peek.id && e.kind === "video")) || firstVid;
  const peekIdx = peekEntry ? entries.indexOf(peekEntry) : -1;
  const peekWin = peekEntry ? entryWindow(peekEntry, trims) : null;
  const peekFresh = !!(peek && peekEntry && peek.id === peekEntry.scene.id);
  const peekAt = peekFresh ? peek.at : peekWin ? peekWin.start : 0;
  const cutIdx = cutAt != null && entries[cutAt - 1] && entries[cutAt] ? cutAt : null;
  return (
    <Sheet title="COMBINE CLIPS" onClose={onClose} z={930}>
      {peekEntry && (
        <div style={{ position: "sticky", top: 0, zIndex: 6, background: C.paper, margin: "0 -16px 10px", padding: "0 16px 8px", borderBottom: "2px solid rgba(0,0,0,0.12)" }}>
          <ClipFramePreview scene={peekEntry.scene} at={peekAt} caption={`Clip ${peekIdx + 1} · ${peekFresh && peek.label ? peek.label + " " : ""}${secText(peekAt)}`} />
          <div style={{ fontFamily: F.mono, fontSize: 10, opacity: 0.7, marginTop: 4 }}>Drag a yellow trim handle and this picture jumps to that frame.</div>
        </div>
      )}
      <div style={{ fontFamily: F.mono, fontSize: 12, marginBottom: 10, lineHeight: 1.5 }}>
        {fade ? "They play in this order with a short fade at each cut." : "They play in this order with a hard cut."}{" "}
        {plain ? "Plain video has no card, no title and no comment." : "Each clip keeps its own card text: title, episode, comment and mood."}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {entries.map((e, i) => {
          const sc = e.scene;
          const mood = moodOnScene(sc);
          const vid = e.kind === "video";
          const { full, start, end, win } = entryWindow(e, trims);
          const trimmedOn = full > 0 && (start > 0.001 || end < full - 0.001);
          return (
            <div key={sc.id} style={{ display: "flex", gap: 8, alignItems: "stretch", border: nbBorder, background: "#fff", boxShadow: nbShadow(2), padding: 8 }}>
              <div style={{ position: "relative", width: 84, flex: "0 0 auto", aspectRatio: "4 / 3", background: NB.dark, border: nbBorder, overflow: "hidden", alignSelf: "flex-start" }}>
                {sc.thumb ? (
                  <img src={sc.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                ) : (
                  <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontFamily: F.display, fontSize: 16 }}>{vid ? "CLIP" : "SHOT"}</div>
                )}
                <span style={{ position: "absolute", left: 2, top: 2, background: NB.yellow, color: NB.onYellow, fontFamily: F.mono, fontWeight: 700, fontSize: 10, padding: "1px 5px", border: "2px solid #000000" }}>{i + 1}</span>
              </div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
                <div style={{ fontFamily: F.display, fontSize: 15, lineHeight: 1.1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sc.name || (vid ? "Clip" : "Screenshot")}</div>
                <div style={{ fontFamily: F.mono, fontSize: 10, fontWeight: 700 }}>
                  {vid ? "▶" : "🖼️"} {e.dur === "measuring" || e.dur == null ? "reading length…" : e.dur === "missing" ? "file missing" : trimmedOn ? `${secText(win)} of ${secText(full)}` : secText(e.dur)}
                </div>
                <div style={{ fontFamily: F.mono, fontSize: 10, lineHeight: 1.35 }}>
                  <span style={{ background: "#FFD400", padding: "0 4px", border: "1px solid #000000", fontWeight: 700 }}>{showTitle || "TOONVAULT"}</span>
                  {sc.episode ? <span style={{ marginLeft: 5 }}>· {sc.episode}</span> : null}
                </div>
                <div style={{ fontFamily: F.mono, fontSize: 11, lineHeight: 1.35, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                  {mood ? <>{mood.icon} {mood.label || ""} </> : null}
                  {sc.note ? <>💬 {sc.note}</> : !mood ? <span style={{ opacity: 0.55 }}>No comment or mood</span> : null}
                </div>
                {full > MIN_CLIP_SECONDS + 0.05 && (
                  <div style={{ marginTop: 4 }}>
                    <div style={{ fontFamily: F.mono, fontSize: 10, fontWeight: 700 }}>
                      {trimmedOn ? `✂ ${secText(start)} to ${secText(end)} (${secText(win)})` : "✂ Full clip · drag the yellow handles"}
                    </div>
                    <ClipTrimBar
                      sceneId={sc.id}
                      full={full}
                      start={start}
                      end={end}
                      index={i}
                      onTrim={(tr_) => onTrim(sc.id, tr_)}
                      onPeek={(at, label) => setPeek({ id: sc.id, at, label })}
                    />
                  </div>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "0 0 auto" }}>
                <button className="sv-btn" aria-label="Move up" disabled={i === 0} onClick={() => onMove(i, i - 1)} style={{ ...combineMiniBtn, opacity: i === 0 ? 0.4 : 1 }}>↑</button>
                <button className="sv-btn" aria-label="Move down" disabled={i === entries.length - 1} onClick={() => onMove(i, i + 1)} style={{ ...combineMiniBtn, opacity: i === entries.length - 1 ? 0.4 : 1 }}>↓</button>
                <button className="sv-btn" aria-label="Remove from combine" onClick={() => onRemove(sc.id)} style={combineMiniBtn}>✕</button>
              </div>
            </div>
          );
        })}
      </div>
      {entries.length > 1 && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, marginBottom: 5 }}>PREVIEW A CUT</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {entries.slice(1).map((e, k) => {
              const n = k + 1; // cut between clip n and clip n+1
              return (
                <button key={e.scene.id} type="button" className="sv-btn" aria-label={`Play cut before clip ${n + 1}`} onClick={() => setCutAt(n)} style={{ padding: "6px 10px", border: nbBorder, borderRadius: 2, background: NB.paper, color: NB.ink, boxShadow: nbShadow(2), fontFamily: F.mono, fontWeight: 700, fontSize: 11, cursor: "pointer" }}>
                  ▶ {n}→{n + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, width: 52, flex: "0 0 auto" }}>At cuts</div>
          <CombineChoice label="Fade" active={!!fade} onClick={() => onFade(true)} />
          <CombineChoice label="Hard cut" active={!fade} onClick={() => onFade(false)} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, width: 52, flex: "0 0 auto" }}>Style</div>
          <CombineChoice label="Card frame" active={!plain} onClick={() => onPlain(false)} />
          <CombineChoice label="Plain · no card" active={!!plain} onClick={() => onPlain(true)} />
        </div>
      </div>
      <div style={{ marginTop: 12, fontFamily: F.mono, fontSize: 12, lineHeight: 1.5 }}>
        {plan.total > 0 && <div>Total length: <b>{fmtDuration(Math.round(plan.total)) || `${Math.round(plan.total)}s`}</b> (limit {fmtDuration(COMBINE_MAX_SECONDS)})</div>}
        {!plan.ok && plan.errors.map((er, i) => <div key={i} style={{ color: "#C62828", marginTop: 4 }}>⚠ {er}</div>)}
        {fade && <div style={{ opacity: 0.7, marginTop: 4 }}>Each fade takes {FADE_SECONDS} seconds and goes through black. The sound fades with the picture.</div>}
        <div style={{ opacity: 0.7, marginTop: 4 }}>Screenshots stay on screen for {STILL_SECONDS} seconds. Use "Preview a cut" to check the fade or hard cut before you combine. Keep this screen open while it renders.</div>
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 14 }}>
        <button className="sv-btn" onClick={onClose} style={btn()}>CANCEL</button>
        <button className="sv-btn" onClick={onStart} disabled={!canStart} style={{ ...btn(C.yellow), opacity: canStart ? 1 : 0.45 }}>🎬 COMBINE</button>
      </div>
      {cutIdx != null && <CutPreview entries={entries} cutIndex={cutIdx} trims={trims} fade={fade} onClose={() => setCutAt(null)} />}
    </Sheet>
  );
}

// Full-screen render: builds the combined card video, then lets the user share it or save it to the Vault.
function CombineRender({ plan, entries, showLookup, theme, fade, plain, onClose, onSave }) {
  const [phase, setPhase] = useState("preparing"); // preparing | rendering | done | error
  const [pct, setPct] = useState(0);
  const [info, setInfo] = useState(null);
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState(null); // { blob, url, seconds, ext, mimeType, trimmed, hasAudio }
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const aliveRef = useRef(true);
  const abortRef = useRef(null);
  const resultUrlRef = useRef(null);

  const close = () => { if (abortRef.current) abortRef.current.abort(); onClose(); };
  useBackLayer(true, close);

  useEffect(() => {
    // Each effect run starts its own render. A quick cancel (or React's dev double-mount) aborts the
    // old run and the new one starts clean, so the screen never gets stuck on "getting clips ready".
    let cancelled = false;
    const ac = new AbortController();
    abortRef.current = ac;
    aliveRef.current = true;
    const ok = () => !cancelled && !ac.signal.aborted && aliveRef.current;
    (async () => {
      try {
        setPhase("preparing");
        setPct(0);
        setInfo(null);
        setMsg("");
        const items = [];
        for (const seg of plan.segments) {
          const sc = (entries.find((e) => e.scene.id === seg.id) || {}).scene;
          if (!sc) throw new Error("A selected clip is no longer in the Vault.");
          const sh = sc.showId ? showLookup(sc.showId) : null;
          let blob = null;
          if (seg.kind === "video") {
            blob = await getClipBlob(sc.id);
            if (!blob) throw new Error(`"${sc.name || "A clip"}" has no video file on this phone any more.`);
          }
          if (!ok()) return;
          items.push({
            scene: sc,
            kind: seg.kind,
            blob,
            imageSrc: sc.thumb,
            duration: seg.duration,
            trimStart: seg.trimStart || 0,
            trimEnd: (seg.trimStart || 0) + seg.duration,
            title: sh ? sh.name : "ToonVault",
            comment: sc.note || "",
            emojiOnly: isEmojiOnlyNote(sc.note),
            mood: moodOnScene(sc) || null,
            episodeTag: (sc.episode || "").trim(),
          });
        }
        if (!ok()) return;
        setPhase("rendering");
        const res = await renderCombinedStoryVideo(items, {
          theme,
          crop: "auto",
          fade: fade ? FADE_SECONDS : 0,
          plain: !!plain,
          onProgress: (p, t, total) => {
            if (!ok()) return;
            setPct(p);
            if (total) setInfo({ t, total });
          },
          signal: ac.signal,
        });
        if (!ok()) return;
        if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
        const url = URL.createObjectURL(res.blob);
        resultUrlRef.current = url;
        setResult({ ...res, url });
        setPhase("done");
      } catch (e) {
        if (!ok() || (e && e.name === "AbortError")) return;
        setMsg(e && e.message ? e.message : "Couldn't combine these clips.");
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
      aliveRef.current = false;
      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = null;
      }
    };
  }, []);

  const share = async () => {
    if (!result) return;
    setSharing(true);
    setMsg("");
    try {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
      const file = new File([result.blob], `toonvault-combined-${stamp}${result.ext || ".mp4"}`, { type: result.mimeType || "video/mp4" });
      const r = await shareFile(file, { title: "ToonVault", text: "ToonVault " });
      if (!aliveRef.current) return;
      setMsg(r === "downloaded" ? "Saved the video to your downloads: this phone couldn't open the share sheet from the app." : "");
    } catch (e) {
      if (aliveRef.current) setMsg("Couldn't share the video. Try again.");
    }
    if (aliveRef.current) setSharing(false);
  };

  const save = async () => {
    if (!result || saved) return;
    setSaving(true);
    setMsg("");
    const ok = await onSave(result);
    if (!aliveRef.current) return;
    setSaving(false);
    if (ok) {
      setSaved(true);
      setMsg("Saved to your Vault as a new clip.");
    } else {
      setMsg("Couldn't save the clip. Phone storage may be full.");
    }
  };

  const rendering = phase === "preparing" || phase === "rendering";

  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 945, background: "#0d0d10", color: "#FAF9F5", display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top, 0px)", boxSizing: "border-box" }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "12px 14px 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
        <div style={{ width: "min(420px, 100%)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontFamily: F.display, fontSize: 22, letterSpacing: 0.5 }}>COMBINE CLIPS</div>
          <button className="sv-btn" onClick={close} aria-label="Close" style={{ ...btn(C.yellow), width: 40, height: 40, padding: 0, fontSize: 18, lineHeight: 1 }}>✕</button>
        </div>

        <div style={{ height: "min(46vh, 430px)", flex: "0 0 auto", aspectRatio: "9 / 16", maxWidth: "100%", border: "3px solid #FFD400", boxShadow: "4px 4px 0 #000000", background: "#0a0a0c", overflow: "hidden" }}>
          {phase === "done" && result ? (
            <video src={result.url} autoPlay muted loop playsInline controls style={{ width: "100%", height: "100%", display: "block", objectFit: "contain", background: "#000" }} />
          ) : phase === "error" ? (
            <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box", textAlign: "center", fontFamily: F.mono, fontSize: 13 }}>{msg || "Couldn't combine these clips."}</div>
          ) : (
            <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 16, boxSizing: "border-box", textAlign: "center" }}>
              <div style={{ fontFamily: F.display, fontSize: 24, letterSpacing: 0.5 }}>{phase === "preparing" ? "GETTING CLIPS READY…" : `COMBINING… ${pct}%`}</div>
              <div style={{ width: "100%", height: 16, border: "3px solid #000000", background: "#1d1d22" }}>
                <div style={{ width: `${Math.max(pct, 2)}%`, height: "100%", background: "#FFD400", transition: "width 0.2s linear" }} />
              </div>
              <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.8, lineHeight: 1.5 }}>
                {info ? `${fmtDuration(info.t) || "0:00"} / ${fmtDuration(info.total)} · ` : ""}Keep this screen open until it finishes.
              </div>
            </div>
          )}
        </div>

        {phase === "done" && result && (
          <div style={{ width: "min(420px, 100%)", fontFamily: F.mono, fontSize: 11, opacity: 0.8, textAlign: "center", lineHeight: 1.5 }}>
            {fmtDuration(result.seconds) || `${result.seconds}s`} · {plan.segments.length} clips · {fade ? "fades at cuts" : "hard cuts"} · {plain ? "plain video, no card" : "card frame"} · 1080 × 1920 when your phone allows it
            {result.trimmed ? " · the end was trimmed to fit 3 minutes" : ""}
            {result.ext === ".webm" ? " · recorded as WebM; some apps may not accept it" : ""}
          </div>
        )}
      </div>

      <div style={{ flex: "0 0 auto", borderTop: "4px solid #000000", background: "#141418", padding: "10px 14px calc(12px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        {msg && <div style={{ fontFamily: F.mono, fontSize: 12, textAlign: "center", maxWidth: 420 }}>{msg}</div>}
        {rendering ? (
          <button className="sv-btn" onClick={close} style={btn()}>CANCEL RENDER</button>
        ) : phase === "error" ? (
          <div style={{ width: "min(420px, 100%)", display: "flex", gap: 10 }}>
            <button className="sv-btn" onClick={close} style={{ ...btn(C.yellow), flex: 1 }}>CLOSE</button>
          </div>
        ) : (
          <>
            <div style={{ width: "min(420px, 100%)", display: "flex", gap: 10 }}>
              <ShareAction icon="🚀" label={sharing ? "Sharing…" : "Share video"} primary disabled={!!sharing || !!saving} onClick={share} />
              <ShareAction icon={saved ? "✓" : "💾"} label={saved ? "Saved" : saving ? "Saving…" : "Save to Vault"} disabled={saved || saving || !!sharing} onClick={save} />
              <ShareAction icon="✕" label="Close" onClick={close} />
            </div>
            <div style={{ fontFamily: F.mono, fontSize: 10, opacity: 0.7, textAlign: "center", maxWidth: 420, lineHeight: 1.5 }}>
              Saving adds the combined video to this show folder as a new clip.
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

export default function SceneVault({ tmdbKey = "", setTmdbKey = () => {}, onBurst }) {
  const [ready, setReady] = useState(false);
  const [shows, setShows] = useState([]);
  const [scenes, setScenes] = useState([]);
  const [pending, setPending] = useState([]);
  const [filter, setFilter] = useState("all");
  const [seasonFilter, setSeasonFilter] = useState("all"); // all | none | season number
  const [moodFilter, setMoodFilter] = useState(null);
  const [moodsVer, setMoodsVer] = useState(0); // bumps when the mood list changes so everything redraws
  const [moodEditor, setMoodEditor] = useState(false);
  const [moodEditorSceneId, setMoodEditorSceneId] = useState(null); // scene for a one-off mood; null = filter mood
  const [epForId, setEpForId] = useState(null);
  const [noteForId, setNoteForId] = useState(null);
  const [moodPickerOpen, setMoodPickerOpen] = useState(false);
  useEffect(() => {
    loadCustomMoods().then(() => setMoodsVer((v) => v + 1));
  }, []);
  const [viewerId, setViewerId] = useState(null);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [modal, setModal] = useState(null); // {type:'add'|'switch'|'switch-add', session?}
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState("");
  const [onlyNew, setOnlyNewState] = useState(false);
  const [lastImport, setLastImport] = useState(0);
  const onlyNewRef = useRef(false);
  const lastImportRef = useRef(0);
  const sharedHandled = useRef(false);
  useEffect(() => {
    store.get("sv:onlyNew").then((v) => { onlyNewRef.current = v === "1"; setOnlyNewState(v === "1"); });
    store.get("sv:lastImport").then((v) => { const n = Number(v) || 0; lastImportRef.current = n; setLastImport(n); });
  }, []);
  const setOnlyNew = (v) => {
    onlyNewRef.current = v;
    setOnlyNewState(v);
    store.set("sv:onlyNew", v ? "1" : "0");
  };
  const [lightbox, setLightbox] = useState(null);
  const [shareFor, setShareFor] = useState(null);
  const [burst, setBurst] = useState(null);
  const fileRef = useRef(null);

  // ---- combine clips (Select mode inside a show folder) ----
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]); // scene ids in play order (the order they were tapped)
  const [durations, setDurations] = useState({}); // scene id -> seconds | "measuring" | "missing"
  const durRef = useRef({});
  const [combineStage, setCombineStage] = useState(null); // null | "sheet" | "render"
  const [combineTheme, setCombineTheme] = useState("scene");
  const [combineTrims, setCombineTrims] = useState({}); // scene id -> { start, end } in seconds of the clip file
  const [combineFade, setCombineFade] = useState(true); // fade at each cut (false = hard cut)
  const [combinePlain, setCombinePlain] = useState(false); // true = plain video, no card frame

  // refs mirror state so async flows never read stale data
  const showsRef = useRef([]);
  const scenesRef = useRef([]);
  const pendingRef = useRef([]);

  const fire = (text, color = "#FFC700") => (onBurst ? onBurst(text, color) : setBurst({ text, k: Date.now() }));

  const commitShows = (next) => {
    showsRef.current = next;
    setShows(next);
    store.set(K_SHOWS, JSON.stringify(next));
  };
  const commitScenes = (next) => {
    scenesRef.current = next;
    setScenes(next);
  };
  const commitPending = (next) => {
    pendingRef.current = next;
    setPending(next);
    store.set(K_PENDING, JSON.stringify(next));
  };

  // ---- load (also re-runs when the app comes back to the front, e.g. after a Share-menu import) ----
  const loadAll = async (refresh = false) => {
    const [sRaw, pRaw, idx] = await Promise.all([store.get(K_SHOWS), store.get(K_PENDING), store.get(K_INDEX)]);
    const sh = parse(sRaw) || [];
    const pe = parse(pRaw) || [];
    const ids = parse(idx) || [];
    const loaded = await Promise.all(ids.map((id) => store.get(K_SCENE + id)));
    const sc = loaded.map(parse).filter(Boolean);
    if (refresh) {
      const sig = (a1, b1, c1) => `${a1.length}|${b1.map((x) => x.id).join(",")}|${c1.map((x) => x.id).join(",")}`;
      if (sig(sh, pe, sc) === sig(showsRef.current, pendingRef.current, scenesRef.current)) return;
    }
    showsRef.current = sh;
    pendingRef.current = pe;
    scenesRef.current = sc;
    setShows(sh);
    setPending(pe);
    setScenes(sc);
    setReady(true);
  };
  useEffect(() => {
    loadAll();
  }, []);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible") loadAll(true); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // ---- import ----
  // targetShowId: files picked inside a show folder go straight into that show (no inbox, no "which show?" step)
  const importFiles = async (picked, targetShowId = null) => {
    if (!picked.length) return;
    // accept="*/*" lets Android show videos, so quietly drop anything that isn't an image or a video
    const media = picked.filter((f) => isVideoFile(f) || isImageFile(f));
    const skipped = picked.length - media.length;
    if (!media.length) {
      setNotice(`Skipped ${skipped} file${skipped === 1 ? "" : "s"}: only images and videos can be imported.`);
      return;
    }
    // skip files already in the vault or inbox (matched by file name) and, if switched on, anything older than the last import
    const have = new Set([...scenesRef.current, ...pendingRef.current].map((x) => x.name).filter(Boolean));
    const seen = new Set();
    const files = [];
    let dup = 0;
    let old = 0;
    for (const f of media) {
      if (have.has(f.name) || seen.has(f.name)) { dup++; continue; }
      if (!targetShowId && onlyNewRef.current && lastImportRef.current && (f.lastModified || 0) <= lastImportRef.current) { old++; continue; }
      seen.add(f.name);
      files.push(f);
    }
    if (!files.length) {
      const why = [];
      if (dup) why.push(`${dup} already in your vault`);
      if (old) why.push(`${old} older than your last import`);
      if (skipped) why.push(`${skipped} not images or videos`);
      setNotice(`Nothing new: ${why.join(", ")}.`);
      return;
    }
    const items = [];
    let placeholders = 0;
    let clipFailures = 0;
    for (let i = 0; i < files.length; i++) {
      setBusy({ done: i, total: files.length });
      const f = files[i];
      const isVideo = isVideoFile(f);
      const itemId = uid();
      let r = null;
      try {
        r = isVideo ? await videoThumb(f) : await imageThumb(f);
      } catch (err) {
        r = null;
      }
      if (isVideo && r && r.placeholder) placeholders++;
      let hasClip = false;
      if (isVideo) {
        hasClip = await saveClipBlob(itemId, f);
        if (!hasClip) clipFailures++;
      }
      items.push({
        id: itemId,
        name: f.name,
        kind: isVideo ? "video" : "image",
        mediaType: isVideo ? "video" : "image",
        ts: f.lastModified || Date.now(),
        thumb: r ? r.thumb : null,
        hist: r ? r.hist : null,
        duration: r && r.duration ? Math.round(r.duration) : null,
        placeholder: !!(r && r.placeholder),
        hasClip,
      });
    }
    setBusy(null);
    if (targetShowId) await confirmSession({ items }, targetShowId);
    else commitPending([...pendingRef.current, ...items]);
    const newest = Math.max(0, ...items.map((i) => i.ts || 0));
    if (newest > lastImportRef.current) {
      lastImportRef.current = newest;
      setLastImport(newest);
      store.set("sv:lastImport", String(newest));
    }
    const notes = [];
    if (dup) notes.push(`Skipped ${dup} already in your vault.`);
    if (old) notes.push(`Skipped ${old} older than your last import.`);
    if (skipped) notes.push(`Skipped ${skipped} non-media file${skipped === 1 ? "" : "s"}.`);
    if (placeholders) notes.push(`${placeholders} video${placeholders === 1 ? "" : "s"} got a clip card instead of a frame.`);
    if (clipFailures) notes.push(`${clipFailures} clip${clipFailures === 1 ? "" : "s"} couldn't be stored (phone storage full?). Thumbnails were kept.`);
    setNotice(notes.join(" "));
    if (!targetShowId) fire("IMPORTED!");
  };
  const onFiles = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    await importFiles(picked);
  };
  const showFileRef = useRef(null);
  const onShowFiles = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (filter !== "all" && filter !== "none") await importFiles(picked, filter);
  };

  // ---- files shared to ToonVault from the gallery (Android Share menu) ----
  useEffect(() => {
    if (!ready || sharedHandled.current) return;
    if (!Capacitor.isNativePlatform()) return;
    sharedHandled.current = true;
    (async () => {
      let res = null;
      try {
        res = await SendIntent.checkSendIntentReceived();
      } catch (e) {
        return; // opened normally, not through Share
      }
      if (!res) return;
      const items = [res, ...(Array.isArray(res.additionalItems) ? res.additionalItems : [])].filter(
        (it) => it && it.url && !/^https?:/i.test(it.url)
      );
      if (!items.length) {
        try { SendIntent.finish(); } catch (e) { /* ignore */ }
        return;
      }
      setNotice(`Receiving ${items.length} shared file${items.length === 1 ? "" : "s"}…`);
      const files = [];
      for (const it of items) {
        try {
          const resp = await fetch(Capacitor.convertFileSrc(it.url));
          const blob = await resp.blob();
          const name = it.title || decodeURIComponent(String(it.url).split("/").pop() || "shared");
          files.push(new File([blob], name, { type: mimeFromName(name) || blob.type || "", lastModified: tsFromName(name) || Date.now() }));
        } catch (e) { /* skip this one */ }
      }
      await importFiles(files);
      for (const it of items) {
        try { await Filesystem.deleteFile({ path: it.url }); } catch (e) { /* ignore */ }
      }
      await pause(900); // let the inbox finish saving before this window closes
      try { SendIntent.finish(); } catch (e) { /* ignore */ }
    })();
  }, [ready]);

  // ---- shows ----
  const addShow = async ({ name, tmdbId = null, poster = null, media = "tv" }) => {
    const found = showsRef.current.find(
      (s) => (tmdbId && s.tmdbId === tmdbId && (s.media || "tv") === media) || norm(s.name) === norm(name)
    );
    if (found) return found;
    const sh = { id: uid(), name, tmdbId, poster, media, profile: { sum: new Array(64).fill(0), n: 0 } };
    commitShows([...showsRef.current, sh]);
    return sh;
  };

  const removeShow = async (id) => {
    const sh = showsRef.current.find((s) => s.id === id);
    if (!sh) return;
    if (!window.confirm(`Remove ${sh.name}? Its scenes stay in the vault as Unsorted.`)) return;
    const changed = [];
    const upd = scenesRef.current.map((s) => {
      if (s.showId !== id) return s;
      const n = { ...s, showId: null };
      changed.push(n);
      return n;
    });
    for (const n of changed) await store.set(K_SCENE + n.id, JSON.stringify(n));
    commitScenes(upd);
    commitShows(showsRef.current.filter((s) => s.id !== id));
    setFilter("all");
  };

  // ---- confirm & learn ----
  const confirmSession = async (session, showId) => {
    const made = [];
    for (const it of session.items) {
      const sc = { id: it.id, showId, kind: it.kind, mediaType: it.mediaType || it.kind, name: it.name, ts: it.ts, thumb: it.thumb, duration: it.duration || null, placeholder: !!it.placeholder, hasClip: !!it.hasClip, mood: null };
      const ok = await store.set(K_SCENE + sc.id, JSON.stringify(sc));
      if (!ok) {
        for (const m of made) await store.del(K_SCENE + m.id);
        fire("STORAGE FULL!");
        return;
      }
      made.push(sc);
    }
    const nextScenes = [...made, ...scenesRef.current];
    const okIdx = await store.set(K_INDEX, JSON.stringify(nextScenes.map((s) => s.id)));
    if (!okIdx) {
      for (const m of made) await store.del(K_SCENE + m.id);
      fire("STORAGE FULL!");
      return;
    }
    commitScenes(nextScenes);

    // learn this show's color profile
    commitShows(
      showsRef.current.map((sh) => {
        if (sh.id !== showId) return sh;
        const sum = [...sh.profile.sum];
        let n = sh.profile.n;
        session.items.forEach((it) => {
          if (it.hist) {
            it.hist.forEach((v, i) => (sum[i] += v));
            n++;
          }
        });
        return { ...sh, profile: { sum, n } };
      })
    );

    const gone = new Set(session.items.map((i) => i.id));
    commitPending(pendingRef.current.filter((i) => !gone.has(i.id)));
    setModal(null);
    fire("SAVED!");
  };

  const discardSession = (session) => {
    if (!window.confirm(`Discard ${session.items.length} capture(s)?`)) return;
    session.items.forEach((i) => { if (i.kind === "video") deleteClipBlob(i.id); });
    const gone = new Set(session.items.map((i) => i.id));
    commitPending(pendingRef.current.filter((i) => !gone.has(i.id)));
  };
  const openMoodEditor = (sc = null) => {
    setMoodEditorSceneId(sc ? sc.id : null);
    setMoodEditor(true);
  };

  // One-off mood: saved on the scene only, not added to the reusable mood list.
  const addOneOffMood = async (sceneId, m) => {
    const sc = scenesRef.current.find((x) => x.id === sceneId);
    if (!sc) return;
    const id = "oneoff:" + Date.now().toString(36);
    const n = { ...sc, mood: id, moodIcon: m.icon, moodLabel: m.label || "", moodColor: m.color };
    commitScenes(scenesRef.current.map((x) => (x.id === sceneId ? n : x)));
    await store.set(K_SCENE + sc.id, JSON.stringify(n));
  };


  // ---- scenes ----
  const setMood = async (sc, moodId) => {
    const n = { ...sc, mood: sc.mood === moodId ? null : moodId, moodIcon: undefined, moodLabel: undefined, moodColor: undefined };
    commitScenes(scenesRef.current.map((s) => (s.id === sc.id ? n : s)));
    await store.set(K_SCENE + sc.id, JSON.stringify(n));
  };

  const setNote = async (sc, note) => {
    const n = { ...sc, note: String(note || "").slice(0, MAX_COMMENT) };
    commitScenes(scenesRef.current.map((s) => (s.id === sc.id ? n : s)));
    await store.set(K_SCENE + sc.id, JSON.stringify(n));
  };

  const setEpisode = async (sc, episode) => {
    const n = { ...sc, episode: episode || "" };
    commitScenes(scenesRef.current.map((s) => (s.id === sc.id ? n : s)));
    await store.set(K_SCENE + sc.id, JSON.stringify(n));
  };

  const addCustomMood = async (m) => {
    await saveCustomMoods([...MOODS.filter((x) => x.custom), m]);
    setMoodsVer((v) => v + 1);
  };
  const removeCustomMood = async (id) => {
    const affected = scenesRef.current.filter((sc) => sc.mood === id);
    if (affected.length) {
      const next = scenesRef.current.map((sc) => (sc.mood === id ? { ...sc, mood: null } : sc));
      commitScenes(next);
      await Promise.all(affected.map((sc) => store.set(K_SCENE + sc.id, JSON.stringify({ ...sc, mood: null }))));
    }
    if (moodFilter === id) setMoodFilter(null);
    await saveCustomMoods(MOODS.filter((x) => x.custom && x.id !== id));
    setMoodsVer((v) => v + 1);
  };

  const deleteScene = async (sc) => {
    if (!window.confirm("Delete this scene?")) return;
    await store.del(K_SCENE + sc.id);
    if (sc.mediaType === "video" || sc.kind === "video") await deleteClipBlob(sc.id);
    const next = scenesRef.current.filter((s) => s.id !== sc.id);
    commitScenes(next);
    await store.set(K_INDEX, JSON.stringify(next.map((s) => s.id)));
  };

  // ---- combine clips: pick 2-8 items, read their lengths, plan the order ----
  const resetSelect = () => {
    setSelecting(false);
    setSelected([]);
    setCombineTrims({});
  };
  const toggleSelect = (sc) => {
    if (sc.combined) {
      setNotice("Combined clips can't be combined again. Pick the original clips.");
      return;
    }
    if (selected.includes(sc.id)) {
      setSelected(selected.filter((id) => id !== sc.id));
      setNotice("");
      return;
    }
    if (selected.length >= COMBINE_MAX) {
      setNotice(`You can combine up to ${COMBINE_MAX} clips at a time.`);
      return;
    }
    setSelected([...selected, sc.id]);
    setNotice("");
  };
  useEffect(() => {
    if (!selecting) return undefined;
    let alive = true;
    (async () => {
      for (const id of selected) {
        if (id in durRef.current) continue;
        const sc = scenesRef.current.find((x) => x.id === id);
        if (!sc) continue;
        durRef.current[id] = "measuring";
        setDurations({ ...durRef.current });
        let d;
        if (isVideoScene(sc)) {
          const b = await getClipBlob(id);
          if (!b) d = "missing";
          else {
            d = await measureBlobDuration(b);
            if (!d) d = typeof sc.duration === "number" && sc.duration > 0 ? sc.duration : "missing";
          }
        } else {
          d = STILL_SECONDS;
        }
        if (!alive) return;
        durRef.current[id] = d;
        setDurations({ ...durRef.current });
      }
    })();
    return () => { alive = false; };
  }, [selecting, selected]);
  const combineEntries = useMemo(
    () =>
      selected
        .map((id) => {
          const sc = scenes.find((x) => x.id === id);
          if (!sc) return null;
          const kind = isVideoScene(sc) ? "video" : "image";
          return { scene: sc, kind, dur: durations[id] !== undefined ? durations[id] : kind === "image" ? STILL_SECONDS : null };
        })
        .filter(Boolean),
    [selected, scenes, durations]
  );
  const combinePlan = useMemo(
    () =>
      planCombine(
        combineEntries.map((e) => ({
          id: e.scene.id,
          kind: e.kind,
          duration: e.dur,
          trim: combineTrims[e.scene.id] || undefined,
        }))
      ),
    [combineEntries, combineTrims]
  );
  const startCombine = async () => {
    if (!combinePlan.ok) return;
    try {
      const t = await store.get("sv:theme2");
      setCombineTheme(t && SHARE_THEMES.some((x) => x.id === t) ? t : "scene");
    } catch (e) {
      setCombineTheme("scene");
    }
    setCombineStage("render");
  };
  // Saves the rendered video into the current show folder as a new Vault clip.
  const saveCombinedClip = async (res) => {
    const first = combineEntries[0] ? combineEntries[0].scene : null;
    const folder = filter !== "all" && filter !== "none" ? filter : null;
    const id = uid();
    if (!(await saveClipBlob(id, res.blob))) return false;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    const sc = {
      id,
      showId: folder,
      kind: "video",
      mediaType: "video",
      name: `combined-${stamp}${res.ext || ".mp4"}`,
      ts: Date.now(),
      thumb: first ? first.thumb : null,
      hist: null,
      duration: Math.round(res.seconds || 0),
      placeholder: false,
      hasClip: true,
      mood: null,
      combined: true,
    };
    const ok = await store.set(K_SCENE + id, JSON.stringify(sc));
    if (!ok) {
      await deleteClipBlob(id);
      return false;
    }
    const next = [sc, ...scenesRef.current];
    const okIdx = await store.set(K_INDEX, JSON.stringify(next.map((s) => s.id)));
    if (!okIdx) {
      await store.del(K_SCENE + id);
      await deleteClipBlob(id);
      return false;
    }
    commitScenes(next);
    return true;
  };

  // ---- derived ----
  const sessions = useMemo(() => clusterSessions(pending), [pending]);
  const predictions = useMemo(
    () => sessions.map((s) => ({ s, pred: predict(s, shows, scenes) })),
    [sessions, shows, scenes]
  );
  const showById = (id) => shows.find((s) => s.id === id);
  const counts = useMemo(() => {
    const m = {};
    scenes.forEach((s) => {
      if (s.showId) m[s.showId] = (m[s.showId] || 0) + 1;
    });
    return m;
  }, [scenes]);
  const visible = useMemo(
    () =>
      [...scenes]
        .filter((s) => filter === "all" || s.showId === filter)
        .sort((a, b) => b.ts - a.ts),
    [scenes, filter]
  );

  // ---- clips whose video file is missing (e.g. after a reinstall) + bulk restore ----
  const [missingIds, setMissingIds] = useState([]);
  const [restoring, setRestoring] = useState(false);
  const restoreRef = useRef(null);
  const scanMissing = async (list) => {
    const out = [];
    for (const sc of list) {
      if (isVideoScene(sc)) {
        const b = await getClipBlob(sc.id);
        if (!b) out.push(sc.id);
      }
    }
    setMissingIds(out);
  };
  useEffect(() => {
    if (ready && !lightbox && !viewerId) scanMissing(scenesRef.current);
  }, [ready, lightbox, viewerId]);

  const restoreClips = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setRestoring(true);
    const free = new Map(scenesRef.current.filter((sc) => missingIds.includes(sc.id)).map((sc) => [sc.id, sc]));
    let done = 0;
    const rest = [];
    for (const f of files) {
      const named = [...free.values()].filter((sc) => sc.name && sc.name === f.name);
      let hit = named.length === 1 ? named[0] : null;
      if (!hit && named.length > 1) {
        const d = await videoDuration(f);
        const close = d ? named.filter((sc) => sc.duration && Math.abs(sc.duration - d) < 0.7) : [];
        if (close.length === 1) hit = close[0];
      }
      if (hit) {
        if (await saveClipBlob(hit.id, f)) { free.delete(hit.id); done++; }
      } else {
        rest.push(f);
      }
    }
    // files whose names changed: match by length when exactly one scene fits
    for (const f of rest) {
      const d = await videoDuration(f);
      if (!d) continue;
      const cands = [...free.values()].filter((sc) => sc.duration && Math.abs(sc.duration - d) < 0.7);
      if (cands.length === 1 && (await saveClipBlob(cands[0].id, f))) { free.delete(cands[0].id); done++; }
    }
    setMissingIds([...free.keys()]);
    setRestoring(false);
    fire(done ? `RESTORED ${done}!` : "NO MATCHES");
  };

  const matchMood = (sc) => !moodFilter || sc.mood === moodFilter;
  const openViewer = (sc) => setViewerId(sc.id);

  // ---- two levels: show folders (filter "all") and inside one show (filter = show id, or "none" for unsorted) ----
  const inShow = filter !== "all" && (filter === "none" || !!showById(filter));
  useEffect(() => {
    if (ready && filter !== "all" && !inShow) setFilter("all");
  }, [ready, filter, inShow]);
  useBackLayer(inShow, () => setFilter("all"));
  useBackLayer(selecting, resetSelect); // back leaves Select mode first
  useEffect(() => {
    if (!inShow) { setSelecting(false); setSelected([]); }
  }, [inShow]);
  useEffect(() => { setSeasonFilter("all"); }, [filter]);
  const openFolder = (id) => {
    resetSelect();
    setFilter(id);
    setSeasonFilter("all");
    setMoodFilter(null);
    window.scrollTo && window.scrollTo(0, 0);
  };
  // seasons used inside a show: S1, S2, ... and the scenes with no season tag (null)
  const seasonOf = (sc) => { const p = parseEpisodeTag(sc.episode); return p ? p.s : null; };
  const seasonGroups = useMemo(() => {
    if (!inShow) return [];
    const map = new Map();
    visible.forEach((sc) => {
      const s = seasonOf(sc);
      if (!map.has(s)) map.set(s, []);
      map.get(s).push(sc);
    });
    const keys = [...map.keys()].sort((a, b) => (a === null ? 1 : b === null ? -1 : a - b));
    return keys.map((s) => ({ s, scenes: map.get(s) }));
  }, [visible, inShow]);
  const multiSeason = seasonGroups.length > 1;
  const activeSeason = seasonFilter === "all" || seasonGroups.some((g) => (g.s === null ? "none" : g.s) === seasonFilter) ? seasonFilter : "all";
  const seasonScenes = activeSeason === "all" ? visible : visible.filter((sc) => (activeSeason === "none" ? seasonOf(sc) === null : seasonOf(sc) === activeSeason));
  const shownCards = seasonScenes.filter(matchMood);
  const [genre, setGenre] = useState("ALL"); // ALL | COMEDY | ACTION | FANTASY | RECENT
  const [metaByShow, setMetaByShow] = useState({}); // showId -> TMDb meta (genres) once known
  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    (async () => {
      for (const sh of showsRef.current) {
        if (!sh.tmdbId || sh.media === "movie") continue;
        const m = await getShowMeta(tmdbKey, sh);
        if (!alive) return;
        if (m) setMetaByShow((p) => (p[sh.id] ? p : { ...p, [sh.id]: m }));
      }
    })();
    return () => { alive = false; };
  }, [ready, shows.length, tmdbKey]);

  // episode titles for the card bars inside a show ("S2 · E6 · My Mom")
  const [titlesVer, setTitlesVer] = useState(0);
  useEffect(() => {
    const sh = inShow && filter !== "none" ? showById(filter) : null;
    if (!sh || !sh.tmdbId) return undefined;
    const seasonsUsed = new Set();
    scenes.forEach((sc) => {
      if (sc.showId !== sh.id) return;
      const p = parseEpisodeTag(sc.episode);
      if (p) seasonsUsed.add(p.s);
    });
    if (!seasonsUsed.size) return undefined;
    let alive = true;
    ensureSeasonTitles(tmdbKey, sh, [...seasonsUsed]).then((changed) => { if (alive && changed) setTitlesVer((v) => v + 1); });
    return () => { alive = false; };
  }, [inShow, filter, scenes, tmdbKey]);
  const renderCards = (list) => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, paddingBottom: 96 }}>
      {list.map((sc) => (
        <SceneCard
          key={sc.id}
          scene={sc}
          show={showById(sc.showId)}
          label={epLabel(sc, showById(sc.showId))}
          onOpen={() => openViewer(sc)}
          selecting={selecting}
          selected={selected.includes(sc.id)}
          onToggle={() => toggleSelect(sc)}
        />
      ))}
    </div>
  );
  const epLabel = (sc, sh) => {
    const p = parseEpisodeTag(sc.episode);
    if (p) {
      const t = sh && sh.tmdbId ? episodeTitle(sh.tmdbId, p.s, p.e) : "";
      return t ? `${fmtEpisodeTag(p.s, p.e)} · ${t}` : fmtEpisodeTag(p.s, p.e);
    }
    return sc.episode ? sc.episode : "No episode tag";
  };

  if (!ready) {
    return (
      <div style={{ fontFamily: F.display, fontSize: 24, padding: 24, color: C.ink }}>LOADING VAULT…</div>
    );
  }

  const nothingYet = !shows.length && !scenes.length && !pending.length;

  // ---- Level 1 data: one folder per show, newest activity first, filtered by the genre pill ----
  const lastTsByShow = {};
  scenes.forEach((sc) => {
    const k = sc.showId || "none";
    if ((sc.ts || 0) > (lastTsByShow[k] || 0)) lastTsByShow[k] = sc.ts || 0;
  });
  const unsortedCount = scenes.filter((sc) => !sc.showId).length;
  const THIRTY_DAYS = 30 * 24 * 3600 * 1000;
  const isRecent = (k) => !!lastTsByShow[k] && Date.now() - lastTsByShow[k] < THIRTY_DAYS;
  let folderShows = [...shows].sort((a, b) => (lastTsByShow[b.id] || 0) - (lastTsByShow[a.id] || 0));
  if (genre === "RECENT") folderShows = folderShows.filter((sh) => isRecent(sh.id));
  else if (genre !== "ALL") folderShows = folderShows.filter((sh) => metaByShow[sh.id] && genreBuckets(metaByShow[sh.id].genres).has(genre));
  const showUnsortedFolder = unsortedCount > 0 && (genre === "ALL" || (genre === "RECENT" && isRecent("none")));
  const bannerShow = inShow && filter !== "none" ? showById(filter) : null;
  const bannerCount = filter === "none" ? unsortedCount : bannerShow ? counts[bannerShow.id] || 0 : 0;
  const bannerGenre = bannerShow && metaByShow[bannerShow.id] && metaByShow[bannerShow.id].genres[0] ? metaByShow[bannerShow.id].genres[0] : bannerShow ? "Show" : "No show";

  return (
    <div className="sv-root" style={{ padding: 14, boxSizing: "border-box", maxWidth: "100vw", color: C.ink, fontFamily: F.body }}>
      <style>{`
        .sv-root { overflow-x: hidden; overflow-x: clip; }
        .sv-btn:active { transform: translate(3px,3px); box-shadow: 1px 1px 0 ${C.shadow} !important; }
        .sv-shelf::-webkit-scrollbar { display: none; }
        .sv-pop { animation: svpop .35s cubic-bezier(.2,1.6,.4,1); }
        @keyframes svpop { from { transform: rotate(-6deg) scale(.3); opacity: 0; } to { transform: rotate(-6deg) scale(1); opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .sv-pop { animation: none; } }
      `}</style>

      <input ref={fileRef} type="file" accept="*/*" multiple onChange={onFiles} style={{ display: "none" }} />
      <input ref={showFileRef} type="file" accept="*/*" multiple onChange={onShowFiles} style={{ display: "none" }} />
      <input ref={restoreRef} type="file" accept="video/*" multiple onChange={restoreClips} style={{ display: "none" }} />
      {!inShow && (
        <>
        <SceneHeader
          nothingYet={nothingYet}
          total={scenes.length}
          onlyNew={onlyNew}
          lastImport={lastImport}
          onToggleNew={() => setOnlyNew(!onlyNew)}
          onWrapped={() => setWrappedOpen(true)}
          missing={missingIds.length}
          restoring={restoring}
          onRestore={() => restoreRef.current && restoreRef.current.click()}
          busy={busy}
          onImport={() => fileRef.current && fileRef.current.click()}
        />
        {onlyNew && (
          <div style={{ fontFamily: F.mono, fontSize: 11, margin: "-4px 0 10px" }}>🕒 only files newer than {lastImport ? fmtDate(lastImport) : "your last import"}</div>
        )}

        </>
      )}
      {inShow && (
        <ShowBanner
          title={bannerShow ? bannerShow.name : "Unsorted"}
          sub={`${bannerGenre} · ${bannerCount} ${bannerCount === 1 ? "item" : "items"}`}
          count={bannerCount}
          onBack={() => setFilter("all")}
          onRemove={bannerShow ? () => removeShow(bannerShow.id) : null}
        />
      )}
      {inShow && (
        <div style={{ display: "flex", gap: 10, alignItems: "stretch", margin: "0 0 12px" }}>
          {bannerShow && (
            <button
              className="sv-btn"
              disabled={!!busy || selecting}
              onClick={() => showFileRef.current && showFileRef.current.click()}
              aria-label={`Upload screenshots and clips straight into ${bannerShow.name}`}
              style={{ flex: 2, minWidth: 0, minHeight: 46, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: "6px 12px", border: nbBorder, borderRadius: 2, background: NB.yellow, color: NB.onYellow, boxShadow: nbShadow(3), fontFamily: F.display, fontSize: 16, letterSpacing: 0.3, textTransform: "uppercase", cursor: "pointer", opacity: busy || selecting ? 0.6 : 1 }}
            >
              <span style={{ fontSize: 20, lineHeight: 1 }}>{busy ? "⏳" : "📥"}</span>
              <span style={{ overflowWrap: "anywhere" }}>{busy ? `Saving ${Math.min(busy.done + 1, busy.total)} of ${busy.total}…` : `Upload to ${bannerShow.name}`}</span>
            </button>
          )}
          <button
            className="sv-btn"
            onClick={() => {
              if (selecting) { resetSelect(); return; }
              durRef.current = {};
              setDurations({});
              setSelected([]);
              setNotice("");
              setSelecting(true);
            }}
            aria-pressed={selecting}
            aria-label={selecting ? "Stop selecting clips" : "Select clips to combine"}
            style={{ flex: bannerShow ? "0 0 auto" : 1, minHeight: 46, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "6px 14px", border: nbBorder, borderRadius: 2, background: selecting ? NB.dark : NB.paper, color: selecting ? "#ffffff" : NB.ink, boxShadow: nbShadow(3), fontFamily: F.display, fontSize: 16, letterSpacing: 0.3, cursor: "pointer", whiteSpace: "nowrap" }}
          >
            ✂️ {selecting ? "DONE" : "SELECT"}
          </button>
        </div>
      )}
      {inShow && selecting && (
        <div style={{ fontFamily: F.mono, fontSize: 11, lineHeight: 1.5, margin: "0 0 10px", padding: "8px 10px", border: nbBorder, background: NB.dark, color: "#ffffff" }}>
          Tap 2 to {COMBINE_MAX} clips or screenshots. They combine in the order you tap them. Each clip keeps its own card text: title, episode, comment and mood.
        </div>
      )}

      {notice && !busy && (
        <div style={{ fontFamily: F.mono, fontSize: 12, margin: "0 0 12px" }}>{notice}</div>
      )}

      {/* ---- Detected sessions ---- */}
      {!inShow && predictions.map(({ s, pred }) => {
        const show = pred ? showById(pred.showId) : null;
        return (
          <SessionCard
            key={s.id}
            session={s}
            pred={pred}
            show={show}
            onConfirm={() => pred && confirmSession(s, pred.showId)}
            onSwitch={() => setModal({ type: "switch", session: s })}
            onDiscard={() => discardSession(s)}
          />
        );
      })}

      {/* ---- Vault grid ---- */}
      {nothingYet ? (
        <div style={{ background: C.paper, border: BORDER, boxShadow: SHADOW, padding: 16 }}>
          <div style={{ fontFamily: F.display, fontSize: 26, letterSpacing: 1 }}>THE VAULT IS EMPTY</div>
          <div style={{ fontFamily: F.body, fontSize: 14, marginTop: 8, lineHeight: 1.5 }}>
            Add a show you're watching, then import your screenshots and screen recordings. Captures taken within 30 minutes of each other land in one watch session.
          </div>
        </div>
      ) : (
        inShow ? (
        <>
          {!selecting && multiSeason && <SeasonPills groups={seasonGroups} active={activeSeason} onPick={setSeasonFilter} />}
          {!selecting && <MoodStrip scenes={seasonScenes} active={moodFilter} onPick={(id) => setMoodFilter((p) => (p === id ? null : id))} onOpenPicker={() => setMoodPickerOpen(true)} />}
          {seasonScenes.length === 0 ? (
            <div style={{ fontFamily: F.mono, fontSize: 13, padding: "8px 0" }}>
              {activeSeason !== "all"
                ? "No scenes in this season yet."
                : "Nothing saved in this show yet. Tap UPLOAD above to add screenshots and clips straight to it."}
            </div>
          ) : shownCards.length === 0 ? (
            <div style={{ fontFamily: F.mono, fontSize: 13, padding: "8px 0" }}>No scenes with that mood yet.</div>
          ) : activeSeason === "all" && multiSeason ? (
            seasonGroups.map((g) => {
              const list = g.scenes.filter(matchMood);
              if (!list.length) return null;
              return (
                <div key={g.s === null ? "none" : g.s}>
                  <SeasonHeader label={g.s === null ? "NO SEASON" : `SEASON ${g.s}`} count={g.scenes.length} />
                  {renderCards(list)}
                </div>
              );
            })
          ) : (
            renderCards(shownCards)
          )}
        </>
        ) : (
          <>
            <GenrePills active={genre} onPick={setGenre} counts={{ all: scenes.length }} />
            {genre !== "ALL" && genre !== "RECENT" && Object.keys(metaByShow).length === 0 && (
              <div style={{ fontFamily: F.mono, fontSize: 12, padding: "2px 0 10px" }}>Genres come from TMDb. They load once you're online with your TMDb key set.</div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14, paddingBottom: 96 }}>
              {showUnsortedFolder && <FolderCard title="Unsorted" count={unsortedCount} show={null} onOpen={() => openFolder("none")} />}
              {folderShows.map((sh) => (
                <FolderCard key={sh.id} title={shortTitle(sh)} count={counts[sh.id] || 0} show={sh} onOpen={() => openFolder(sh.id)} />
              ))}
              {genre === "ALL" && <AddFolderCard onClick={() => setModal({ type: "add" })} />}
            </div>
            {folderShows.length === 0 && !showUnsortedFolder && genre !== "ALL" && (
              <div style={{ fontFamily: F.mono, fontSize: 13, padding: "8px 0" }}>{genre === "RECENT" ? "Nothing saved in the last 30 days." : `No ${genre.toLowerCase()} shows yet.`}</div>
            )}
          </>
        )
      )}

      {/* ---- Modals ---- */}
      {modal && modal.type === "add" && (
        <AddShowSheet
          tmdbKey={tmdbKey}
          onSaveKey={setTmdbKey}
          owned={shows}
          onClose={() => setModal(null)}
          onPickMany={async (list) => {
            let last = null;
            for (const d of list) last = await addShow({ name: d.name, tmdbId: d.tmdbId, poster: d.poster, media: d.media });
            setFilter(list.length === 1 && last ? last.id : "all");
            setModal(null);
            fire(`ADDED ${list.length}!`);
          }}
        />
      )}
      {modal && modal.type === "switch" && (
        <SwitchShowSheet
          shows={shows}
          onClose={() => setModal(null)}
          onChoose={(id) => confirmSession(modal.session, id)}
          onSearchNew={() => setModal({ type: "switch-add", session: modal.session })}
        />
      )}
      {modal && modal.type === "switch-add" && (
        <AddShowSheet
          title="WHICH SHOW?"
          tmdbKey={tmdbKey}
          onSaveKey={setTmdbKey}
          onClose={() => setModal(null)}
          onPick={async (data) => {
            const sh = await addShow(data);
            await confirmSession(modal.session, sh.id);
          }}
        />
      )}

      {viewerId && (
        <Viewer
          scenes={shownCards}
          startId={viewerId}
          showById={showById}
          onClose={() => setViewerId(null)}
          onMood={(sc, m) => setMood(sc, m)}
          onEpisodeOpen={(sc) => setEpForId(sc.id)}
          onNoteOpen={(sc) => setNoteForId(sc.id)}
          onAddMood={(sc) => openMoodEditor(sc)}
          onShare={(sc) => setShareFor(sc)}
          onDelete={(sc) => deleteScene(sc)}
        />
      )}
      {moodPickerOpen && (
        <MoodPicker
          scenes={visible}
          active={moodFilter}
          onPick={(id) => { setMoodFilter((p) => (p === id ? null : id)); setMoodPickerOpen(false); }}
          onClear={() => { setMoodFilter(null); setMoodPickerOpen(false); }}
          onNew={() => { setMoodPickerOpen(false); openMoodEditor(null); }}
          onClose={() => setMoodPickerOpen(false)}
        />
      )}
      {moodEditor && (
        <MoodEditor
          applyTo={moodEditorSceneId ? scenes.find((x) => x.id === moodEditorSceneId) || null : null}
          onAdd={addCustomMood}
          onAddOnce={(m) => addOneOffMood(moodEditorSceneId, m)}
          onRemove={removeCustomMood}
          onClose={() => { setMoodEditor(false); setMoodEditorSceneId(null); }}
        />
      )}
      {epForId && scenes.find((x) => x.id === epForId) && (
        <EpisodePicker
          scene={scenes.find((x) => x.id === epForId)}
          show={showById(scenes.find((x) => x.id === epForId).showId)}
          tmdbKey={tmdbKey}
          onSave={(v) => { setEpisode(scenes.find((x) => x.id === epForId), v); setEpForId(null); }}
          onClose={() => setEpForId(null)}
        />
      )}
      {noteForId && scenes.find((x) => x.id === noteForId) && (
        <CommentEditor
          scene={scenes.find((x) => x.id === noteForId)}
          onSave={(t) => { setNote(scenes.find((x) => x.id === noteForId), t); setNoteForId(null); }}
          onClose={() => setNoteForId(null)}
        />
      )}
      {wrappedOpen && <WrappedModal scenes={scenes} shows={shows} onClose={() => setWrappedOpen(false)} />}
      {lightbox && <Lightbox scene={lightbox} show={showById(lightbox.showId)} onClose={() => setLightbox(null)} />}
      {shareFor && (
        <ShareModal
          scene={scenes.find((x) => x.id === shareFor.id) || shareFor}
          show={showById(shareFor.showId)}
          onClose={() => setShareFor(null)}
          onMood={(m) => setMood(scenes.find((x) => x.id === shareFor.id) || shareFor, m)}
          onNote={(t) => setNote(scenes.find((x) => x.id === shareFor.id) || shareFor, t)}
          onAddMood={() => openMoodEditor(scenes.find((x) => x.id === shareFor.id) || shareFor)}
        />
      )}

      {selecting && inShow && (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 820, padding: "10px 14px calc(12px + env(safe-area-inset-bottom, 0px))", background: NB.dark, borderTop: "4px solid #000000", display: "flex", justifyContent: "center", boxSizing: "border-box" }}>
          <div style={{ width: "min(520px, 100%)", display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0, color: "#ffffff", fontFamily: F.mono }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                {selected.length} selected{combinePlan.total > 0 ? ` · ${fmtDuration(Math.round(combinePlan.total)) || `${Math.round(combinePlan.total)}s`}` : ""}
              </div>
              <div style={{ fontSize: 10, opacity: 0.85, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {!combinePlan.ok ? combinePlan.errors[0] : `Limit ${fmtDuration(COMBINE_MAX_SECONDS)} per combined video.`}
              </div>
            </div>
            <button className="sv-btn" onClick={resetSelect} style={{ ...btn(), fontSize: 15, flex: "0 0 auto" }}>CANCEL</button>
            <button className="sv-btn" onClick={() => setCombineStage("sheet")} disabled={!combinePlan.ok} style={{ ...btn(C.yellow), fontSize: 15, flex: "0 0 auto", opacity: combinePlan.ok ? 1 : 0.45 }}>COMBINE</button>
          </div>
        </div>
      )}
      {combineStage === "sheet" && (
        <CombineSheet
          entries={combineEntries}
          showTitle={(() => { const s = combineEntries[0] && combineEntries[0].scene.showId ? showById(combineEntries[0].scene.showId) : null; return s ? s.name : "ToonVault"; })()}
          plan={combinePlan}
          trims={combineTrims}
          fade={combineFade}
          plain={combinePlain}
          onTrim={(id, tr) => setCombineTrims((m) => ({ ...m, [id]: tr }))}
          onFade={setCombineFade}
          onPlain={setCombinePlain}
          onClose={() => setCombineStage(null)}
          onMove={(from, to) => setSelected(moveItem(selected, from, to))}
          onRemove={(id) => setSelected(selected.filter((x) => x !== id))}
          onStart={startCombine}
        />
      )}
      {combineStage === "render" && (
        <CombineRender
          plan={combinePlan}
          entries={combineEntries}
          showLookup={showById}
          theme={combineTheme}
          fade={combineFade}
          plain={combinePlain}
          onClose={() => { setCombineStage(null); resetSelect(); }}
          onSave={saveCombinedClip}
        />
      )}

      <Burst burst={burst} onDone={() => setBurst(null)} />
    </div>
  );
}

// Round emoji button. active = filled with `ring`; toggle = acts like a switch; dashed = "add" style.
function Bubble({ icon, label, onClick, active = false, toggle = false, ring, size = 44, badge = null, dashed = false, dim = false, dark = false, disabled = false, style }) {
  const edge = dark ? "#FAF9F5" : C.ink;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={toggle ? active : undefined}
      title={label}
      style={{
        position: "relative",
        width: size,
        height: size,
        flex: "0 0 auto",
        borderRadius: "50%",
        padding: 0,
        lineHeight: 1,
        fontSize: Math.round(size * 0.5),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: disabled ? "default" : "pointer",
        border: dashed ? `2px dashed ${edge}` : active ? `2px solid ${edge}` : "2px solid transparent",
        background: dashed ? "transparent" : active ? ring || C.yellow : dark ? "rgba(255,255,255,0.13)" : `color-mix(in srgb, ${C.ink} 9%, ${C.paper})`,
        color: active ? "#14140f" : edge,
        boxShadow: active && !dark ? `0 3px 0 ${C.shadow}` : "none",
        opacity: dim ? 0.4 : disabled ? 0.65 : 1,
        transition: "opacity .12s ease, transform .12s ease",
        ...style,
      }}
    >
      <span style={{ display: "block", transform: active ? "scale(1.08)" : "none" }}>{icon}</span>
      {badge !== null && badge !== undefined && badge !== false && (
        <span style={{ position: "absolute", right: -4, top: -4, minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: C.ink, color: C.paper, fontFamily: F.mono, fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>{badge}</span>
      )}
    </button>
  );
}

function ShelfTile({ selected, onClick, label, sub, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        flex: "0 0 auto",
        scrollSnapAlign: "start",
        width: 90,
        background: "none",
        border: "none",
        padding: 0,
        cursor: "pointer",
        textAlign: "left",
        color: C.ink,
      }}
    >
      <div
        style={{
          border: BORDER,
          boxShadow: selected ? "5px 5px 0 " + C.magenta : "3px 3px 0 " + C.shadow,
          lineHeight: 0,
          width: 84,
          borderRadius: 16,
          overflow: "hidden",
          transform: selected ? "translate(-2px,-2px)" : "none",
        }}
      >
        {children}
      </div>
      <div
        style={{
          fontFamily: F.body,
          fontWeight: 800,
          fontSize: 12,
          marginTop: 8,
          background: selected ? C.ink : "transparent",
          color: selected ? C.paper : C.ink,
          padding: "1px 3px",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </div>
      <div style={{ fontFamily: F.mono, fontSize: 10 }}>{sub}</div>
    </button>
  );
}
