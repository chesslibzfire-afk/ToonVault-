import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { storage } from "./storage";
import { searchTV, posterUrl } from "./tmdb";
import { SCENE_MOODS as MOODS } from "./vaultData";
import { saveClipBlob, getClipBlob, deleteClipBlob } from "./videoStore";
import { shareFile, drawStoryCard } from "./shareTools2";
import { renderFramedStoryVideo } from "./storyVideo2";
import { APP_NAME, APP_BY, loadBrandLogo, drawBrandLogo } from "./brand";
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

const btn = (bg = C.paper) => ({
  fontFamily: F.display,
  letterSpacing: 1,
  fontSize: 18,
  background: bg,
  color: bg === C.paper ? C.ink : "var(--on-accent)",
  border: BORDER,
  boxShadow: "4px 4px 0 " + C.shadow,
  padding: "8px 14px",
  cursor: "pointer",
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

function Sheet({ title, onClose, children }) {
  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20,20,15,0.55)",
        zIndex: 900,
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
          borderTop: BORDER,
          padding: 16,
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontFamily: F.display, fontSize: 28, letterSpacing: 1 }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ ...btn(), padding: "2px 10px", fontSize: 20 }}>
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
  border: BORDER,
  background: "#fff",
  color: C.ink,
  borderRadius: 0,
};

function AddShowSheet({ tmdbKey, onSaveKey, onPick, onClose, title = "ADD SHOW" }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [custom, setCustom] = useState("");

  const search = async () => {
    if (!q.trim() || !tmdbKey) return;
    setLoading(true);
    setErr("");
    try {
      setResults((await searchTV(tmdbKey, q.trim())).slice(0, 12));
    } catch (e) {
      setErr(e.message || "Search failed.");
      setResults(null);
    }
    setLoading(false);
  };

  return (
    <Sheet title={title} onClose={onClose}>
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
              placeholder="Search cartoons…"
            />
            <button className="sv-btn" style={btn(C.cyan)} onClick={search}>
              GO
            </button>
          </div>
          {loading && <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 10 }}>Searching…</div>}
          {err && <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 10, color: C.magenta }}>{err}</div>}
          {results && results.length === 0 && (
            <div style={{ fontFamily: F.mono, fontSize: 12, marginTop: 10 }}>No shows found. Try another title.</div>
          )}
          {results && results.length > 0 && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 12,
                marginTop: 14,
              }}
            >
              {results.map((r) => (
                <button
                  key={r.id}
                  onClick={() => onPick({ name: r.name, tmdbId: r.id, poster: posterUrl(r.poster_path) })}
                  style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer" }}
                >
                  <div style={{ border: BORDER, boxShadow: "3px 3px 0 " + C.shadow, lineHeight: 0 }}>
                    <Poster show={{ name: r.name, poster: posterUrl(r.poster_path) }} w="100%" h={130} />
                  </div>
                  <div style={{ fontFamily: F.body, fontWeight: 700, fontSize: 12, marginTop: 6, color: C.ink }}>
                    {r.name}
                  </div>
                  <div style={{ fontFamily: F.mono, fontSize: 10, color: C.ink }}>
                    {(r.first_air_date || "").slice(0, 4)}
                  </div>
                </button>
              ))}
            </div>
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
            onClick={() => custom.trim() && onPick({ name: custom.trim(), tmdbId: null, poster: null })}
          >
            ADD
          </button>
        </div>
      </div>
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

function SceneCard({ scene, show, onMood, onShare, onDelete, onOpen, onEpisode }) {
  const mood = MOODS.find((m) => m.id === scene.mood);
  const [editingEp, setEditingEp] = useState(false);
  const [epDraft, setEpDraft] = useState(scene.episode || "");
  const saveEp = () => {
    const v = epDraft.trim().slice(0, 24);
    setEditingEp(false);
    if (v !== (scene.episode || "")) onEpisode(v);
  };
  return (
    <div style={{ background: C.paper, border: BORDER, boxShadow: SHADOW, display: "flex", flexDirection: "column" }}>
      <div onClick={onOpen} role="button" aria-label="Open scene" style={{ position: "relative", aspectRatio: "4 / 3", background: C.bg, borderBottom: BORDER, overflow: "hidden", cursor: "pointer" }}>
        {scene.thumb ? (
          <img src={scene.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: F.display,
              fontSize: 26,
              background: `repeating-linear-gradient(45deg, ${C.bg}, ${C.bg} 10px, ${C.paper} 10px, ${C.paper} 20px)`,
            }}
          >
            VIDEO CLIP
          </div>
        )}
        {scene.episode && (
          <span
            style={{
              position: "absolute",
              left: 6,
              top: 6,
              background: "#14140f",
              color: "#FAF9F5",
              fontFamily: F.mono,
              fontWeight: 700,
              fontSize: 11,
              lineHeight: 1.2,
              padding: "2px 7px",
              border: "2px solid #FAF9F5",
              maxWidth: "85%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {scene.episode}
          </span>
        )}
        {(scene.mediaType === "video" || scene.kind === "video") && (
          <span
            style={{
              position: "absolute",
              left: 6,
              bottom: 6,
              background: "#14140f",
              color: "#FFD21F",
              fontFamily: F.display,
              letterSpacing: 1,
              fontSize: 15,
              lineHeight: 1.1,
              padding: "3px 9px",
              border: "2px solid #FAF9F5",
            }}
          >
            ▶ CLIP{scene.duration ? ` ${fmtDuration(scene.duration)}` : ""}
          </span>
        )}
      </div>
      <div style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
          <span
            style={{
              fontFamily: F.body,
              fontWeight: 800,
              fontSize: 11,
              background: C.yellow, color: "var(--on-accent)",
              border: `2px solid ${C.ink}`,
              padding: "1px 6px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              maxWidth: "62%",
            }}
          >
            {show ? show.name : "Unsorted"}
          </span>
          <span style={{ fontFamily: F.mono, fontSize: 10 }}>{fmtDate(scene.ts)}</span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 4 }}>
          {MOODS.map((m) => (
            <button
              key={m.id}
              onClick={() => onMood(m.id)}
              aria-label={m.label}
              aria-pressed={scene.mood === m.id}
              style={{
                fontSize: 15,
                padding: "3px 0",
                border: `2px solid ${C.ink}`,
                background: scene.mood === m.id ? m.color || C.magenta : C.paper,
                boxShadow: scene.mood === m.id ? `2px 2px 0 ${C.shadow}` : "none",
                cursor: "pointer",
                lineHeight: 1.1,
              }}
            >
              {m.icon}
            </button>
          ))}
        </div>
        <div style={{ fontFamily: F.mono, fontSize: 10, minHeight: 14 }}>{mood ? mood.label : "Tap a mood"}</div>

        {editingEp ? (
          <div style={{ display: "flex", gap: 4 }}>
            <input
              autoFocus
              value={epDraft}
              maxLength={24}
              placeholder="S1 · E5"
              onChange={(e) => setEpDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") saveEp(); }}
              style={{ flex: 1, minWidth: 0, fontFamily: F.mono, fontSize: 12, padding: "3px 5px", border: `2px solid ${C.ink}`, background: C.paper, color: C.ink }}
            />
            <button className="sv-btn" onClick={saveEp} style={{ ...btn(C.yellow), fontSize: 13, padding: "2px 8px", boxShadow: "2px 2px 0 " + C.shadow, color: "var(--on-accent)" }}>
              OK
            </button>
          </div>
        ) : (
          <button
            onClick={() => { setEpDraft(scene.episode || ""); setEditingEp(true); }}
            style={{ background: "none", border: "none", padding: 0, textAlign: "left", fontFamily: F.mono, fontSize: 10, textDecoration: "underline", cursor: "pointer", color: C.ink }}
          >
            {scene.episode ? `✎ ${scene.episode}` : "+ season / episode"}
          </button>
        )}

        <div style={{ display: "flex", gap: 6 }}>
          <button className="sv-btn" onClick={onShare} style={{ ...btn(C.cyan), fontSize: 14, padding: "4px 0", flex: 1, boxShadow: "3px 3px 0 " + C.shadow }}>
            SHARE
          </button>
          <button className="sv-btn" onClick={onDelete} style={{ ...btn(), fontSize: 14, padding: "4px 10px", boxShadow: "3px 3px 0 " + C.shadow }} aria-label="Delete scene">
            ✕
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
  const isVideo = scene.mediaType === "video" || scene.kind === "video";
  const mood = MOODS.find((m) => m.id === scene.mood);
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
            {mood ? ` · ${mood.icon} ${mood.label}` : ""}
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
const videoDuration = (file) =>
  new Promise((resolve) => {
    let url;
    try {
      url = URL.createObjectURL(file);
    } catch (e) {
      resolve(null);
      return;
    }
    const v = document.createElement("video");
    let done = false;
    const end = (d) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { v.removeAttribute("src"); v.load(); } catch (e) { /* ignore */ }
      URL.revokeObjectURL(url);
      resolve(d);
    };
    const timer = setTimeout(() => end(null), 6000);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => end(isFinite(v.duration) && v.duration > 0 ? v.duration : null);
    v.onerror = () => end(null);
    v.src = url;
  });
const fmtDay = (ts) => new Date(ts).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const fmtClock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const SHARE_THEMES = [
  { id: "comic", label: "Comic" },
  { id: "film", label: "Film strip" },
  { id: "polaroid", label: "Polaroid" },
  { id: "minimal", label: "Minimal" },
];

function SceneTile({ scene, onOpen, dim }) {
  const mood = MOODS.find((m) => m.id === scene.mood);
  const small = { position: "absolute", fontFamily: F.mono, fontWeight: 700, lineHeight: 1.2, border: "2px solid #FAF9F5", background: "#14140f", color: "#FAF9F5" };
  return (
    <button
      onClick={onOpen}
      aria-label="Open scene"
      style={{ position: "relative", padding: 0, aspectRatio: "3 / 4", width: "100%", border: `2px solid ${C.ink}`, background: C.bg, boxShadow: `3px 3px 0 ${C.shadow}`, overflow: "hidden", cursor: "pointer", opacity: dim ? 0.18 : 1, transition: "opacity 0.15s ease" }}
    >
      {scene.thumb ? (
        <img src={scene.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F.display, fontSize: 18, color: C.ink }}>
          {isVideoScene(scene) ? "CLIP" : "SCENE"}
        </div>
      )}
      {scene.episode && <span style={{ ...small, left: 4, top: 4, fontSize: 9, padding: "1px 5px", maxWidth: "80%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scene.episode}</span>}
      {isVideoScene(scene) && <span style={{ ...small, left: 4, bottom: 4, fontSize: 10, padding: "0 6px", color: "#FFD21F" }}>▶</span>}
      {mood && <span style={{ position: "absolute", right: 4, bottom: 4, width: 24, height: 24, borderRadius: "50%", background: mood.color, border: "2px solid #14140f", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, lineHeight: 1 }}>{mood.icon}</span>}
    </button>
  );
}

function LayoutToggle({ layout, onChange }) {
  const opts = [["cards", "▦ CARDS"], ["wall", "▤ WALL"], ["timeline", "◷ TIMELINE"]];
  return (
    <div style={{ display: "flex", marginBottom: 12 }}>
      {opts.map(([id, label]) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          aria-pressed={layout === id}
          style={{ flex: 1, fontFamily: F.mono, fontSize: 11, fontWeight: 700, padding: "7px 0", border: `2px solid ${C.ink}`, marginLeft: id === "cards" ? 0 : -2, background: layout === id ? C.ink : C.paper, color: layout === id ? C.paper : C.ink, cursor: "pointer" }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function MoodBoard({ scenes, active, onPick }) {
  const counts = {};
  scenes.forEach((s) => { if (s.mood) counts[s.mood] = (counts[s.mood] || 0) + 1; });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <div style={{ background: C.paper, border: BORDER, boxShadow: "3px 3px 0 " + C.shadow, padding: 8, marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F.mono, fontSize: 10, marginBottom: 6 }}>
        <b>MOOD BOARD</b>
        <span>{active ? "tap again to clear" : total ? `${total} tagged` : "tag scenes with a mood"}</span>
      </div>
      <div style={{ display: "flex", height: 10, border: `2px solid ${C.ink}`, marginBottom: 8, background: C.bg }}>
        {MOODS.filter((m) => counts[m.id]).map((m) => (
          <div key={m.id} style={{ flex: counts[m.id], background: m.color }} />
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {MOODS.map((m) => {
          const n = counts[m.id] || 0;
          const on = active === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onPick(m.id)}
              aria-pressed={on}
              aria-label={m.label}
              style={{ fontFamily: F.mono, fontSize: 12, fontWeight: 700, padding: "3px 8px", border: `2px solid ${on ? C.ink : m.color}`, background: on ? m.color : C.paper, color: on ? "#14140f" : C.ink, opacity: n || on ? 1 : 0.45, cursor: "pointer" }}
            >
              {m.icon} {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Timeline({ scenes, showById, matchMood, onOpen }) {
  const groups = [];
  scenes.forEach((s) => {
    const k = dayKey(s.ts);
    const last = groups[groups.length - 1];
    if (last && last.k === k) last.items.push(s);
    else groups.push({ k, ts: s.ts, items: [s] });
  });
  return (
    <div>
      {groups.map((gr) => {
        const names = [];
        gr.items.forEach((s) => { const sh = showById(s.showId); if (sh && !names.includes(sh.name)) names.push(sh.name); });
        return (
          <div key={gr.k} style={{ marginBottom: 18 }}>
            <div style={{ position: "sticky", top: 62, zIndex: 5, background: C.bg, borderBottom: `2px solid ${C.ink}`, padding: "6px 0", marginBottom: 10, display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
              <span style={{ fontFamily: F.display, fontSize: 20, letterSpacing: 1 }}>{fmtDay(gr.ts).toUpperCase()}</span>
              <span style={{ fontFamily: F.mono, fontSize: 10, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "60%" }}>
                {gr.items.length} scene{gr.items.length === 1 ? "" : "s"}{names.length ? ` · ${names.slice(0, 2).join(", ")}${names.length > 2 ? "…" : ""}` : ""}
              </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {gr.items.map((s) => (
                <div key={s.id}>
                  <SceneTile scene={s} dim={!matchMood(s)} onOpen={() => onOpen(s)} />
                  <div style={{ fontFamily: F.mono, fontSize: 9, textAlign: "center", marginTop: 3 }}>{fmtClock(s.ts)}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ViewerPage({ scene, show, index, total, onMood, onEpisode, onShare, onDelete }) {
  const ref = useRef(null);
  const [active, setActive] = useState(false);
  const [src, setSrc] = useState(null);
  const [vstate, setVstate] = useState("idle"); // idle | loading | ready | missing | broken
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(scene.episode || "");
  const isVid = isVideoScene(scene);
  const mood = MOODS.find((m) => m.id === scene.mood);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setActive(true); return undefined; }
    const io = new IntersectionObserver(([e]) => setActive(e.intersectionRatio > 0.6), { threshold: [0, 0.6, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => { if (!active) { setSrc(null); setVstate("idle"); setEditing(false); } }, [active]);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const play = async () => {
    setVstate("loading");
    const blob = await getClipBlob(scene.id);
    if (!blob) { setVstate("missing"); return; }
    setSrc(URL.createObjectURL(blob));
    setVstate("ready");
  };
  const fileRef = useRef(null);
  const attach = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const ok = await saveClipBlob(scene.id, f);
    if (ok) play();
    else setVstate("broken");
  };
  const saveEp = () => {
    const v = draft.trim().slice(0, 24);
    setEditing(false);
    if (v !== (scene.episode || "")) onEpisode(v);
  };
  const note = vstate === "loading" ? "Loading clip…" : vstate === "missing" ? "No video file is saved for this scene." : vstate === "broken" ? "This phone can't play this video here." : "";
  const light = "#FAF9F5";

  return (
    <div ref={ref} style={{ height: "100%", flex: "0 0 auto", scrollSnapAlign: "start", scrollSnapStop: "always", position: "relative", boxSizing: "border-box", padding: "84px 10px 176px", background: "#0a0a0c", color: light }}>
      <div style={{ position: "relative", width: "100%", height: "100%" }}>
        {vstate === "ready" && src ? (
          <video src={src} poster={scene.thumb || undefined} controls autoPlay playsInline onError={() => setVstate("broken")} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", background: "#000" }} />
        ) : scene.thumb ? (
          <img src={scene.thumb} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
        ) : (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F.display, fontSize: 30 }}>NO PREVIEW</div>
        )}
        {isVid && vstate !== "ready" && (
          <button onClick={play} aria-label="Play clip" style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 72, height: 72, borderRadius: "50%", border: `3px solid ${light}`, background: "rgba(20,20,15,0.75)", color: "#FFD21F", fontSize: 30, cursor: "pointer", paddingLeft: 6 }}>▶</button>
        )}
        {note && <div style={{ position: "absolute", left: 0, right: 0, bottom: 8, textAlign: "center", fontFamily: F.mono, fontSize: 12 }}>{note}</div>}
        {vstate === "missing" && (
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 36, textAlign: "center" }}>
            <input ref={fileRef} type="file" accept="video/*" onChange={attach} style={{ display: "none" }} />
            <button className="sv-btn" onClick={() => fileRef.current && fileRef.current.click()} style={{ ...btn(C.yellow), fontSize: 16 }}>RE-ATTACH VIDEO</button>
          </div>
        )}
      </div>

      <div style={{ position: "absolute", left: 12, right: 64, top: "max(14px, env(safe-area-inset-top))", display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ fontFamily: F.display, fontSize: 26, letterSpacing: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{show ? show.name : "Unsorted"}</div>
        <div style={{ fontFamily: F.mono, fontSize: 11, opacity: 0.8 }}>{fmtDate(scene.ts)} · {index + 1} / {total}</div>
        {editing ? (
          <div style={{ display: "flex", gap: 4 }}>
            <input autoFocus value={draft} maxLength={24} placeholder="S1 · E5" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveEp(); }} style={{ width: 120, fontFamily: F.mono, fontSize: 12, padding: "3px 5px", border: `2px solid ${light}`, background: "#14140f", color: light }} />
            <button onClick={saveEp} style={{ fontFamily: F.mono, fontSize: 12, fontWeight: 700, border: `2px solid ${light}`, background: "#FFD93B", color: "#14140f", cursor: "pointer" }}>OK</button>
          </div>
        ) : (
          <button onClick={() => { setDraft(scene.episode || ""); setEditing(true); }} style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, fontFamily: F.mono, fontSize: 11, textDecoration: "underline", color: light, cursor: "pointer" }}>
            {scene.episode ? `✎ ${scene.episode}` : "+ season / episode"}
          </button>
        )}
      </div>

      <div style={{ position: "absolute", left: 10, right: 10, bottom: 0, padding: "10px 0 max(14px, env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 8, background: "linear-gradient(to top, rgba(10,10,12,0.95) 70%, rgba(10,10,12,0))" }}>
        <div style={{ fontFamily: F.mono, fontSize: 11, textAlign: "center", minHeight: 14 }}>{mood ? `${mood.icon} ${mood.label}` : "Tap a mood"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(9, minmax(0, 1fr))", gap: 4 }}>
          {MOODS.map((m) => (
            <button key={m.id} onClick={() => onMood(m.id)} aria-label={m.label} aria-pressed={scene.mood === m.id} style={{ fontSize: 17, padding: "5px 0", border: `2px solid ${scene.mood === m.id ? light : "rgba(250,249,245,0.35)"}`, background: scene.mood === m.id ? m.color : "transparent", cursor: "pointer", lineHeight: 1.1 }}>{m.icon}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="sv-btn" onClick={onShare} style={{ ...btn(C.cyan), flex: 1, fontSize: 18, padding: "6px 0" }}>SHARE</button>
          <button className="sv-btn" onClick={onDelete} aria-label="Delete scene" style={{ ...btn(), fontSize: 18, padding: "6px 14px" }}>✕</button>
        </div>
      </div>
    </div>
  );
}

function Viewer({ scenes, startId, showById, onClose, onMood, onEpisode, onShare, onDelete }) {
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
    <div style={{ position: "fixed", inset: 0, zIndex: 930, background: "#0a0a0c" }}>
      <div ref={boxRef} style={{ height: "100%", overflowY: "auto", scrollSnapType: "y mandatory", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch" }}>
        {scenes.map((sc, i) => (
          <ViewerPage
            key={sc.id}
            scene={sc}
            show={showById(sc.showId)}
            index={i}
            total={scenes.length}
            onMood={(m) => onMood(sc, m)}
            onEpisode={(ep) => onEpisode(sc, ep)}
            onShare={() => onShare(sc)}
            onDelete={() => onDelete(sc)}
          />
        ))}
      </div>
      <button className="sv-btn" onClick={onClose} aria-label="Close viewer" style={{ ...btn(), position: "absolute", right: 12, top: "max(14px, env(safe-area-inset-top))", padding: "2px 12px", fontSize: 22 }}>✕</button>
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
  g.font = `bold 34px ${mono}`;
  g.fillText(APP_BY, x0 + ls + gap + 4, 1868);
  return c;
}

function WrappedModal({ scenes, shows, onClose }) {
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
    const mm = tm && MOODS.find((m) => m.id === tm[0]);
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
      if (st.topMood) list.push({ bg: st.topMood.color, kicker: "YOUR TOP MOOD", big: `${st.topMood.icon} ${st.topMood.label}`, sub: `${st.topMood.n} scene${st.topMood.n === 1 ? "" : "s"}` });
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
      await shareFile(file, { title: "My ToonVault Wrapped", text: "My ToonVault Wrapped • by Libz" });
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

function ShareModal({ scene, show, onClose }) {
  const isVideo = scene.mediaType === "video" || scene.kind === "video";
  const mood = MOODS.find((m) => m.id === scene.mood) || null;
  const title = show ? show.name : "ToonVault";
  const episodeTag = (scene.episode || "").trim();
  const [theme, setTheme] = useState("comic");
  const info = { title, mood, isVideo, duration: scene.duration, episode: episodeTag, episodeTag, theme };
  const cardScene = { ...scene, episode: episodeTag, episodeTag };
  const [preview, setPreview] = useState(null);
  const [clipReady, setClipReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [renderPct, setRenderPct] = useState(null); // null = not rendering
  const [renderInfo, setRenderInfo] = useState(null); // { t, total } seconds
  const [framed, setFramed] = useState(null); // { url, file } once the story video is ready
    const [clipMode, setClipMode] = useState("ig15");

  useEffect(() => {
    store.get("sv:theme").then((v) => {
      if (v && SHARE_THEMES.some((t) => t.id === v)) setTheme(v);
    });
  }, []);
  const pickTheme = (id) => {
    setTheme(id);
    setFramed(null);
    store.set("sv:theme", id);
  };

  const abortRef = useRef(null);
  const framedUrlRef = useRef(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (abortRef.current) abortRef.current.abort();
      if (framedUrlRef.current) URL.revokeObjectURL(framedUrlRef.current);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const c = await drawStoryCard(cardScene, info, 0.4);
        if (alive) setPreview(c.toDataURL("image/jpeg", 0.85));
      } catch (e) {
        if (alive) setMsg("Couldn't build the preview, but you can still try sharing.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [scene.id, scene.mood, scene.episode, title, theme]);

  useEffect(() => {
    if (!isVideo) return undefined;
    let alive = true;
    getClipBlob(scene.id).then((b) => {
      if (alive) setClipReady(!!b);
    });
    return () => {
      alive = false;
    };
  }, [scene.id, isVideo]);

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "scene";
  const shareText = `${title} • ToonVault by Libz`;
  const outcome = (r, what) =>
    r === "downloaded" ? `Saved the ${what} to your downloads: this phone couldn't open the share sheet from the app.` : "";

  const shareStory = async () => {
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

  // The clip, playing inside the 9:16 comic card, recorded as a real video
  const makeFramedVideo = async () => {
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
                    const startOffset = clipMode === "ig15_part2" ? 15 : 0;
      const maxSeconds = clipMode === "full" ? 600 : 15;
      const res = await renderFramedStoryVideo(cardScene, blob, { title, mood, episodeTag, theme, startOffset, maxSeconds, onProgress: (p, t, total) => { if (!aliveRef.current) return; setRenderPct(p); if (total) setRenderInfo({ t, total }); }, signal: ac.signal });
      

        if (!aliveRef.current || ac.signal.aborted) return;
        const file = new File([res.blob], `toonvault-${slug}-story${res.ext}`, { type: res.mimeType });
        const url = URL.createObjectURL(res.blob);
        if (framedUrlRef.current) URL.revokeObjectURL(framedUrlRef.current);
        framedUrlRef.current = url;
        setFramed({ url, file });
        const notes = [];
        if (res.trimmed) notes.push("Clips longer than 10 minutes are trimmed to the first 10 minutes.");
        if (res.ext === ".webm") notes.push("This phone recorded a WebM file. Instagram may not accept WebM; if it fails, share the story image instead.");
        setMsg(notes.join(" "));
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
  const stop = (e) => e.stopPropagation();

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 940,
        background: "rgba(10, 10, 12, 0.92)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        padding: "max(12px, env(safe-area-inset-top)) 14px max(12px, env(safe-area-inset-bottom))",
        boxSizing: "border-box",
      }}
    >
      <div
        onClick={stop}
        style={{
          height: "min(62vh, 560px)",
          aspectRatio: "9 / 16",
          maxWidth: "100%",
          borderRadius: 14,
          overflow: "hidden",
          background: "#0a0a0c",
          boxShadow: "0 12px 40px rgba(0,0,0,0.6)",
        }}
      >
        {framed ? (
          <video src={framed.url} autoPlay muted loop playsInline controls style={{ width: "100%", height: "100%", display: "block", objectFit: "contain", background: "#000" }} />
        ) : preview ? (
          <img src={preview} alt="Story card preview" style={{ width: "100%", height: "100%", display: "block", objectFit: "cover" }} />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F.mono, fontSize: 12, color: "#FAF9F5" }}>
            Building card…
          </div>
        )}
      </div>
      {!rendering && (
        <div onClick={stop} style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
          {SHARE_THEMES.map((t) => (
            <button key={t.id} onClick={() => pickTheme(t.id)} aria-pressed={theme === t.id} style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, padding: "4px 10px", border: "2px solid #FAF9F5", background: theme === t.id ? C.cyan : "transparent", color: theme === t.id ? "var(--on-accent)" : "#FAF9F5", cursor: "pointer" }}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      {!rendering && isVideo && clipReady && !framed && (
        <div onClick={stop} style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
          {[
            { id: "ig15", label: "15s IG (Pt 1)" },
            ...(scene.duration > 15 ? [{ id: "ig15_part2", label: "15s IG (Pt 2)" }] : []),
            { id: "full", label: "Full Clip" },
          ].map((opt) => (
            <button key={opt.id} onClick={() => setClipMode(opt.id)} style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 700, padding: "4px 10px", border: "2px solid #FAF9F5", background: clipMode === opt.id ? C.yellow : "transparent", color: clipMode === opt.id ? C.ink : "#FAF9F5", cursor: "pointer" }}>
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {rendering ? (
        <div onClick={stop} style={{ width: "min(340px, 100%)", textAlign: "center" }}>
          <div style={{ fontFamily: F.display, fontSize: 22, letterSpacing: 1, color: "#FAF9F5", marginBottom: 8 }}>Rendering Story Video… {renderPct}%</div>
          <div style={{ height: 16, border: `3px solid ${"#FAF9F5"}`, background: "#0a0a0c" }}>
            <div style={{ width: `${Math.max(renderPct, 2)}%`, height: "100%", background: C.yellow, transition: "width 0.2s linear" }} />
          </div>
          <div style={{ fontFamily: F.mono, fontSize: 11, color: "#FAF9F5", opacity: 0.8, marginTop: 8 }}>
            {renderInfo ? `${fmtDuration(renderInfo.t) || "0:00"} / ${fmtDuration(renderInfo.total)} · ` : ""}Keep this screen open until it finishes.
          </div>
          <button className="sv-btn" onClick={onClose} style={{ ...btn(), marginTop: 12 }}>
            CANCEL
          </button>
        </div>
      ) : (
        <div onClick={stop} style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
          {framed ? (
            <button className="sv-btn" disabled={!!busy} onClick={shareFramed} style={{ ...btn(C.cyan), opacity: busy ? 0.7 : 1 }}>
              {busy === "share" ? "SHARING…" : "SHARE VIDEO"}
            </button>
          ) : (
            isVideo &&
            clipReady && (
              <button className="sv-btn" disabled={!!busy} onClick={makeFramedVideo} style={{ ...btn(C.cyan), opacity: busy ? 0.7 : 1 }}>
                SHARE CLIP
              </button>
            )
          )}
          <button className="sv-btn" disabled={!!busy} onClick={shareStory} style={{ ...btn(C.yellow), opacity: busy ? 0.7 : 1 }}>
            {busy === "story" ? "PREPARING…" : "SHARE"}
          </button>
          <button className="sv-btn" onClick={onClose} style={btn()}>
            CLOSE
          </button>
        </div>
      )}

      {!rendering && isVideo && clipReady && !framed && scene.duration > 45 && (
        <div onClick={stop} style={{ fontFamily: F.mono, fontSize: 11, color: "#FAF9F5", opacity: 0.8, textAlign: "center", maxWidth: 340 }}>
          This clip is {fmtDuration(scene.duration)}. Rendering the framed video takes about as long as the clip.
        </div>
      )}

      {!rendering && isVideo && clipReady && !framed && (
        <button
          onClick={(e) => {
            stop(e);
            shareOriginalClip();
          }}
          disabled={!!busy}
          style={{ background: "none", border: "none", fontFamily: F.mono, fontSize: 11, textDecoration: "underline", color: "#FAF9F5", opacity: 0.8, cursor: "pointer" }}
        >
          send the original clip instead
        </button>
      )}

      {msg && (
        <div onClick={stop} style={{ fontFamily: F.mono, fontSize: 12, color: "#FAF9F5", textAlign: "center", maxWidth: 360 }}>
          {msg}
        </div>
      )}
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
  const [mediaFilter, setMediaFilter] = useState("all"); // all | video | image
  const [layout, setLayoutState] = useState("cards"); // cards | wall | timeline
  const [moodFilter, setMoodFilter] = useState(null);
  const [viewerId, setViewerId] = useState(null);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  useEffect(() => {
    store.get("sv:layout").then((v) => {
      if (v === "cards" || v === "wall" || v === "timeline") setLayoutState(v);
    });
  }, []);
  const setLayout = (v) => {
    setLayoutState(v);
    store.set("sv:layout", v);
  };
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
  const importFiles = async (picked) => {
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
      if (onlyNewRef.current && lastImportRef.current && (f.lastModified || 0) <= lastImportRef.current) { old++; continue; }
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
    commitPending([...pendingRef.current, ...items]);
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
    fire("IMPORTED!");
  };
  const onFiles = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    await importFiles(picked);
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
  const addShow = async ({ name, tmdbId = null, poster = null }) => {
    const found = showsRef.current.find(
      (s) => (tmdbId && s.tmdbId === tmdbId) || norm(s.name) === norm(name)
    );
    if (found) return found;
    const sh = { id: uid(), name, tmdbId, poster, profile: { sum: new Array(64).fill(0), n: 0 } };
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

  // ---- scenes ----
  const setMood = async (sc, moodId) => {
    const n = { ...sc, mood: sc.mood === moodId ? null : moodId };
    commitScenes(scenesRef.current.map((s) => (s.id === sc.id ? n : s)));
    await store.set(K_SCENE + sc.id, JSON.stringify(n));
  };

  const setEpisode = async (sc, episode) => {
    const n = { ...sc, episode: episode || "" };
    commitScenes(scenesRef.current.map((s) => (s.id === sc.id ? n : s)));
    await store.set(K_SCENE + sc.id, JSON.stringify(n));
  };

  const deleteScene = async (sc) => {
    if (!window.confirm("Delete this scene?")) return;
    await store.del(K_SCENE + sc.id);
    if (sc.mediaType === "video" || sc.kind === "video") await deleteClipBlob(sc.id);
    const next = scenesRef.current.filter((s) => s.id !== sc.id);
    commitScenes(next);
    await store.set(K_INDEX, JSON.stringify(next.map((s) => s.id)));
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
        .filter((s) => {
          if (mediaFilter === "all") return true;
          const isVid = s.mediaType === "video" || s.kind === "video";
          return mediaFilter === "video" ? isVid : !isVid;
        })
        .sort((a, b) => b.ts - a.ts),
    [scenes, filter, mediaFilter]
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
  const shownCards = visible.filter(matchMood);
  const openViewer = (sc) => setViewerId(sc.id);

  if (!ready) {
    return (
      <div style={{ fontFamily: F.display, fontSize: 24, padding: 24, color: C.ink }}>LOADING VAULT…</div>
    );
  }

  const nothingYet = !shows.length && !scenes.length && !pending.length;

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

      <div style={{ fontFamily: F.display, fontSize: 38, letterSpacing: 1.5, lineHeight: 1 }}>SCENE VAULT</div>
      <div style={{ fontFamily: F.mono, fontSize: 12, margin: "6px 0 14px" }}>
        Your screenshots and clips, sorted by show.
      </div>

      {/* ---- Watching Now shelf ---- */}
      <div style={{ fontFamily: F.display, fontSize: 22, letterSpacing: 1, marginBottom: 8 }}>WATCHING NOW</div>
      <div
        className="sv-shelf"
        style={{ display: "flex", gap: 14, overflowX: "auto", padding: "2px 6px 12px 2px", marginBottom: 6, scrollbarWidth: "none", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}
      >
        <ShelfTile
          selected={filter === "all"}
          onClick={() => setFilter("all")}
          label="All Shows"
          sub={`${scenes.length} scenes`}
        >
          <div style={{ width: 84, height: 126, background: C.yellow, color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F.display, fontSize: 30 }}>
            ALL
          </div>
        </ShelfTile>
        {shows.map((sh) => (
          <ShelfTile
            key={sh.id}
            selected={filter === sh.id}
            onClick={() => setFilter(filter === sh.id ? "all" : sh.id)}
            label={sh.name}
            sub={`${counts[sh.id] || 0} scenes`}
          >
            <Poster show={sh} />
          </ShelfTile>
        ))}
        <button
          className="sv-btn"
          onClick={() => setModal({ type: "add" })}
          style={{
            flex: "0 0 auto",
            scrollSnapAlign: "start",
            width: 84,
            height: 126,
            border: "3px dashed " + C.ink,
            background: C.paper,
            fontFamily: F.display,
            fontSize: 20,
            lineHeight: 1.1,
            cursor: "pointer",
            color: C.ink,
          }}
        >
          + ADD
          <br />
          SHOW
        </button>
      </div>
      {filter !== "all" && showById(filter) && (
        <button
          onClick={() => removeShow(filter)}
          style={{ background: "none", border: "none", fontFamily: F.mono, fontSize: 11, textDecoration: "underline", cursor: "pointer", color: C.ink, marginBottom: 8 }}
        >
          remove {showById(filter).name}
        </button>
      )}

      {/* ---- Import ---- */}
      <input ref={fileRef} type="file" accept="*/*" multiple onChange={onFiles} style={{ display: "none" }} />
      <button
        className="sv-btn"
        disabled={!!busy}
        onClick={() => fileRef.current && fileRef.current.click()}
        style={{
          ...btn(C.magenta),
          width: "100%",
          fontSize: 26,
          padding: "12px 0",
          margin: "10px 0 22px",
          boxShadow: SHADOW,
          opacity: busy ? 0.7 : 1,
        }}
      >
        {busy ? `READING ${busy.done + 1} / ${busy.total}…` : "+ IMPORT CAPTURES"}
      </button>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: F.mono, fontSize: 11, margin: "-12px 0 18px", cursor: "pointer" }}>
        <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
        Only files newer than my last import{lastImport ? ` (${fmtDate(lastImport)})` : ""}
      </label>
      {notice && !busy && (
        <div style={{ fontFamily: F.mono, fontSize: 12, margin: "-12px 0 18px" }}>{notice}</div>
      )}

      {/* ---- Detected sessions ---- */}
      {predictions.map(({ s, pred }) => {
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
        <>
          {missingIds.length > 0 && (
            <div style={{ background: C.paper, border: BORDER, boxShadow: "3px 3px 0 " + C.shadow, padding: 10, marginBottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 180px", fontFamily: F.mono, fontSize: 11 }}>
                🎞 {missingIds.length} clip{missingIds.length === 1 ? " has" : "s have"} no video file. Select your original recordings and they're matched automatically.
              </div>
              <input ref={restoreRef} type="file" accept="video/*" multiple onChange={restoreClips} style={{ display: "none" }} />
              <button className="sv-btn" disabled={restoring} onClick={() => restoreRef.current && restoreRef.current.click()} style={{ ...btn(C.yellow), fontSize: 16, opacity: restoring ? 0.7 : 1 }}>
                {restoring ? "MATCHING…" : "RESTORE CLIPS"}
              </button>
            </div>
          )}
          <div style={{ display: "flex", gap: 6, marginBottom: 10, alignItems: "center", flexWrap: "wrap" }}>
            {[["all", "All"], ["video", "Videos"], ["image", "Photos"]].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setMediaFilter(id)}
                aria-pressed={mediaFilter === id}
                style={{
                  fontFamily: F.mono,
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "5px 12px",
                  border: `2px solid ${C.ink}`,
                  background: mediaFilter === id ? C.yellow : C.paper,
                  color: mediaFilter === id ? "var(--on-accent)" : C.ink,
                  boxShadow: mediaFilter === id ? `2px 2px 0 ${C.shadow}` : "none",
                  cursor: "pointer",
                }}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => setWrappedOpen(true)}
              style={{ marginLeft: "auto", fontFamily: F.mono, fontSize: 12, fontWeight: 700, padding: "5px 12px", border: `2px solid ${C.ink}`, background: C.magenta, color: "var(--on-accent)", boxShadow: `2px 2px 0 ${C.shadow}`, cursor: "pointer" }}
            >
              ✨ WRAPPED
            </button>
          </div>
          <LayoutToggle layout={layout} onChange={setLayout} />
          <MoodBoard scenes={visible} active={moodFilter} onPick={(id) => setMoodFilter((p) => (p === id ? null : id))} />
          {visible.length === 0 ? (
            <div style={{ fontFamily: F.mono, fontSize: 13, padding: "8px 0" }}>
              {mediaFilter !== "all"
                ? `No ${mediaFilter === "video" ? "videos" : "photos"} here yet.`
                : filter === "all" ? "No saved scenes yet. Confirm a session above." : "No scenes for this show yet."}
            </div>
          ) : layout === "wall" ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {visible.map((sc) => (
                <SceneTile key={sc.id} scene={sc} dim={!matchMood(sc)} onOpen={() => openViewer(sc)} />
              ))}
            </div>
          ) : layout === "timeline" ? (
            <Timeline scenes={visible} showById={showById} matchMood={matchMood} onOpen={openViewer} />
          ) : shownCards.length === 0 ? (
            <div style={{ fontFamily: F.mono, fontSize: 13, padding: "8px 0" }}>No scenes with that mood yet.</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 16 }}>
              {shownCards.map((sc) => (
                <SceneCard
                  key={sc.id}
                  scene={sc}
                  show={showById(sc.showId)}
                  onMood={(m) => setMood(sc, m)}
                  onShare={() => setShareFor(sc)}
                  onOpen={() => setLightbox(sc)}
                  onDelete={() => deleteScene(sc)}
                  onEpisode={(ep) => setEpisode(sc, ep)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* ---- Modals ---- */}
      {modal && modal.type === "add" && (
        <AddShowSheet
          tmdbKey={tmdbKey}
          onSaveKey={setTmdbKey}
          onClose={() => setModal(null)}
          onPick={async (data) => {
            const sh = await addShow(data);
            setFilter(sh.id);
            setModal(null);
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
          scenes={visible}
          startId={viewerId}
          showById={showById}
          onClose={() => setViewerId(null)}
          onMood={(sc, m) => setMood(sc, m)}
          onEpisode={(sc, ep) => setEpisode(sc, ep)}
          onShare={(sc) => setShareFor(sc)}
          onDelete={(sc) => deleteScene(sc)}
        />
      )}
      {wrappedOpen && <WrappedModal scenes={scenes} shows={shows} onClose={() => setWrappedOpen(false)} />}
      {lightbox && <Lightbox scene={lightbox} show={showById(lightbox.showId)} onClose={() => setLightbox(null)} />}
      {shareFor && <ShareModal scene={shareFor} show={showById(shareFor.showId)} onClose={() => setShareFor(null)} />}

      <Burst burst={burst} onDone={() => setBurst(null)} />
    </div>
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
