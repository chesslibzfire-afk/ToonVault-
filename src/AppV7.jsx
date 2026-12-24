import { useState, useEffect, useRef, createContext, useContext } from "react";
import { createPortal } from "react-dom";
import { storage, storageBackend } from "./storage";
import { THEMES, THEME_CSS, FONT_IMPORT, ThemePicker, resolveTheme, initialTheme, applyTheme } from "./themes";
import { configureSupabase, isConfigured, signUpWithEmail, signInWithEmail, signOut as supabaseSignOut, onAuthChange, getCurrentUser } from "./supabase";
import { searchTV, posterUrl, discoverByGenre } from "./tmdb";
import SceneVault from "./SceneVaultV7";
import Tracker from "./Tracker";
import { shareFile, cleanShareCache, shareCacheBytes } from "./shareTools2";
import { useVaultData, SCENE_MOODS, moodOnScene } from "./vaultData";
import { Share2, Download, KeyRound, Pencil, Clapperboard, ListChecks, UserRound } from "lucide-react";
import { useBackLayer, setRootBackHandler } from "./backNav";
import { APP_NAME, loadBrandLogo, drawBrandLogo, LOGO_SRC } from "./brand";
import { getClipBlob, saveClipBlob, deleteClipBlob } from "./videoStore";
import { buildZip, readZip, looksLikeZip } from "./zipStore";

function scrollToTopNow() {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch (e) {
    window.scrollTo(0, 0);
  }
}

const ACCENTS = { cyan: "var(--cyan)", magenta: "var(--magenta)", yellow: "var(--yellow)", red: "var(--red)", riddle: "var(--green)" };
const INK = "var(--ink)";
const PAPER = "var(--paper)";

const AVATAR_EMOJIS = ["🦸", "🦹", "🐱", "🐶", "👾", "🎭", "⚡", "🌀", "🦊", "🐸"];
const AVATAR_COLORS = ["cyan", "magenta", "yellow", "red", "riddle"];

const BurstCtx = createContext(() => {});
const TmdbKeyCtx = createContext({ tmdbKey: "", setTmdbKey: () => {} });
function useTmdbKeyCtx() { return useContext(TmdbKeyCtx); }
function useBurst() { return useContext(BurstCtx); }

function ComicBurst({ burst }) {
  if (!burst) return null;
  const isInk = burst.variant === "ink";
  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, pointerEvents: "none" }}>
      {isInk && (
        <div
          key={burst.id + "-ink"}
          className="ink-splash"
          style={{
            position: "absolute", width: "260px", height: "260px", background: burst.color || "var(--yellow)",
            borderRadius: "60% 40% 55% 45% / 45% 55% 40% 60%",
          }}
        />
      )}
      <div key={burst.id} className="comic-burst-text" style={{ position: "relative", fontFamily: "var(--font-display)", fontSize: "56px", color: burst.color || "var(--yellow)", WebkitTextStroke: "3px var(--ink)", textShadow: "4px 4px 0 var(--shadow)", textAlign: "center", padding: "0 20px" }}>
        {burst.text}
      </div>
    </div>
  );
}

/* ---------------- FEED DATA ---------------- */

/* ---------------- PLAYGROUND DATA: SET 1 ---------------- */

/* ---------------- PLAYGROUND DATA: SET 2 ---------------- */

/* ---------------- PLAYGROUND TOOL LIST ---------------- */

/* ---------------- SHARED STYLES & HELPERS ---------------- */

const panelStyle = { border: `3px solid ${INK}`, boxShadow: `5px 5px 0 ${INK}`, background: PAPER };
const tag = (accent) => ({ fontFamily: "var(--font-mono)", fontSize: "11px", fontWeight: 700, background: ACCENTS[accent], color: "var(--on-accent)", padding: "3px 8px", border: `2px solid ${INK}`, display: "inline-block" });

function dateKey(d) { return d.toISOString().slice(0, 10); }

async function readStorageValue(key) {
  try { const r = await storage.get(key, false); return r ? r.value : null; } catch (e) { return null; }
}

/* ---------------- APP ---------------- */

// Built-in TMDb key: the build-time env var wins if set, otherwise this one. A key saved in Profile still overrides both.
const DEFAULT_TMDB_KEY = ((import.meta.env && import.meta.env.VITE_TMDB_KEY) || "35f32ad56389433647b217176ed2180c").replace(/\s+/g, "");

export default function CartoonVerseDaily() {
  const [tmdbKey, setTmdbKeyState] = useState(DEFAULT_TMDB_KEY);
  const setTmdbKey = async (next) => {
    const cleaned = (next || "").replace(/\s+/g, "");
    setTmdbKeyState(cleaned);
    try { await storage.set("tmdb-api-key", cleaned, false); } catch (e) { console.error(e); }
  };
  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("tmdb-api-key", false);
        if (res && res.value) setTmdbKeyState(res.value.replace(/\s+/g, ""));
      } catch (e) {}
    })();
  }, []);
  const [mode, setMode] = useState("vault");
  const [theme, setTheme] = useState(initialTheme);
  const [burst, setBurst] = useState(null);
  const [showTitleCard, setShowTitleCard] = useState(true);
  const rootRef = useRef(null);
  useEffect(() => { cleanShareCache(); }, []); // old share files from earlier sessions
  const swipeRef = useRef(null);
  const TABS = ["vault", "tracker", "profile"];
  const goTab = (id) => { setMode(id); scrollToTopNow(); };
  // Android back: return to the Vault tab (only from there does back leave the app)
  useEffect(() => {
    setRootBackHandler(() => {
      if (mode !== "vault") { goTab("vault"); return true; }
      return false;
    });
  }, [mode]);
  // true when the touch began somewhere that scrolls sideways or takes typed/drag input
  const swipeBlocked = (el, root) => {
    while (el && el !== root && el.nodeType === 1) {
      if (el.classList && el.classList.contains("sv-shelf")) return true;
      const tagName = el.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT" || tagName === "CANVAS") return true;
      const ox = window.getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) return true;
      el = el.parentElement;
    }
    return false;
  };
  const onTouchStart = (e) => {
    const root = rootRef.current;
    // React events bubble out of portals (sheets, lightbox, share modal): ignore touches outside the page itself
    if (!root || !root.contains(e.target) || e.touches.length !== 1 || swipeBlocked(e.target, root)) { swipeRef.current = null; return; }
    const t = e.touches[0];
    swipeRef.current = { x: t.clientX, y: t.clientY, at: Date.now() };
  };
  const onTouchEnd = (e) => {
    const st = swipeRef.current;
    swipeRef.current = null;
    if (!st || !e.changedTouches.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - st.at > 800) return;
    const i = TABS.indexOf(mode);
    const next = dx < 0 ? i + 1 : i - 1;
    if (next >= 0 && next < TABS.length) goTab(TABS[next]);
  };
  const [displayName, setDisplayName] = useState("Guest");
  const [avatarEmoji, setAvatarEmoji] = useState("🦸");
  const [avatarColor, setAvatarColor] = useState("yellow");
  const [memberSince, setMemberSince] = useState("");
  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [supabaseUser, setSupabaseUser] = useState(null);
  const [authBusy, setAuthBusy] = useState(false);

  const triggerBurst = (text, color, variant) => {
    setBurst({ text, color, variant, id: Date.now() });
    setTimeout(() => setBurst(null), 1100);
  };

  useEffect(() => {
    const t = setTimeout(() => setShowTitleCard(false), 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [themeRes, nameRes, emojiRes, colorRes, sinceRes] = await Promise.all([
          storage.get("app-theme", false).catch(() => null),
          storage.get("profile-name", false).catch(() => null),
          storage.get("profile-emoji", false).catch(() => null),
          storage.get("profile-color", false).catch(() => null),
          storage.get("member-since", false).catch(() => null),
        ]);
        if (themeRes && themeRes.value) setTheme(resolveTheme(themeRes.value));
        if (nameRes && nameRes.value) setDisplayName(nameRes.value);
        if (emojiRes && emojiRes.value) setAvatarEmoji(emojiRes.value);
        if (colorRes && colorRes.value) setAvatarColor(colorRes.value);
        if (sinceRes && sinceRes.value) {
          setMemberSince(sinceRes.value);
        } else {
          const today = dateKey(new Date());
          setMemberSince(today);
          storage.set("member-since", today, false).catch(() => {});
        }
      } catch (e) {}
    })();
  }, []);

  useEffect(() => { applyTheme(theme); }, [theme]);

  const changeTheme = async (next) => {
    setTheme(next);
    try { await storage.set("app-theme", next, false); } catch (e) { console.error(e); }
  };

  const saveName = async (next) => {
    setDisplayName(next);
    try { await storage.set("profile-name", next, false); } catch (e) { console.error(e); }
  };

  const saveAvatarEmoji = async (next) => {
    setAvatarEmoji(next);
    try { await storage.set("profile-emoji", next, false); } catch (e) { console.error(e); }
  };

  const saveAvatarColor = async (next) => {
    setAvatarColor(next);
    try { await storage.set("profile-color", next, false); } catch (e) { console.error(e); }
  };

  useEffect(() => {
    (async () => {
      try {
        const [urlRes, keyRes] = await Promise.all([
          storage.get("supabase-url", false).catch(() => null),
          storage.get("supabase-anon-key", false).catch(() => null),
        ]);
        if (urlRes && urlRes.value && keyRes && keyRes.value) {
          configureSupabase(urlRes.value, keyRes.value);
          setSupabaseConfigured(true);
          const user = await getCurrentUser().catch(() => null);
          setSupabaseUser(user);
        }
      } catch (e) {}
    })();
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const unsubscribe = onAuthChange((user) => setSupabaseUser(user));
    return unsubscribe;
  }, [supabaseConfigured]);

  const connectSupabase = async (url, anonKey) => {
    if (!url.trim() || !anonKey.trim()) return { ok: false, error: "Both fields are required." };
    try {
      configureSupabase(url.trim(), anonKey.trim());
      await storage.set("supabase-url", url.trim(), false);
      await storage.set("supabase-anon-key", anonKey.trim(), false);
      setSupabaseConfigured(true);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Couldn't connect." };
    }
  };

  const handleSignUp = async (email, password) => {
    setAuthBusy(true);
    try {
      await signUpWithEmail(email, password);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Sign up failed." };
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignIn = async (email, password) => {
    setAuthBusy(true);
    try {
      await signInWithEmail(email, password);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Sign in failed." };
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await supabaseSignOut();
    setSupabaseUser(null);
  };

  return (
    <BurstCtx.Provider value={triggerBurst}>
    <TmdbKeyCtx.Provider value={{ tmdbKey, setTmdbKey }}>
    <div ref={rootRef} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className="cv-root" style={{ fontFamily: "var(--font-body)", background: "var(--bg)", minHeight: "100vh", maxWidth: "100vw", paddingBottom: "calc(86px + env(safe-area-inset-bottom))", boxSizing: "border-box", position: "relative", color: "var(--ink)" }}>
      <style>{`
        @import url('${FONT_IMPORT}');
        ${THEME_CSS}
        html, body { background: var(--bg); }
        input, textarea, select { color: var(--ink); }
        .halftone { background-image: radial-gradient(color-mix(in srgb, var(--ink) 13%, transparent) 1px, transparent 1.4px); background-size: 7px 7px; }
        .misreg { color: var(--ink); text-shadow: 2px 0 0 color-mix(in srgb, var(--cyan) 53%, transparent), -2px 0 0 color-mix(in srgb, var(--magenta) 53%, transparent); }
        @keyframes marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .marquee-track { animation: marquee 32s linear infinite; white-space: nowrap; }
        .panel:active { transform: translate(2px, 2px); box-shadow: 3px 3px 0 var(--shadow); }
        .tab-btn { border: 2px solid var(--ink); font-family: var(--font-mono); cursor: pointer; }
        .mono { font-family: var(--font-mono); }
        ::-webkit-scrollbar { height: 6px; }
        html, body { margin: 0; }
        .cv-root { overflow-x: hidden; overflow-x: clip; }
        @keyframes tabFade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .page-turn { animation: tabFade 0.16s ease-out; }
        .tab-btn2 { transition: background-color 0.12s ease, color 0.12s ease, transform 0.12s ease, box-shadow 0.12s ease; -webkit-tap-highlight-color: transparent; }
        .tab-btn2:active { transform: scale(0.96); }
        @media (prefers-reduced-motion: reduce) { .page-turn { animation: none; } .tab-btn2 { transition: none; } }
        @keyframes comicBurstText { 0% { transform: scale(0.3) rotate(-8deg); opacity: 0; } 15% { transform: scale(1.25) rotate(4deg); opacity: 1; } 30% { transform: scale(1) rotate(-2deg); opacity: 1; } 78% { transform: scale(1) rotate(0deg); opacity: 1; } 100% { transform: scale(0.9) rotate(0deg); opacity: 0; } }
        .comic-burst-text { animation: comicBurstText 1.05s ease-out forwards; }
        @keyframes inkSplash { 0% { transform: scale(0); opacity: 0.9; } 60% { transform: scale(1.1); opacity: 0.5; } 100% { transform: scale(1.3); opacity: 0; } }
        .ink-splash { animation: inkSplash 1.05s ease-out forwards; }
        @keyframes titleCardIn { 0% { transform: scale(0.85); opacity: 0; } 25% { transform: scale(1.02); opacity: 1; } 40% { transform: scale(1); opacity: 1; } 82% { transform: scale(1); opacity: 1; } 100% { transform: scale(1.04); opacity: 0; } }
        .title-card-anim { animation: titleCardIn 1.5s ease-in-out forwards; }
        @keyframes sheetUp { 0% { transform: translateY(100%); } 100% { transform: translateY(0); } }
        .sheet-up { animation: sheetUp 0.3s ease-out; }
        @keyframes dockPop { 0% { transform: scale(0); opacity: 0; } 60% { transform: scale(1.15); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
        .dock-pop { animation: dockPop 0.32s cubic-bezier(0.2, 0.8, 0.3, 1.3) both; }
      `}</style>

      {showTitleCard && (
        <div className="title-card-anim halftone" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "var(--ink)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "10px" }}>
          <p className="mono" style={{ color: "var(--paper)", fontSize: "13px", letterSpacing: "0.2em" }}>TOONVAULT PRESENTS</p>
          <h1 className="misreg" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(36px, 10vw, 64px)", color: "var(--paper)", margin: 0 }}>
            YOUR DAILY EDITION
          </h1>
        </div>
      )}

      <ComicBurst burst={burst} />

      {/* Masthead */}
      {mode === "profile" && (
      <header className="halftone" style={{ borderBottom: "4px solid var(--ink)", padding: "20px 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <h1 className="misreg" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(32px, 8vw, 52px)", letterSpacing: "1px", margin: 0 }}>
            TOONVAULT
          </h1>
        </div>
        <p className="mono" style={{ fontSize: "13px", marginTop: "6px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>
          your scenes · your moods · your settings
        </p>
      </header>
      )}

      <style>{`
        .glass-nav { background: color-mix(in srgb, var(--bg) 92%, transparent); }
        @supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
          .glass-nav {
            background: color-mix(in srgb, var(--bg) 46%, transparent);
            -webkit-backdrop-filter: blur(24px) saturate(180%);
            backdrop-filter: blur(24px) saturate(180%);
          }
        }
        .glass-nav-btn:active { transform: scale(0.9); }
      `}</style>
      <nav
        aria-label="Main"
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 60,
          display: "flex",
          alignItems: "stretch",
          background: "#000000",
          borderTop: "4px solid #000000",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      >
        {[
          { id: "vault", label: "VAULT", Icon: Clapperboard },
          { id: "tracker", label: "TRACKER", Icon: ListChecks },
          { id: "profile", label: "PROFILE", Icon: UserRound },
        ].map((t, i) => {
          const on = mode === t.id;
          const Icon = t.Icon;
          return (
            <button
              key={t.id}
              onClick={() => (on ? scrollToTopNow() : goTab(t.id))}
              aria-label={t.label}
              aria-current={on ? "page" : undefined}
              className="tab-btn2"
              style={{
                flex: 1,
                height: 60,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
                background: on ? "#FFD400" : "#141418",
                color: on ? "#111111" : "#ffffff",
                border: "none",
                borderLeft: i ? "3px solid #000000" : "none",
                borderRadius: 0,
                padding: 0,
                cursor: "pointer",
              }}
            >
              <Icon size={24} strokeWidth={on ? 2.8 : 2.2} />
              <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: 11, letterSpacing: 0.5 }}>{t.label}</span>
            </button>
          );
        })}
      </nav>

      <div key={mode} className="page-turn">
        {mode === "vault" ? (
          <SceneVault tmdbKey={tmdbKey} setTmdbKey={setTmdbKey} onBurst={(text, color) => triggerBurst(text, color)} />
        ) : mode === "tracker" ? (
          <Tracker tmdbKey={tmdbKey} />
        ) : (
          <ProfileView
            displayName={displayName}
            onNameChange={saveName}
            avatarEmoji={avatarEmoji}
            onEmojiChange={saveAvatarEmoji}
            avatarColor={avatarColor}
            onColorChange={saveAvatarColor}
            memberSince={memberSince}
            theme={theme}
            onThemeChange={changeTheme}
          />
        )}
      </div>

      <footer style={{ borderTop: "3px solid var(--ink)", padding: "14px 16px" }} className="mono">
        <span style={{ fontSize: "11px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
      </footer>
    </div>
    </TmdbKeyCtx.Provider>
    </BurstCtx.Provider>
  );
}

/* ---------------- PLAYGROUND ---------------- */

function SceneThumb({ scene, ratio = "4 / 3" }) {
  if (scene && scene.thumb) {
    return <img src={scene.thumb} alt="" style={{ width: "100%", aspectRatio: ratio, objectFit: "cover", display: "block" }} />;
  }
  return (
    <div style={{ width: "100%", aspectRatio: ratio, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-display)", fontSize: "20px", background: "var(--bg)" }}>
      {scene && scene.kind === "video" ? "VIDEO" : "SCENE"}
    </div>
  );
}

const DARK_INK = "#14140f";
async function drawRecapImage(st) {
  await prepCardFonts();
  const logo = await loadBrandLogo();
  const W = 1080;
  const H = 1920;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  paintCardBackdrop(g, W, H);
  paintCardTitle(g, W, "MY", "RECAP");
  const rows = [
    { label: "SCENES SAVED", value: String(st.total), sub: `${st.videos} clips · ${st.photos} screenshots` },
    { label: "TOP SHOW", value: st.topShow ? st.topShow.name : "None yet", sub: st.topShow ? `${st.topShow.n} scene${st.topShow.n === 1 ? "" : "s"}` : "" },
    { label: "TOP MOOD", value: st.topMood ? `${st.topMood.icon} ${st.topMood.label}` : "None yet", sub: st.topMood ? `${st.topMood.count} scene${st.topMood.count === 1 ? "" : "s"}` : "", fill: st.topMood ? st.topMood.color : null },
    { label: "BRACKET CHAMPION", value: st.champion || "None yet", sub: "" },
  ];
  let y = 400;
  rows.forEach((r) => {
    paintCardPanel(g, 90, y, W - 180, 200, r.fill || "#FAF9F5");
    g.textAlign = "center";
    g.fillStyle = DARK_INK;
    g.font = `bold 30px ${CARD_MONO}`;
    g.fillText(r.label, W / 2, y + 54);
    fitCardText(g, r.value, W - 260, 92, CARD_DISPLAY);
    g.fillText(r.value, W / 2, y + 132);
    if (r.sub) {
      g.font = `bold 28px ${CARD_MONO}`;
      g.fillText(r.sub, W / 2, y + 172);
    }
    y += 232;
  });
  paintBrandFooter(g, W, logo, 1770);
  return c;
}

function RecapTool() {
  const vault = useVaultData();
  const [champion, setChampion] = useState(undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      const raw = await readStorageValue("bracket-last-champion");
      let champ = null;
      try { champ = raw ? JSON.parse(raw) : null; } catch (e) {}
      setChampion(champ);
    })();
  }, []);

  if (!vault.ready || champion === undefined) return <p className="mono" style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>Building your recap…</p>;

  const total = vault.scenes.length;
  const videos = vault.scenes.filter((s) => s.kind === "video" || s.mediaType === "video").length;
  const showCounts = {};
  vault.scenes.forEach((s) => { if (s.showId) showCounts[s.showId] = (showCounts[s.showId] || 0) + 1; });
  const topShowId = Object.keys(showCounts).sort((a, b) => showCounts[b] - showCounts[a])[0];
  const topShowObj = topShowId ? vault.shows.find((s) => s.id === topShowId) : null;
  const topShow = topShowObj ? { name: topShowObj.name, n: showCounts[topShowId], poster: topShowObj.poster || null } : null;
  const mix = moodMixFrom(vault.scenes);
  const topMood = mix.rows[0] || null;
  const champText = champion && champion.label ? champion.label : null;
  const champScene = champion && champion.sceneId ? vault.scenes.find((s) => s.id === champion.sceneId) : null;
  const st = { total, videos, photos: total - videos, topShow, topMood, champion: champText };

  const summaryText = [
    "🎭 MY TOONVAULT RECAP",
    `🎞️ Scenes saved: ${total} (${st.videos} clips · ${st.photos} screenshots)`,
    `📺 Top show: ${topShow ? `${topShow.name} (${topShow.n})` : "None yet"}`,
    `💭 Top mood: ${topMood ? `${topMood.icon} ${topMood.label} (${topMood.count})` : "None yet"}`,
    `🏆 Bracket Battle champion: ${champText || "None yet"}`,
  ].join("\n");

  const copy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(summaryText);
      else throw new Error("no clipboard");
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = summaryText;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (err) { /* ignore */ }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const tile = { background: "#FAF9F5", border: "3px solid #14140f", padding: "10px", minWidth: 0 };
  const tileLabel = { fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", opacity: 0.65, marginBottom: "6px" };

  return (
    <div>
      <div style={{ border: "3px solid var(--ink)", boxShadow: "5px 5px 0 var(--ink)", background: "var(--yellow)", color: "#14140f", padding: "16px", marginBottom: "16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "14px" }}>
          <img src={LOGO_SRC} alt="" width={44} height={44} style={{ borderRadius: "10px", border: "2px solid #14140f", display: "block" }} />
          <div>
            <p className="mono" style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.12em", opacity: 0.7 }}>MY RECAP</p>
            <p style={{ fontFamily: "var(--font-display)", fontSize: "26px", lineHeight: 1, letterSpacing: "1px" }}>TOONVAULT</p>
          </div>
        </div>

        <div style={{ ...tile, display: "flex", alignItems: "center", gap: "14px", marginBottom: "10px" }}>
          <span style={{ fontFamily: "var(--font-display)", fontSize: "54px", lineHeight: 1 }}>{total}</span>
          <div className="mono" style={{ fontSize: "12px", lineHeight: 1.5 }}>
            <div style={{ fontWeight: 700 }}>scenes saved</div>
            <div>{st.videos} clips · {st.photos} screenshots</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
          <div style={tile}>
            <p className="mono" style={tileLabel}>TOP SHOW</p>
            {topShow && topShow.poster && (
              <img src={topShow.poster} alt="" style={{ width: "100%", maxHeight: "92px", objectFit: "cover", border: "2px solid #14140f", marginBottom: "6px", display: "block" }} />
            )}
            <p style={{ fontWeight: 800, fontSize: "14px", lineHeight: 1.2, overflowWrap: "anywhere" }}>{topShow ? topShow.name : "None yet"}</p>
            {topShow && <p className="mono" style={{ fontSize: "11px", marginTop: "2px" }}>{topShow.n} scene{topShow.n === 1 ? "" : "s"}</p>}
          </div>
          <div style={{ ...tile, background: topMood ? topMood.color : "#FAF9F5" }}>
            <p className="mono" style={tileLabel}>TOP MOOD</p>
            {topMood ? (
              <>
                <p style={{ fontSize: "34px", lineHeight: 1, marginBottom: "4px" }}>{topMood.icon}</p>
                <p style={{ fontWeight: 800, fontSize: "14px", lineHeight: 1.2 }}>{topMood.label}</p>
                <p className="mono" style={{ fontSize: "11px", marginTop: "2px" }}>{topMood.count} scene{topMood.count === 1 ? "" : "s"}</p>
              </>
            ) : (
              <p style={{ fontWeight: 800, fontSize: "14px" }}>None yet</p>
            )}
          </div>
        </div>

        <div style={{ ...tile, display: "flex", alignItems: "center", gap: "12px" }}>
          {champScene && (
            <div style={{ width: "64px", border: "2px solid #14140f", lineHeight: 0, flexShrink: 0 }}>
              <SceneThumb scene={champScene} />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <p className="mono" style={tileLabel}>🏆 BRACKET CHAMPION</p>
            <p style={{ fontWeight: 800, fontSize: "14px", lineHeight: 1.2, overflowWrap: "anywhere" }}>{champText || "None yet"}</p>
          </div>
        </div>

      </div>

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
        <ShareImageButton make={() => drawRecapImage(st)} filename={`toonvault-recap-${dateKey(new Date())}.png`} title="My ToonVault Recap" text="My ToonVault Recap" />
        <button onClick={copy} className="mono" style={{ padding: "10px 16px", border: "2px solid var(--ink)", background: copied ? "var(--green)" : "var(--paper)", color: copied ? "var(--paper)" : "var(--ink)", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}>
          {copied ? "Copied!" : "Copy text"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- Share-card drawing helpers (mood mix + recap) ---------------- */

const CARD_DISPLAY = "Bangers, Impact, sans-serif";
const CARD_MONO = "'Space Mono', monospace";

async function prepCardFonts() {
  try {
    await Promise.all([document.fonts.load("96px Bangers"), document.fonts.load("bold 32px 'Space Mono'")]);
  } catch (e) { /* fonts unavailable: fall back */ }
}

function paintCardBackdrop(g, W, H) {
  g.fillStyle = "#FFD93B";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(20,20,15,0.09)";
  for (let y = 18; y < H; y += 36) for (let x = 18; x < W; x += 36) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
}

function paintCardTitle(g, W, kicker, title) {
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = DARK_INK;
  g.font = `bold 38px ${CARD_MONO}`;
  g.fillText(kicker, W / 2, 170);
  g.font = `150px ${CARD_DISPLAY}`;
  g.fillText(title, W / 2, 316);
}

function paintCardPanel(g, x, y, w, h, fill = "#FAF9F5") {
  g.fillStyle = DARK_INK;
  g.fillRect(x + 14, y + 14, w, h);
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
  g.strokeStyle = DARK_INK;
  g.lineWidth = 8;
  g.strokeRect(x, y, w, h);
}

function fitCardText(g, text, maxW, startPx, family) {
  let fs = startPx;
  g.font = `${fs}px ${family}`;
  while (g.measureText(text).width > maxW && fs > 36) { fs -= 4; g.font = `${fs}px ${family}`; }
}

function paintBrandFooter(g, W, logo, y) {
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `64px ${CARD_DISPLAY}`;
  if ("letterSpacing" in g) g.letterSpacing = "4px";
  const nameW = g.measureText(APP_NAME.toUpperCase()).width;
  const ls = logo ? 100 : 0;
  const gap = logo ? 22 : 0;
  const x0 = (W - (ls + gap + nameW)) / 2;
  drawBrandLogo(g, logo, x0, y, ls);
  g.fillStyle = DARK_INK;
  g.fillText(APP_NAME.toUpperCase(), x0 + ls + gap, y + 56);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
}

async function shareCanvasImage(canvas, filename, title, text) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("render failed");
  const file = new File([blob], filename, { type: "image/png" });
  return shareFile(file, { title, text });
}

function ShareImageButton({ make, filename, title, text, label = "Share as image" }) {
  const [status, setStatus] = useState("idle");
  const go = async () => {
    setStatus("working");
    try {
      const canvas = await make();
      const r = await shareCanvasImage(canvas, filename, title, text);
      if (r === "cancelled") setStatus("idle");
      else { setStatus("done"); setTimeout(() => setStatus("idle"), 2200); }
    } catch (e) {
      console.error(e);
      setStatus("error");
      setTimeout(() => setStatus("idle"), 2500);
    }
  };
  return (
    <button
      onClick={go}
      disabled={status === "working"}
      className="mono"
      style={{ padding: "10px 16px", border: "2px solid var(--ink)", background: status === "done" ? "var(--green)" : "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
    >
      <Share2 size={14} /> {status === "working" ? "Rendering…" : status === "done" ? "Done!" : status === "error" ? "Couldn't share" : label}
    </button>
  );
}

/* ---------------- Mood mix (counted from moods tagged in Scene Vault) ---------------- */

function moodMixFrom(scenes) {
  const counts = {};
  const seen = new Map();
  scenes.forEach((s) => {
    if (!s.mood) return;
    counts[s.mood] = (counts[s.mood] || 0) + 1;
    if (!seen.has(s.mood)) {
      const m = moodOnScene(s) || SCENE_MOODS.find((x) => x.id === s.mood);
      if (m) seen.set(s.mood, m);
    }
  });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const rows = [...seen.values()]
    .filter((m) => counts[m.id])
    .map((m) => ({ ...m, count: counts[m.id], percent: Math.round((counts[m.id] / total) * 100) }))
    .sort((a, b) => b.count - a.count);
  return { rows, total };
}

const fmtBytes = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(2) + " GB" : n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(0, Math.round(n / 1024)) + " KB");

function StorageCard() {
  const vault = useVaultData();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const measure = async () => {
    const out = { dataChars: 0, clipBytes: 0, clips: 0, noFile: 0, cache: 0, used: 0, quota: 0 };
    try {
      const l = await storage.list(undefined, false);
      for (const k of (l && l.keys) || []) {
        try {
          const r = await storage.get(k, false);
          if (r && typeof r.value === "string") out.dataChars += k.length + r.value.length;
        } catch (e) {}
      }
    } catch (e) {}
    for (const sc of vault.scenes) {
      if (!(sc.kind === "video" || sc.mediaType === "video")) continue;
      const b = await getClipBlob(sc.id);
      if (b) { out.clips++; out.clipBytes += b.size || 0; } else out.noFile++;
    }
    out.cache = await shareCacheBytes();
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        out.used = e.usage || 0;
        out.quota = e.quota || 0;
      }
    } catch (e) {}
    setInfo(out);
  };
  useEffect(() => {
    if (vault.ready) measure();
  }, [vault.ready]);

  const clearCache = async () => {
    setBusy(true);
    await cleanShareCache({ olderThanMs: 0 });
    await measure();
    setMsg("Share cache cleared.");
    setBusy(false);
  };
  const removeClips = async () => {
    const ok = window.confirm(
      "Remove the video files from inside ToonVault?\n\nYour scenes, thumbnails, moods and episode tags stay. Only the app's copy of each video is deleted. If your original recordings are still in your gallery (or you made a full backup), you can bring the videos back with RESTORE CLIPS. If not, they're gone for good."
    );
    if (!ok) return;
    setBusy(true);
    let n = 0;
    for (const sc of vault.scenes) {
      if (sc.kind === "video" || sc.mediaType === "video") { await deleteClipBlob(sc.id); n++; }
    }
    await measure();
    setMsg(`Removed the app's copy of ${n} video${n === 1 ? "" : "s"}.`);
    setBusy(false);
  };

  const row = { display: "flex", justifyContent: "space-between", gap: "10px", padding: "7px 0", borderBottom: "1px dashed color-mix(in srgb, var(--ink) 25%, transparent)", fontSize: "13px" };
  const dataMB = info ? (info.dataChars * 2) / 1048576 : 0;
  const btnStyle = { padding: "8px 12px", border: "2px solid var(--ink)", background: "var(--paper)", color: "var(--ink)", fontWeight: 700, fontSize: "12px", cursor: "pointer" };
  return (
    <div>
      {!info ? (
        <p className="mono" style={{ fontSize: "12px" }}>Measuring…</p>
      ) : (
        <>
          <div style={row}><span>Scenes, thumbnails &amp; tags</span><b className="mono" style={{ color: dataMB > 4 ? "var(--red)" : "inherit" }}>{fmtBytes(info.dataChars * 2)}</b></div>
          <div style={row}><span>Videos stored in the app</span><b className="mono">{info.clips} · {fmtBytes(info.clipBytes)}</b></div>
          {info.noFile > 0 && <div style={row}><span>Clips with no video file</span><b className="mono">{info.noFile}</b></div>}
          <div style={row}><span>Share leftovers (temporary)</span><b className="mono">{fmtBytes(info.cache)}</b></div>
          {info.quota > 0 && <div style={row}><span>All app storage used / allowed</span><b className="mono">{fmtBytes(info.used)} / {fmtBytes(info.quota)}</b></div>}
          {storageBackend() === "localstorage" && dataMB > 4 && (
            <p className="mono" style={{ fontSize: "11px", color: "var(--red)", marginTop: "10px", lineHeight: 1.4 }}>
              The scene data is close to the limit the app can keep. If you see STORAGE FULL!, new scenes can't be saved until space is freed.
            </p>
          )}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px" }}>
            <button onClick={clearCache} disabled={busy} className="mono" style={btnStyle}>Clear share leftovers</button>
            <button onClick={removeClips} disabled={busy || info.clips === 0} className="mono" style={{ ...btnStyle, opacity: info.clips === 0 ? 0.5 : 1 }}>Remove videos from the app…</button>
          </div>
          {msg && <p className="mono" style={{ fontSize: "12px", marginTop: "8px" }}>{msg}</p>}
        </>
      )}
    </div>
  );
}


const CLIP_EXT = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-matroska": "mkv", "video/3gpp": "3gp" };
const CLIP_MIME = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", "3gp": "video/3gpp" };
// Each backup file stays around this size so a big library is saved in manageable parts.
const PART_BYTES = (typeof window !== "undefined" && window.__TV_PART_BYTES) || 350 * 1024 * 1024;

async function keepAwake() {
  try {
    if (navigator.wakeLock && navigator.wakeLock.request) return await navigator.wakeLock.request("screen");
  } catch (e) { /* not supported */ }
  return null;
}

function planParts(list) {
  const parts = [];
  let cur = { items: [], bytes: 0 };
  for (const it of list) {
    if (cur.items.length && cur.bytes + it.size > PART_BYTES) { parts.push(cur); cur = { items: [], bytes: 0 }; }
    cur.items.push(it);
    cur.bytes += it.size;
  }
  parts.push(cur); // the last one, or a data-only part when there are no clips
  return parts;
}

function BackupTool() {
  const vault = useVaultData();
  const [clipInfo, setClipInfo] = useState(null);
  const [plan, setPlan] = useState(null);
  const [done, setDone] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [exportStatus, setExportStatus] = useState("idle");
  const [importStatus, setImportStatus] = useState("idle");
  const [importMsg, setImportMsg] = useState("");

  useEffect(() => {
    if (!vault.ready) return;
    (async () => {
      const list = [];
      let videoScenes = 0;
      for (const sc of vault.scenes) {
        if (!(sc.kind === "video" || sc.mediaType === "video")) continue;
        videoScenes++;
        const b = await getClipBlob(sc.id);
        if (b) list.push({ id: sc.id, size: b.size || 0, type: b.type || "video/mp4", ext: CLIP_EXT[b.type] || "mp4" });
      }
      setClipInfo({ n: list.length, bytes: list.reduce((a, c) => a + c.size, 0), videoScenes, list });
    })();
  }, [vault.ready]);

  const collectData = async () => {
    const listRes = await storage.list(undefined, false);
    const keys = listRes && listRes.keys ? listRes.keys : [];
    const data = {};
    for (const key of keys) {
      try {
        const res = await storage.get(key, false);
        if (res) data[key] = res.value;
      } catch (e) {}
    }
    return data;
  };

  const exportBackup = async () => {
    setExportStatus("working");
    try {
      const data = await collectData();
      const payload = { app: "ToonVault", exportedAt: new Date().toISOString(), data };
      const file = new File([JSON.stringify(payload, null, 2)], `toonvault-backup-${dateKey(new Date())}.json`, { type: "application/json" });
      const result = await shareFile(file, { title: "ToonVault Backup" });
      if (result === "cancelled") {
        setExportStatus("idle");
      } else {
        setExportStatus("done");
        setTimeout(() => setExportStatus("idle"), 2500);
      }
    } catch (e) {
      console.error(e);
      setExportStatus("idle");
    }
  };

  const startPlan = () => {
    setErr("");
    setMsg("");
    setDone({});
    setPlan(planParts(clipInfo ? clipInfo.list : []));
  };

  // One part at a time: build it, hand it to the share sheet, tick it off. Safe to stop and carry on later.
  const savePart = async (k) => {
    setBusy(true);
    setErr("");
    const lock = await keepAwake();
    try {
      const part = plan[k - 1];
      const entries = [];
      if (k === 1) {
        setMsg("Collecting your data…");
        const data = await collectData();
        const payload = {
          app: "ToonVault",
          exportedAt: new Date().toISOString(),
          data,
          clips: clipInfo.list.map((c) => ({ id: c.id, file: `clips/${c.id}.${c.ext}`, type: c.type })),
          parts: plan.length,
        };
        entries.push({ name: "backup.json", blob: new Blob([JSON.stringify(payload)], { type: "application/json" }) });
      }
      for (let i = 0; i < part.items.length; i++) {
        const it = part.items[i];
        setMsg(`Part ${k}: reading clip ${i + 1} of ${part.items.length}…`);
        const blob = await getClipBlob(it.id);
        if (blob) entries.push({ name: `clips/${it.id}.${it.ext}`, blob });
      }
      const zip = await buildZip(entries, (i, n) => setMsg(`Part ${k}: packing ${i + 1} of ${n}…`));
      const file = new File([zip], `toonvault-backup-${dateKey(new Date())}-part${k}of${plan.length}.zip`, { type: "application/zip" });
      setMsg(`Part ${k}: copying ${fmtBytes(zip.size)} so you can save it…`);
      const result = await shareFile(file, {
        title: `ToonVault backup, part ${k} of ${plan.length}`,
        nativeOnly: true,
        onProgress: (w, t) => setMsg(`Part ${k}: copying ${fmtBytes(w)} of ${fmtBytes(t)}…`),
      });
      if (result === "cancelled") {
        setMsg(`Part ${k} wasn't saved. Tap it again when you're ready.`);
      } else if (result === "failed") {
        setErr(`Couldn't copy part ${k}. Free up some space (about ${fmtBytes(zip.size * 2)}) and try this part again.`);
        setMsg("");
      } else {
        setDone((d) => ({ ...d, [k]: true }));
        setMsg(`Part ${k} saved.`);
      }
    } catch (e) {
      console.error(e);
      setErr((e && e.message) || "Something went wrong building this part.");
      setMsg("");
    } finally {
      if (lock && lock.release) lock.release().catch(() => {});
      setBusy(false);
    }
  };

  // Accepts one or many files: a .json backup, or one or more .zip parts.
  const importBackup = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setImportStatus("working");
    setImportMsg("Reading the files…");
    try {
      const zips = [];
      let payload = null;
      for (const f of files) {
        if (await looksLikeZip(f)) {
          const z = await readZip(f);
          zips.push(z);
          if (!payload && z.has("backup.json")) payload = JSON.parse(await (await z.blob("backup.json")).text());
        } else if (!payload) {
          payload = JSON.parse(await f.text());
        }
      }
      let dataRestored = false;
      if (payload) {
        const data = payload.data || payload;
        for (const key of Object.keys(data)) {
          try { await storage.set(key, data[key], false); } catch (err) {}
        }
        dataRestored = true;
      }
      let restored = 0;
      for (let zi = 0; zi < zips.length; zi++) {
        const z = zips[zi];
        const names = z.names().filter((n) => n.startsWith("clips/"));
        for (let i = 0; i < names.length; i++) {
          setImportMsg(`Restoring clips: file ${zi + 1} of ${zips.length}, clip ${i + 1} of ${names.length}…`);
          const base = names[i].slice(6);
          const dot = base.lastIndexOf(".");
          const id = dot > 0 ? base.slice(0, dot) : base;
          const type = CLIP_MIME[dot > 0 ? base.slice(dot + 1) : ""] || "video/mp4";
          const blob = await z.blob(names[i], type);
          const ok = await saveClipBlob(id, new File([blob], base, { type }));
          if (ok) restored++;
        }
      }
      if (!dataRestored && restored === 0) throw new Error("Nothing to restore in those files.");
      setImportMsg(`${dataRestored ? "Restored your data" : "No scene data in these files"}${zips.length ? ` and ${restored} video clip${restored === 1 ? "" : "s"}` : ""}.${!dataRestored && zips.length ? " Pick the part that holds the data (part 1) too." : ""}`);
      setImportStatus("done");
      setTimeout(() => setImportStatus("idle"), 8000);
    } catch (err) {
      console.error(err);
      setImportMsg((err && err.message) || "");
      setImportStatus("error");
      setTimeout(() => setImportStatus("idle"), 6000);
    }
  };

  const muted = { fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" };
  const big = clipInfo && clipInfo.bytes > 1024 * 1024 * 1024;
  return (
    <div>
      <p style={{ ...muted, fontSize: "14px", marginBottom: "14px", lineHeight: 1.4 }}>
        Scenes, shows, moods (including your own), episode tags and theme live only on this device. The small backup keeps all of that in seconds. The full backup also packs your video clips.
      </p>
      <button
        onClick={exportBackup}
        disabled={exportStatus === "working"}
        className="mono"
        style={{ padding: "10px 16px", border: "2px solid var(--ink)", background: exportStatus === "done" ? "var(--green)" : "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}
      >
        <Download size={14} /> {exportStatus === "working" ? "Building…" : exportStatus === "done" ? "Ready!" : "Small backup, no videos (.json)"}
      </button>
      <p className="mono" style={{ ...muted, marginBottom: "18px" }}>Your original recordings stay in your gallery, and RESTORE CLIPS in Scene Vault matches them back by file name.</p>

      {clipInfo && (
        <p className="mono" style={{ fontSize: "12px", marginBottom: "10px", color: clipInfo.n === 0 && clipInfo.videoScenes > 0 ? "var(--red)" : "inherit", lineHeight: 1.4 }}>
          {clipInfo.n > 0
            ? `${clipInfo.n} video clip${clipInfo.n === 1 ? "" : "s"} stored in the app (${fmtBytes(clipInfo.bytes)}).`
            : clipInfo.videoScenes > 0
              ? `No video files are stored in the app right now (${clipInfo.videoScenes} clip scene${clipInfo.videoScenes === 1 ? "" : "s"} have only a thumbnail). Use RESTORE CLIPS in Scene Vault first.`
              : "No video clips saved yet."}
          {big ? " That's a lot: the small backup plus your gallery originals is much faster than copying it all." : ""}
        </p>
      )}
      {!plan ? (
        <button
          onClick={startPlan}
          disabled={!clipInfo}
          className="mono"
          style={{ padding: "8px 14px", border: "2px solid var(--ink)", background: "var(--paper)", color: "var(--ink)", fontWeight: 700, fontSize: "12px", cursor: "pointer", marginBottom: "16px", display: "flex", alignItems: "center", gap: "6px" }}
        >
          <Download size={13} /> Full backup with videos…
        </button>
      ) : (
        <div style={{ border: "2px solid var(--ink)", padding: "12px", marginBottom: "16px" }}>
          <p className="mono" style={{ fontSize: "12px", fontWeight: 700, marginBottom: "6px" }}>
            {plan.length === 1 ? "1 file" : `${plan.length} parts of about ${fmtBytes(PART_BYTES)}`}
          </p>
          <p className="mono" style={{ ...muted, marginBottom: "10px", lineHeight: 1.4 }}>
            Tap each part, choose where to save it (Drive, Files…) and keep the screen on while it copies. You can stop and carry on later. Free space needed: about twice the part size.
          </p>
          <div style={{ display: "grid", gap: "8px" }}>
            {plan.map((p, i) => (
              <button
                key={i}
                onClick={() => savePart(i + 1)}
                disabled={busy}
                className="mono"
                style={{ textAlign: "left", padding: "8px 10px", border: "2px solid var(--ink)", background: done[i + 1] ? "var(--green)" : "var(--paper)", color: done[i + 1] ? "var(--paper)" : "var(--ink)", fontSize: "12px", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}
              >
                {done[i + 1] ? "✓ " : ""}Part {i + 1} of {plan.length}: {p.items.length} clip{p.items.length === 1 ? "" : "s"}, {fmtBytes(p.bytes)}{i === 0 ? " + your data" : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      {msg && <p className="mono" style={{ ...muted, marginBottom: "10px" }}>{msg}</p>}
      {err && <p className="mono" style={{ fontSize: "12px", color: "var(--red)", marginBottom: "10px" }}>{err}</p>}

      <div style={{ borderTop: "2px dashed color-mix(in srgb, var(--ink) 33%, transparent)", paddingTop: "18px" }}>
        <p style={{ fontSize: "13px", fontWeight: 700, marginBottom: "6px" }}>Restore from backup files (.zip parts or .json)</p>
        <p className="mono" style={{ ...muted, marginBottom: "8px" }}>You can select several parts at once.</p>
        <input type="file" multiple accept=".zip,.json,application/zip,application/json,text/plain,*/*" onChange={importBackup} className="mono" style={{ fontSize: "12px" }} />
        {importStatus === "working" && <p className="mono" style={{ ...muted, marginTop: "8px" }}>{importMsg || "Restoring…"}</p>}
        {importStatus === "done" && <p className="mono" style={{ ...muted, marginTop: "8px", color: "var(--green)" }}>{importMsg} Open Scene Vault to see it.</p>}
        {importStatus === "error" && <p className="mono" style={{ ...muted, marginTop: "8px", color: "var(--red)" }}>That didn't look like a valid backup.{importMsg ? ` (${importMsg})` : ""}</p>}
      </div>
    </div>
  );
}

function TmdbKeyField() {
  const { tmdbKey, setTmdbKey } = useTmdbKeyCtx();
  const [draft, setDraft] = useState(tmdbKey || "");
  const [status, setStatus] = useState("idle"); // idle | testing | ok | error
  const [message, setMessage] = useState("");

  useEffect(() => { setDraft(tmdbKey || ""); }, [tmdbKey]);

  const cleaned = draft.replace(/\s+/g, "");

  const saveAndTest = async () => {
    if (!cleaned) { await setTmdbKey(""); setStatus("idle"); setMessage(""); return; }
    await setTmdbKey(cleaned);
    setDraft(cleaned);
    setStatus("testing");
    setMessage("");
    try {
      await searchTV(cleaned, "Avatar");
      setStatus("ok");
    } catch (e) {
      setStatus("error");
      setMessage(e && e.message ? e.message : "Couldn't reach TMDb.");
    }
  };

  return (
    <div style={{ marginBottom: "20px" }}>
      <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>TMDB API KEY</p>
      <div style={{ display: "flex", gap: "8px" }}>
        <input
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setStatus("idle"); }}
          placeholder="Paste your TMDb key"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="mono"
          style={{ flex: 1, minWidth: 0, padding: "9px", border: "2px solid var(--ink)", fontSize: "13px" }}
        />
        <button
          onClick={saveAndTest}
          disabled={status === "testing"}
          className="mono"
          style={{ padding: "9px 14px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", whiteSpace: "nowrap" }}
        >
          <KeyRound size={14} /> {status === "testing" ? "Testing…" : "Save & test"}
        </button>
      </div>
      {status === "ok" && <p className="mono" style={{ fontSize: "12px", color: "var(--green)", fontWeight: 700, marginTop: "8px" }}>✅ Key works and is saved.</p>}
      {status === "error" && <p className="mono" style={{ fontSize: "12px", color: "var(--red)", marginTop: "8px" }}>❌ {message} Saved anyway; double-check the key on themoviedb.org → Settings → API.</p>}
      {status === "idle" && <p className="mono" style={{ fontSize: "10px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginTop: "6px" }}>Free key from themoviedb.org → Settings → API. Spaces are removed automatically.</p>}
    </div>
  );
}

function ProfileView({ displayName, onNameChange, avatarEmoji, onEmojiChange, avatarColor, onColorChange, memberSince, theme, onThemeChange }) {
  const vault = useVaultData();
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);
  const [pickerOpen, setPickerOpen] = useState(false);
  useBackLayer(pickerOpen, () => setPickerOpen(false));

  return (
    <main style={{ padding: "16px" }}>
      <div style={{ ...panelStyle, padding: "20px" }}>
        <div style={{ textAlign: "center", marginBottom: "18px" }}>
          <div style={{ position: "relative", display: "inline-block" }}>
            <div
              onClick={() => setPickerOpen((p) => !p)}
              style={{ width: "84px", height: "84px", borderRadius: "50%", border: "3px solid var(--ink)", background: ACCENTS[avatarColor] || "var(--yellow)", fontSize: "38px", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto", cursor: "pointer", boxShadow: "3px 3px 0 var(--shadow)" }}
            >
              {avatarEmoji}
            </div>
            <div style={{ position: "absolute", bottom: "-2px", right: "-2px", background: "var(--ink)", borderRadius: "50%", width: "26px", height: "26px", display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid var(--paper)" }}>
              <Pencil size={12} color="var(--paper)" />
            </div>
          </div>

          {pickerOpen && (
            <div style={{ marginTop: "12px", padding: "12px", border: "2px solid var(--ink)", background: "var(--bg)", textAlign: "left" }}>
              <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>PICK AN EMOJI</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" }}>
                {AVATAR_EMOJIS.map((e) => (
                  <button key={e} onClick={() => onEmojiChange(e)} style={{ borderRadius: "50%", fontSize: "22px", width: "38px", height: "38px", border: e === avatarEmoji ? "2px solid var(--ink)" : "1px solid color-mix(in srgb, var(--ink) 33%, transparent)", background: "var(--paper)", cursor: "pointer" }}>
                    {e}
                  </button>
                ))}
              </div>
              <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>PICK A COLOR</p>
              <div style={{ display: "flex", gap: "8px" }}>
                {AVATAR_COLORS.map((c) => (
                  <button key={c} onClick={() => onColorChange(c)} style={{ width: "28px", height: "28px", borderRadius: "50%", background: ACCENTS[c], border: c === avatarColor ? "3px solid var(--ink)" : "1px solid color-mix(in srgb, var(--ink) 33%, transparent)", cursor: "pointer" }} />
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: "12px" }}>
            {editingName ? (
              <div style={{ display: "flex", gap: "6px", justifyContent: "center" }}>
                <input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="mono"
                  style={{ padding: "6px 10px", border: "2px solid var(--ink)", fontSize: "15px", textAlign: "center" }}
                  autoFocus
                />
                <button
                  onClick={() => { onNameChange(nameDraft.trim() || "Guest"); setEditingName(false); }}
                  className="mono"
                  style={{ padding: "6px 12px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer" }}
                >
                  Save
                </button>
              </div>
            ) : (
              <p style={{ fontWeight: 800, fontSize: "20px", cursor: "pointer" }} onClick={() => { setNameDraft(displayName); setEditingName(true); }}>
                {displayName} <Pencil size={14} style={{ verticalAlign: "2px", opacity: 0.5 }} />
              </p>
            )}
            <p className="mono" style={{ fontSize: "11px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginTop: "4px" }}>Member since {memberSince || "today"}</p>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", marginBottom: "20px" }}>
          {[{ n: vault.ready ? vault.scenes.length : "…", l: "scenes" }, { n: vault.ready ? vault.shows.length : "…", l: "shows" }, { n: vault.ready ? vault.scenes.filter((s) => s.mood).length : "…", l: "mood-tagged" }].map((t) => (
            <div key={t.l} style={{ border: "2px solid var(--ink)", padding: "10px", textAlign: "center", background: "var(--paper)" }}>
              <p style={{ fontWeight: 800, fontSize: "18px" }}>{t.n}</p>
              <p className="mono" style={{ fontSize: "10px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>{t.l}</p>
            </div>
          ))}
        </div>

        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "10px" }}>THEME</p>
        <div style={{ marginBottom: "22px" }}>
          <ThemePicker theme={theme} onChange={onThemeChange} />
        </div>

        <TmdbKeyField />

        <div style={{ borderTop: "2px dashed color-mix(in srgb, var(--ink) 33%, transparent)", paddingTop: "20px", marginTop: "8px" }}>
          <span style={tag("magenta")}>RECAP CARD</span>
          <div style={{ marginTop: "14px", marginBottom: "24px" }}><RecapTool /></div>
        </div>

        <div style={{ borderTop: "2px dashed color-mix(in srgb, var(--ink) 33%, transparent)", paddingTop: "20px" }}>
          <span style={tag("cyan")}>STORAGE</span>
          <div style={{ marginTop: "14px", marginBottom: "24px" }}><StorageCard /></div>
        </div>

        <div style={{ borderTop: "2px dashed color-mix(in srgb, var(--ink) 33%, transparent)", paddingTop: "20px" }}>
          <span style={tag("yellow")}>BACKUP & RESTORE</span>
          <div style={{ marginTop: "14px" }}><BackupTool /></div>
        </div>
      </div>
    </main>
  );
}
