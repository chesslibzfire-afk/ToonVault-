import { useState, useEffect, createContext, useContext } from "react";
import { createPortal } from "react-dom";
import { storage } from "./storage";
import { THEMES, THEME_CSS, FONT_IMPORT, ThemePicker, resolveTheme, initialTheme, applyTheme } from "./themes";
import { configureSupabase, isConfigured, signUpWithEmail, signInWithEmail, signOut as supabaseSignOut, onAuthChange, getCurrentUser } from "./supabase";
import { searchTV, posterUrl, discoverByGenre } from "./tmdb";
import SceneVault from "./SceneVaultV7";
import { useVaultData, SCENE_MOODS } from "./vaultData";
import {
  RotateCw, ArrowLeft, Trash2, Check, Trophy, Skull, Share2, X, PlusCircle, Download, KeyRound, User, Pencil, Crown,
} from "lucide-react";

function scrollToTopNow() {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch (e) {
    window.scrollTo(0, 0);
  }
}

const ACCENTS_RAW = { cyan: "#00AEEF", magenta: "#EC008C", yellow: "#FFC700", red: "#E31E24", riddle: "#00A651" }; // for canvas exports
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

const WHEEL_SHOWS = ["Tom and Jerry", "Scooby-Doo", "DuckTales", "Adventure Time", "Gravity Falls", "Steven Universe", "Rick and Morty", "Amphibia"];
/* ---------------- PLAYGROUND DATA: SET 2 ---------------- */

const BRACKET_POOLS = {
  cartoons: ["Tom and Jerry", "Scooby-Doo", "Avatar: The Last Airbender", "SpongeBob SquarePants", "Adventure Time", "Gravity Falls", "Steven Universe", "Rick and Morty", "DuckTales", "The Simpsons", "Teen Titans", "Amphibia", "The Owl House", "Danny Phantom", "Looney Tunes", "He-Man and the Masters of the Universe"],
  villains: ["The Joker", "Lex Luthor", "Darkseid", "Ra's al Ghul", "Thanos", "Magneto", "Doctor Doom", "Loki", "Green Goblin", "Ultron", "Bane", "Two-Face", "Venom", "Red Skull", "Brainiac", "Kingpin"],
};

const BRACKET_CATEGORIES = [
  { id: "scenes", label: "🎞️ My Saved Scenes" },
  { id: "cartoons", label: "Cartoons" },
  { id: "villains", label: "Marvel vs DC" },
];

const MOOD_HUB = [
  {
    id: "nostalgic",
    label: "Nostalgic Melancholy",
    emoji: "🌇",
    accent: "magenta",
    genreIds: "16,18",
    pool: [
      { show: "Adventure Time", episode: "S1E1 \u2013 \"Slumber Party Panic\"", badge: "Serialized \u2022 Start From Season 1", why: "Opens the whole post-apocalyptic world of Ooo with just enough wonder to feel bittersweet." },
      { show: "Gravity Falls", episode: "S1E1 \u2013 \"Tourist Trapped\"", badge: "Serialized \u2022 Start From Season 1", why: "A summer that's ending before it even begins \u2014 built-in nostalgia." },
      { show: "Avatar: The Last Airbender", episode: "S1E1 \u2013 \"The Boy in the Iceberg\"", badge: "Serialized \u2022 Start From Season 1", why: "A century lost and a world to relearn \u2014 melancholy is baked into the premise." },
      { show: "DuckTales (1987)", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Saturday-morning comfort with a little wistfulness for a simpler era." },
    ],
  },
  {
    id: "cozy",
    label: "Cozy Comfort",
    emoji: "\u2615",
    accent: "yellow",
    genreIds: "16,10751",
    pool: [
      { show: "SpongeBob SquarePants", episode: "S1E1 \u2013 \"Help Wanted\"", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Low-stakes, high-warmth, and endlessly rewatchable." },
      { show: "Amphibia", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Start From Season 1", why: "A gentle found-family story that never rushes its warmth." },
      { show: "Steven Universe", episode: "S1E1 \u2013 \"Gem Glow\"", badge: "Serialized \u2022 Start From Season 1", why: "Soft edges, soft colors, soft stakes \u2014 comfort food animation." },
      { show: "Tom and Jerry", episode: "Any classic short", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Zero plot homework, just a familiar slapstick rhythm." },
    ],
  },
  {
    id: "adrenaline",
    label: "Adrenaline Rush",
    emoji: "\u26a1",
    accent: "red",
    genreIds: "16,10759",
    pool: [
      { show: "Avatar: The Last Airbender", episode: "S1E20 \u2013 \"The Siege of the North\"", badge: "Serialized \u2022 Prior Context Recommended", why: "The first season's all-out war finale \u2014 non-stop momentum." },
      { show: "Justice League", episode: "S1E1 \u2013 \"Secret Origins\"", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Seven heroes, one alien invasion, immediate stakes." },
      { show: "X-Men '97", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Some Prior Context Helpful", why: "Picks up mid-legacy and doesn't slow down for anyone." },
      { show: "Teen Titans", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Five heroes, one fight, right out of the gate." },
    ],
  },
  {
    id: "goofy",
    label: "Goofy Chaos",
    emoji: "\ud83e\udd2a",
    accent: "cyan",
    genreIds: "16,35",
    pool: [
      { show: "Looney Tunes", episode: "Any classic short", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Gag-a-minute chaos with zero continuity to track." },
      { show: "Rick and Morty", episode: "S1E1 \u2013 \"Pilot\"", badge: "Standalone Enough \u2022 Light Serialization", why: "Interdimensional chaos from the cold open onward." },
      { show: "He-Man and the Masters of the Universe", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Big, loud, and delightfully over-the-top from minute one." },
      { show: "Harley Quinn", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Some Prior Context Helpful", why: "Unhinged energy with real emotional whiplash underneath." },
    ],
  },
  {
    id: "mindbending",
    label: "Mind-Bending Wonder",
    emoji: "\ud83c\udf00",
    accent: "magenta",
    genreIds: "16,10765",
    pool: [
      { show: "Rick and Morty", episode: "S1E8 \u2013 \"Rixty Minutes\"", badge: "Serialized \u2022 Prior Context Helpful", why: "Peak multiverse-brain, in the best way." },
      { show: "Gravity Falls", episode: "S2E18\u201320 \u2013 \"Weirdmageddon\"", badge: "Serialized \u2022 Prior Context Recommended", why: "Reality-bending stakes that pay off a whole show's worth of mystery." },
      { show: "Steven Universe", episode: "S1E52 \u2013 \"Jail Break\"", badge: "Serialized \u2022 Prior Context Recommended", why: "The moment the show reveals what fusion really means." },
      { show: "What If...?", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "A whole anthology built around \"what if\" by design." },
    ],
  },
  {
    id: "heartwarming",
    label: "Heartwarming",
    emoji: "\ud83d\udc9b",
    accent: "yellow",
    genreIds: "16,10751",
    pool: [
      { show: "Avatar: The Last Airbender", episode: "S2E15 \u2013 \"Tales of Ba Sing Se\"", badge: "Serialized \u2022 Prior Context Recommended", why: "A quiet anthology episode built entirely around character warmth." },
      { show: "Amphibia", episode: "Series Finale", badge: "Serialized \u2022 Prior Context Recommended", why: "A goodbye that earns every bit of its sentimentality." },
      { show: "Steven Universe", episode: "S1E1 \u2013 \"Gem Glow\"", badge: "Serialized \u2022 Start From Season 1", why: "A found-family show that leads with tenderness from episode one." },
      { show: "The Owl House", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Start From Season 1", why: "A misfit finds somewhere she belongs, almost immediately." },
    ],
  },
];

async function getCachedPoster(apiKey, showName) {
  let cache = {};
  try {
    const res = await storage.get("tmdb-poster-cache", false);
    if (res && res.value) cache = JSON.parse(res.value);
  } catch (e) {}
  if (Object.prototype.hasOwnProperty.call(cache, showName)) return cache[showName];
  try {
    const results = await searchTV(apiKey, showName);
    const path = results && results[0] ? results[0].poster_path : null;
    cache[showName] = path;
    try { await storage.set("tmdb-poster-cache", JSON.stringify(cache), false); } catch (e) {}
    return path;
  } catch (e) {
    return null;
  }
}

function PosterThumb({ apiKey, showName, size = "w92", style = {} }) {
  const [posterPath, setPosterPath] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!apiKey) { setPosterPath(null); return; }
    getCachedPoster(apiKey, showName).then((path) => {
      if (!cancelled) setPosterPath(path);
    });
    return () => { cancelled = true; };
  }, [apiKey, showName]);

  if (!posterPath) return null;
  return (
    <img
      src={posterUrl(posterPath, size)}
      alt={showName}
      style={{ display: "block", border: "2px solid var(--ink)", objectFit: "cover", ...style }}
    />
  );
}


function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getCategoryPool(category) {
  return category === "villains" ? BRACKET_POOLS.villains : BRACKET_POOLS.cartoons;
}

function getDayIndex() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now - start) / (1000 * 60 * 60 * 24));
}

function getDailyPicks(pool, dayIndex, k) {
  const n = pool.length;
  if (n <= k) return pool;
  const startIdx = dayIndex % n;
  const picks = [];
  for (let i = 0; i < k; i++) picks.push(pool[(startIdx + i) % n]);
  return picks;
}

/* ---------------- PLAYGROUND TOOL LIST ---------------- */

const PLAYGROUND_TOOLS = [
  { id: "bracket", label: "Scene Bracket Battle", icon: Trophy, accent: "yellow", teaser: "Pit your own captured scenes head to head." },
  { id: "wheel", label: "Episode Wheel", icon: RotateCw, accent: "cyan", teaser: "Spin your saved shows for tonight's pick." },
  { id: "recap", label: "My Recap Card", icon: Share2, accent: "magenta", teaser: "Your vault in numbers. Share it." },
  { id: "backup", label: "Backup & Restore", icon: Download, accent: "red", teaser: "Protect your scenes and settings." },
];

/* ---------------- SHARED STYLES & HELPERS ---------------- */

const panelStyle = { border: `3px solid ${INK}`, boxShadow: `5px 5px 0 ${INK}`, background: PAPER };
const tag = (accent) => ({ fontFamily: "var(--font-mono)", fontSize: "11px", fontWeight: 700, background: ACCENTS[accent], color: "var(--on-accent)", padding: "3px 8px", border: `2px solid ${INK}`, display: "inline-block" });

async function incrementCounter(key) {
  let current = 0;
  try {
    const res = await storage.get(key, false);
    if (res && res.value) current = Number(res.value) || 0;
  } catch (e) { /* key doesn't exist yet */ }
  try {
    await storage.set(key, String(current + 1), false);
  } catch (e) { console.error(e); }
}

function dateKey(d) { return d.toISOString().slice(0, 10); }

async function readStorageValue(key) {
  try { const r = await storage.get(key, false); return r ? r.value : null; } catch (e) { return null; }
}

/* ---------------- APP ---------------- */

export default function CartoonVerseDaily() {
  const [tmdbKey, setTmdbKeyState] = useState("");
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
  const [activeTool, setActiveTool] = useState(null);
  const [theme, setTheme] = useState(initialTheme);
  const [burst, setBurst] = useState(null);
  const [showTitleCard, setShowTitleCard] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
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
    <div className="cv-root" style={{ fontFamily: "var(--font-body)", background: "var(--bg)", minHeight: "100vh", maxWidth: "100vw", boxSizing: "border-box", position: "relative", color: "var(--ink)" }}>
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
          <p className="mono" style={{ color: "var(--paper)", fontSize: "13px", letterSpacing: "0.2em" }}>CARTOON-VERSE DAILY PRESENTS</p>
          <h1 className="misreg" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(36px, 10vw, 64px)", color: "var(--paper)", margin: 0 }}>
            YOUR DAILY EDITION
          </h1>
        </div>
      )}

      <ComicBurst burst={burst} />

      <QuickMenu
        open={dockOpen}
        onClose={() => setDockOpen(false)}
        avatarEmoji={avatarEmoji}
        avatarColor={avatarColor}
        displayName={displayName}
        memberSince={memberSince}
        theme={theme}
        onTheme={changeTheme}
        onProfile={() => { setDockOpen(false); setProfileOpen(true); }}
        onRecap={() => { setDockOpen(false); setMode("playground"); setActiveTool("recap"); scrollToTopNow(); }}
        onBackup={() => { setDockOpen(false); setMode("playground"); setActiveTool("backup"); scrollToTopNow(); }}
      />

      {profileOpen && (
        <ProfilePanel
          onClose={() => setProfileOpen(false)}
          displayName={displayName}
          onNameChange={saveName}
          avatarEmoji={avatarEmoji}
          onEmojiChange={saveAvatarEmoji}
          avatarColor={avatarColor}
          onColorChange={saveAvatarColor}
          memberSince={memberSince}
          theme={theme}
          onThemeChange={changeTheme}
          supabaseConfigured={supabaseConfigured}
          supabaseUser={supabaseUser}
          authBusy={authBusy}
          onConnectSupabase={connectSupabase}
          onSignUp={handleSignUp}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onNavigate={(nextMode, tool) => {
            setProfileOpen(false);
            setMode(nextMode);
            if (tool) setActiveTool(tool);
          }}
        />
      )}

      {/* Masthead */}
      <header className="halftone" style={{ borderBottom: "4px solid var(--ink)", padding: "20px 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <h1 className="misreg" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(32px, 8vw, 52px)", letterSpacing: "1px", margin: 0 }}>
            CARTOON-VERSE DAILY
          </h1>
          <span className="mono" style={{ fontSize: "12px", background: "var(--ink)", color: "var(--paper)", padding: "3px 8px" }}>
            EDITION: PERSONAL USE
          </span>
        </div>
        <p className="mono" style={{ fontSize: "13px", marginTop: "6px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>
          your scenes · your moods · a little playground
        </p>
      </header>

      <div style={{ position: "sticky", top: 0, zIndex: 50, display: "flex", gap: "0", padding: "10px 16px", background: "var(--bg)", borderBottom: "3px solid var(--ink)" }}>
        {[{ id: "vault", label: "Scene Vault" }, { id: "moodhub", label: "Mood Hub" }, { id: "playground", label: "Playground" }].map((m) => (
          <button
            key={m.id}
            onClick={() => { setMode(m.id); setActiveTool(null); scrollToTopNow(); }}
            className="mono tab-btn2"
            aria-current={mode === m.id ? "page" : undefined}
            style={{
              flex: 1, minWidth: 0, padding: "10px 2px", fontSize: "12px", lineHeight: 1.15, fontWeight: 700, cursor: "pointer",
              background: mode === m.id ? "var(--ink)" : "var(--paper)",
              color: mode === m.id ? "var(--paper)" : "var(--ink)",
              border: "2px solid var(--ink)",
              boxShadow: mode === m.id ? "inset 0 -4px 0 var(--yellow)" : "none",
            }}
          >
            {m.label}
          </button>
        ))}
        <button
          onClick={() => setDockOpen(true)}
          aria-label="Open quick menu"
          className="tab-btn2"
          style={{ flex: "0 0 46px", marginLeft: 10, border: "2px solid var(--ink)", background: ACCENTS[avatarColor] || ACCENTS.yellow, boxShadow: "3px 3px 0 var(--shadow)", fontSize: "22px", cursor: "pointer", padding: 0, lineHeight: 1 }}
        >
          {avatarEmoji}
        </button>
      </div>

      <div key={mode} className="page-turn">
        {mode === "vault" ? (
          <SceneVault tmdbKey={tmdbKey} setTmdbKey={setTmdbKey} onBurst={(text, color) => triggerBurst(text, color)} />
        ) : mode === "playground" ? (
          <Playground activeTool={activeTool} setActiveTool={setActiveTool} />
        ) : (
          <MoodHubView />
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

function Playground({ activeTool, setActiveTool }) {
  if (!activeTool) {
    return (
      <main style={{ padding: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "18px" }}>
          {PLAYGROUND_TOOLS.map((t, i) => {
            const Icon = t.icon;
            const rotate = i % 2 === 0 ? "-0.5deg" : "0.4deg";
            return (
              <div key={t.id} className="panel" style={{ ...panelStyle, padding: "18px", transform: `rotate(${rotate})`, cursor: "pointer" }} onClick={() => setActiveTool(t.id)}>
                <div style={{ ...tag(t.accent), marginBottom: "12px" }}><Icon size={14} style={{ verticalAlign: "-2px", marginRight: "6px" }} />TOOL</div>
                <h3 style={{ fontWeight: 800, fontSize: "18px", marginBottom: "6px" }}>{t.label}</h3>
                <p style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>{t.teaser}</p>
              </div>
            );
          })}
        </div>
      </main>
    );
  }

  const tool = PLAYGROUND_TOOLS.find((t) => t.id === activeTool);
  return (
    <main style={{ padding: "16px" }}>
      <button onClick={() => setActiveTool(null)} className="mono tab-btn" style={{ display: "flex", alignItems: "center", gap: "6px", padding: "8px 14px", background: "var(--paper)", color: "var(--ink)", fontSize: "13px", fontWeight: 700, marginBottom: "16px" }}>
        <ArrowLeft size={14} /> Back to Playground
      </button>
      <div className="panel" style={{ ...panelStyle, padding: "20px" }}>
        <span style={tag(tool.accent)}>{tool.label.toUpperCase()}</span>
        <div style={{ marginTop: "16px" }}>
          {activeTool === "wheel" && <WheelTool />}
          {activeTool === "bracket" && <BracketTool />}
          {activeTool === "recap" && <RecapTool />}
          {activeTool === "backup" && <BackupTool />}
        </div>
      </div>
    </main>
  );
}

function WheelTool() {
  const vault = useVaultData();
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState(null);
  const [resultPoster, setResultPoster] = useState(null);
  const burst = useBurst();

  const saved = vault.shows.slice(0, 12).map((s) => ({ name: s.name, poster: s.poster || null }));
  const usingSaved = saved.length >= 2;
  const activePool = usingSaved ? saved : WHEEL_SHOWS.map((name) => ({ name, poster: null }));
  const n = activePool.length;
  const sliceDeg = 360 / n;

  const spin = () => {
    if (spinning) return;
    setSpinning(true);
    setResult(null);
    setResultPoster(null);
    incrementCounter("wheel-spins");
    const chosen = Math.floor(Math.random() * n);
    const spins = 4;
    const targetDeg = 360 * spins + (360 - chosen * sliceDeg - sliceDeg / 2);
    setRotation((prev) => prev + targetDeg);
    setTimeout(() => {
      setResult(activePool[chosen].name);
      setResultPoster(activePool[chosen].poster);
      setSpinning(false);
      burst("SPIN!", "var(--cyan)");
    }, 3200);
  };

  const wheelAccentKeys = ["cyan", "magenta", "yellow", "red"];
  const sliceColor = (i) => ACCENTS[wheelAccentKeys[i % wheelAccentKeys.length]];
  const gradientStops = activePool.map((_, i) => `${sliceColor(i)} ${i * sliceDeg}deg ${(i + 1) * sliceDeg}deg`).join(", ");

  return (
    <div style={{ textAlign: "center" }}>
      {vault.ready && (
        <p className="mono" style={{ fontSize: "10px", color: "color-mix(in srgb, var(--ink) 47%, transparent)", marginBottom: "10px" }}>
          {usingSaved ? `Spinning your ${saved.length} saved show${saved.length === 1 ? "" : "s"}` : "Save 2+ shows in Scene Vault to spin your own list. Using the sample list for now."}
        </p>
      )}
      <div style={{ position: "relative", width: "220px", height: "220px", margin: "0 auto 20px" }}>
        <div style={{ position: "absolute", top: "-10px", left: "50%", transform: "translateX(-50%)", width: 0, height: 0, borderLeft: "10px solid transparent", borderRight: "10px solid transparent", borderTop: "16px solid var(--ink)", zIndex: 2 }} />
        <div style={{
          width: "220px", height: "220px", borderRadius: "50%", border: "4px solid var(--ink)",
          background: `conic-gradient(${gradientStops})`,
          transform: `rotate(${rotation}deg)`, transition: spinning ? "transform 3.2s cubic-bezier(0.15, 0.7, 0.2, 1)" : "none",
        }} />
      </div>
      <button onClick={spin} disabled={spinning} className="mono" style={{ padding: "10px 20px", border: "2px solid var(--ink)", background: spinning ? "var(--bg)" : "var(--ink)", color: spinning ? "var(--ink)" : "var(--paper)", fontWeight: 700, cursor: spinning ? "default" : "pointer" }}>
        {spinning ? "Spinning…" : "Spin the wheel"}
      </button>
      {result && (
        <div style={{ marginTop: "16px", display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
          {resultPoster && <img src={resultPoster} alt={result} style={{ width: "80px", height: "auto", border: "2px solid var(--ink)" }} />}
          <p style={{ fontWeight: 800, fontSize: "18px" }}>Tonight's pick: {result} 🎬</p>
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center", marginTop: "18px" }}>
        {activePool.map((s, i) => (
          <span key={s.name + i} className="mono" style={{ fontSize: "10px", fontWeight: 700, border: "2px solid var(--ink)", padding: "2px 6px", background: sliceColor(i) }}>{s.name}</span>
        ))}
      </div>
    </div>
  );
}

function BracketTool() {
  const vault = useVaultData();
  const [phase, setPhase] = useState("setup");
  const [category, setCategory] = useState("scenes");
  const [size, setSize] = useState(8);
  const [showFilter, setShowFilter] = useState("all");
  const [contestants, setContestants] = useState([]);
  const [picks, setPicks] = useState({});
  const [champion, setChampion] = useState(null);
  const [lastChampion, setLastChampion] = useState(null);
  const [votingIndex, setVotingIndex] = useState(null);
  const [tally, setTally] = useState({ a: 0, b: 0 });
  const burst = useBurst();

  const isScenes = category === "scenes";
  const sceneMap = {};
  vault.scenes.forEach((s) => { sceneMap[s.id] = s; });
  const showNameOf = (id) => {
    const sc = sceneMap[id];
    const sh = sc ? vault.shows.find((x) => x.id === sc.showId) : null;
    return sh ? sh.name : "Unsorted";
  };
  const sceneLabel = (id) => `Scene from ${showNameOf(id)}`;
  const labelOf = (id) => (isScenes ? sceneLabel(id) : id);

  const showCounts = {};
  vault.scenes.forEach((s) => { if (s.showId) showCounts[s.showId] = (showCounts[s.showId] || 0) + 1; });
  const filterableShows = vault.shows.filter((s) => showCounts[s.id]);

  const pool = isScenes
    ? vault.scenes.filter((s) => showFilter === "all" || s.showId === showFilter).map((s) => s.id)
    : getCategoryPool(category);
  const allSizes = isScenes ? [2, 4, 8] : [8, 16, 32];
  const sizeOptions = allSizes.filter((s) => s <= pool.length);
  const effectiveSize = sizeOptions.includes(size) ? size : (sizeOptions[sizeOptions.length - 1] || 0);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get(`bracket-champion-${category}`, false);
        setLastChampion(res && res.value ? res.value : null);
      } catch (e) { setLastChampion(null); }
    })();
  }, [category]);

  const startBracket = () => {
    if (!effectiveSize) return;
    const shuffled = shuffleArray(pool).slice(0, effectiveSize);
    setContestants(shuffled);
    setPicks({});
    setChampion(null);
    setVotingIndex(null);
    setPhase("playing");
  };

  const pairs = [];
  for (let i = 0; i < contestants.length; i += 2) pairs.push([contestants[i], contestants[i + 1]]);

  const commitPick = async (pairIndex, pick) => {
    const nextPicks = { ...picks, [pairIndex]: pick };
    if (Object.keys(nextPicks).length === pairs.length) {
      const nextContestants = pairs.map((_, i) => nextPicks[i]);
      if (nextContestants.length === 1) {
        const winner = nextContestants[0];
        setChampion(winner);
        setPhase("done");
        burst("CHAMPION!", "var(--yellow)");
        try {
          await storage.set(`bracket-champion-${category}`, winner, false);
          await storage.set("bracket-last-champion", JSON.stringify({
            category,
            label: isScenes ? sceneLabel(winner) : winner,
            sceneId: isScenes ? winner : null,
            at: Date.now(),
          }), false);
        } catch (e) { console.error(e); }
      } else {
        setContestants(nextContestants);
        setPicks({});
      }
    } else {
      setPicks(nextPicks);
    }
  };

  const startVote = (pairIndex, pick) => {
    if (votingIndex !== null || picks[pairIndex]) return;
    setVotingIndex(pairIndex);
    let a = 0, b = 0;
    const interval = setInterval(() => {
      if (Math.random() < 0.62) a += Math.ceil(Math.random() * 9); else b += Math.ceil(Math.random() * 7);
      setTally({ a, b });
    }, 90);
    setTimeout(() => {
      clearInterval(interval);
      const finalA = Math.max(a, b + Math.ceil(Math.random() * 5) + 1);
      setTally({ a: finalA, b });
      setTimeout(() => {
        setVotingIndex(null);
        setTally({ a: 0, b: 0 });
        commitPick(pairIndex, pick);
      }, 450);
    }, 750);
  };

  const backToSetup = () => {
    setPhase("setup");
    setVotingIndex(null);
  };

  if (phase === "setup") {
    const lastChampLabel = lastChampion && (isScenes ? (sceneMap[lastChampion] ? sceneLabel(lastChampion) : null) : lastChampion);
    return (
      <div>
        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>CATEGORY</p>
        <div style={{ display: "flex", gap: "8px", marginBottom: "18px", flexWrap: "wrap" }}>
          {BRACKET_CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => { setCategory(c.id); setSize(8); }} className="mono" style={{ padding: "6px 12px", border: "2px solid var(--ink)", background: category === c.id ? "var(--ink)" : "var(--paper)", color: category === c.id ? "var(--paper)" : "var(--ink)", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>
              {c.label}
            </button>
          ))}
        </div>

        {isScenes && vault.ready && (
          <div style={{ marginBottom: "18px" }}>
            <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>WHICH SCENES</p>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {[{ id: "all", name: "All shows", count: vault.scenes.length }, ...filterableShows.map((s) => ({ id: s.id, name: s.name, count: showCounts[s.id] }))].map((opt) => (
                <button key={opt.id} onClick={() => setShowFilter(opt.id)} className="mono" style={{ padding: "5px 10px", border: "2px solid var(--ink)", background: showFilter === opt.id ? "var(--yellow)" : "var(--paper)", color: showFilter === opt.id ? "var(--on-accent)" : "var(--ink)", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>
                  {opt.name} ({opt.count})
                </button>
              ))}
            </div>
          </div>
        )}

        {isScenes && vault.ready && pool.length < 2 && (
          <p className="mono" style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "16px" }}>
            Save at least 2 scenes in Scene Vault to battle them. {vault.scenes.length === 0 ? "Your vault is empty so far." : "Pick a different show above or save more scenes."}
          </p>
        )}

        {sizeOptions.length > 0 && (
          <>
            <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>BRACKET SIZE</p>
            <div style={{ display: "flex", gap: "8px", marginBottom: "18px" }}>
              {allSizes.map((s) => {
                const available = sizeOptions.includes(s);
                return (
                  <button key={s} onClick={() => available && setSize(s)} disabled={!available} className="mono" style={{ padding: "8px 16px", border: "2px solid var(--ink)", background: effectiveSize === s ? "var(--yellow)" : "var(--paper)", color: effectiveSize === s ? "var(--on-accent)" : "var(--ink)", fontSize: "13px", fontWeight: 700, cursor: available ? "pointer" : "default", opacity: available ? 1 : 0.35 }}>
                    {s}
                  </button>
                );
              })}
            </div>

            {lastChampLabel && <p className="mono" style={{ fontSize: "11px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "14px" }}>Last champion here: 🏆 {lastChampLabel}</p>}

            <button onClick={startBracket} className="mono" style={{ padding: "10px 20px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer" }}>
              Start Bracket →
            </button>
          </>
        )}
      </div>
    );
  }

  if (phase === "done") {
    return (
      <div style={{ textAlign: "center" }}>
        <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "8px" }}>CHAMPION</p>
        <Crown size={36} color="var(--yellow)" style={{ marginBottom: "6px" }} />
        {isScenes && (
          <div style={{ width: "min(260px, 100%)", margin: "0 auto 10px", border: "3px solid var(--ink)", boxShadow: "5px 5px 0 var(--shadow)", lineHeight: 0 }}>
            <SceneThumb scene={sceneMap[champion]} />
          </div>
        )}
        <p style={{ fontWeight: 800, fontSize: "24px", marginBottom: "18px" }}>{labelOf(champion)}</p>
        <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
          <button onClick={startBracket} className="mono" style={{ padding: "8px 16px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer" }}>Run it back</button>
          <button onClick={backToSetup} className="mono" style={{ padding: "8px 16px", border: "2px solid var(--ink)", background: "var(--paper)", fontWeight: 700, cursor: "pointer" }}>Change category</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
        <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>{contestants.length} left</p>
        <button onClick={backToSetup} className="mono" style={{ fontSize: "11px", padding: "5px 10px", border: "2px solid var(--ink)", background: "var(--paper)", fontWeight: 700, cursor: "pointer" }}>⟲ Change category</button>
      </div>
      <div style={{ display: "grid", gap: "10px" }}>
        {pairs.map((pair, i) => {
          const decided = picks[i];
          if (votingIndex === i) {
            const total = tally.a + tally.b || 1;
            return (
              <div key={i} style={{ border: "2px solid var(--ink)", padding: "10px", background: "color-mix(in srgb, var(--yellow) 13%, transparent)" }}>
                <p className="mono" style={{ fontSize: "10px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "8px" }}>counting votes…</p>
                {[{ id: pair[0], val: tally.a }, { id: pair[1], val: tally.b }].map((row, ri) => (
                  <div key={ri} style={{ marginBottom: "6px" }}>
                    <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "3px" }}>{isScenes ? `${ri === 0 ? "Left" : "Right"} · ${labelOf(row.id)}` : row.id}</p>
                    <div style={{ height: "12px", border: "2px solid var(--ink)", background: "var(--paper)" }}>
                      <div style={{ height: "100%", width: `${Math.max((row.val / total) * 100, 3)}%`, background: ri === 0 ? "var(--cyan)" : "var(--magenta)", transition: "width 0.09s linear" }} />
                    </div>
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div key={i} style={{ display: "flex", gap: "8px" }}>
              {pair.map((id) => (
                isScenes ? (
                  <button key={id} onClick={() => startVote(i, id)} disabled={!!decided} style={{ flex: 1, minWidth: 0, padding: 0, border: "3px solid var(--ink)", background: decided === id ? "var(--yellow)" : "var(--paper)", color: "var(--ink)", cursor: decided ? "default" : "pointer", opacity: decided && decided !== id ? 0.4 : 1, textAlign: "left" }}>
                    <div style={{ lineHeight: 0, borderBottom: "3px solid var(--ink)" }}><SceneThumb scene={sceneMap[id]} /></div>
                    <p className="mono" style={{ fontSize: "10px", fontWeight: 700, padding: "4px 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{showNameOf(id)}</p>
                  </button>
                ) : (
                  <button key={id} onClick={() => startVote(i, id)} disabled={!!decided} className="mono" style={{ flex: 1, padding: "10px", border: "2px solid var(--ink)", background: decided === id ? "var(--yellow)" : "var(--paper)", color: decided === id ? "var(--on-accent)" : "var(--ink)", cursor: decided ? "default" : "pointer", fontSize: "12px", opacity: decided && decided !== id ? 0.4 : 1 }}>
                    {id}
                  </button>
                )
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MoodHubView() {
  const { tmdbKey } = useTmdbKeyCtx();
  const vault = useVaultData();
  const [customMoods, setCustomMoods] = useState([]);
  const [moodsLoaded, setMoodsLoaded] = useState(false);
  const [moodTaps, setMoodTaps] = useState({});
  const [selectedMood, setSelectedMood] = useState(MOOD_HUB[0].id);
  const [expandedIdx, setExpandedIdx] = useState(null);
  const [dayIndex, setDayIndex] = useState(getDayIndex());
  const [showMoodForm, setShowMoodForm] = useState(false);
  const [moodLabel, setMoodLabel] = useState("");
  const [moodEmoji, setMoodEmoji] = useState("🎬");
  const [draftPicks, setDraftPicks] = useState([]);
  const [pickShow, setPickShow] = useState("");
  const [pickEpisode, setPickEpisode] = useState("S1E1 – Series Premiere");
  const [pickBadge, setPickBadge] = useState("Standalone Story • No Prior Context Needed");
  const [pickWhy, setPickWhy] = useState("");
  const [discoverStatus, setDiscoverStatus] = useState("idle");
  const [discoveredShows, setDiscoveredShows] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const [moodsRes, tapsRes] = await Promise.all([
          storage.get("custom-moods", false).catch(() => null),
          storage.get("mood-taps", false).catch(() => null),
        ]);
        if (moodsRes && moodsRes.value) setCustomMoods(JSON.parse(moodsRes.value));
        if (tapsRes && tapsRes.value) setMoodTaps(JSON.parse(tapsRes.value));
      } catch (e) {}
      finally { setMoodsLoaded(true); }
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      const d = getDayIndex();
      setDayIndex((prev) => (prev !== d ? d : prev));
    }, 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const trackTap = async (id) => {
    const next = { ...moodTaps, [id]: (moodTaps[id] || 0) + 1 };
    setMoodTaps(next);
    try { await storage.set("mood-taps", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const allMoods = [...MOOD_HUB, ...customMoods];
  const mood = allMoods.find((m) => m.id === selectedMood) || allMoods[0];
  const vaultScenes = vault.scenes.filter((s) => s.mood === mood.id).sort((a, b) => b.ts - a.ts);
  const picks = getDailyPicks(mood.pool, dayIndex, 3);
  const accentCycle = ["cyan", "magenta", "yellow", "red"];

  useEffect(() => {
    let cancelled = false;
    if (!tmdbKey || !mood.genreIds) {
      setDiscoveredShows([]);
      setDiscoverStatus("idle");
      return;
    }
    (async () => {
      setDiscoverStatus("loading");
      try {
        const cacheKey = `mood-discover-${mood.id}`;
        const cacheRes = await storage.get(cacheKey, false).catch(() => null);
        if (cacheRes && cacheRes.value) {
          const cached = JSON.parse(cacheRes.value);
          if (cached.dayIndex === dayIndex && cached.shows && cached.shows.length) {
            if (!cancelled) { setDiscoveredShows(cached.shows); setDiscoverStatus("success"); }
            return;
          }
        }
        // Rotate which results page we pull so the picks change day to day, not just cache-refresh.
        const page = 1 + (dayIndex % 5);
        const results = await discoverByGenre(tmdbKey, mood.genreIds, page);
        const curatedNames = new Set(mood.pool.map((p) => p.show.toLowerCase()));
        const filtered = results.filter((r) => !curatedNames.has((r.name || "").toLowerCase())).slice(0, 3);
        if (!cancelled) {
          setDiscoveredShows(filtered);
          setDiscoverStatus("success");
        }
        await storage.set(cacheKey, JSON.stringify({ dayIndex, shows: filtered }), false).catch(() => {});
      } catch (e) {
        if (!cancelled) setDiscoverStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [tmdbKey, mood.id, mood.genreIds, dayIndex]);

  const totalTaps = Object.values(moodTaps).reduce((a, b) => a + b, 0);
  const topMoods = allMoods
    .map((m) => ({ id: m.id, emoji: m.emoji, label: m.label, accent: m.accent, count: moodTaps[m.id] || 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((m) => ({ ...m, percent: totalTaps > 0 ? Math.round((m.count / totalTaps) * 100) : 0 }));

  const addDraftPick = () => {
    if (!pickShow.trim()) return;
    setDraftPicks([...draftPicks, { show: pickShow.trim(), episode: pickEpisode, badge: pickBadge, why: pickWhy.trim() || "Because you said so." }]);
    setPickShow(""); setPickWhy("");
  };

  const removeDraftPick = (idx) => setDraftPicks(draftPicks.filter((_, i) => i !== idx));

  const saveCustomMood = () => {
    if (!moodLabel.trim() || draftPicks.length === 0) return;
    const newMood = {
      id: `custom-${Date.now()}`,
      label: moodLabel.trim(),
      emoji: moodEmoji || "🎬",
      accent: accentCycle[customMoods.length % accentCycle.length],
      pool: draftPicks,
      custom: true,
    };
    const next = [...customMoods, newMood];
    setCustomMoods(next);
    try { storage.set("custom-moods", JSON.stringify(next), false); } catch (e) { console.error(e); }
    setMoodLabel(""); setMoodEmoji("🎬"); setDraftPicks([]);
    setShowMoodForm(false);
    setSelectedMood(newMood.id);
  };

  const removeCustomMood = (id) => {
    const next = customMoods.filter((m) => m.id !== id);
    setCustomMoods(next);
    try { storage.set("custom-moods", JSON.stringify(next), false); } catch (e) { console.error(e); }
    if (selectedMood === id) setSelectedMood(MOOD_HUB[0].id);
  };

  return (
    <main style={{ padding: "16px" }}>
      <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "4px" }}>MOOD HUB 🎭</p>
      <p style={{ fontWeight: 800, fontSize: "20px", marginBottom: "4px" }}>Feel it. Tap it. Watch it. ⚡</p>
      <p style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "18px" }}>Pick a mood — picks refresh daily at midnight, your device's clock.</p>

      <TopMoodsStatsCard moods={totalTaps > 0 ? topMoods : []} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "10px", marginBottom: "16px" }}>
        {allMoods.map((m) => {
          const active = selectedMood === m.id;
          return (
            <div key={m.id} style={{ position: "relative" }}>
              <button
                onClick={() => { setSelectedMood(m.id); setExpandedIdx(null); trackTap(m.id); }}
                className="mono"
                style={{
                  width: "100%", padding: "14px 10px", border: "2px solid var(--ink)", cursor: "pointer", textAlign: "left",
                  background: active ? ACCENTS[m.accent] : "var(--paper)", fontWeight: 700, fontSize: "13px",
                  boxShadow: active ? "3px 3px 0 var(--shadow)" : "none",
                }}
              >
                <div style={{ fontSize: "20px", marginBottom: "4px" }}>{m.emoji}</div>
                {m.label}{m.custom ? " ★" : ""}
              </button>
              {m.custom && (
                <button onClick={() => removeCustomMood(m.id)} style={{ position: "absolute", top: "4px", right: "4px", background: "var(--paper)", border: "1px solid var(--ink)", cursor: "pointer", padding: "2px" }} aria-label="Delete mood">
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
        <button
          onClick={() => setShowMoodForm((s) => !s)}
          className="mono"
          style={{ padding: "14px 10px", border: "2px dashed var(--ink)", cursor: "pointer", textAlign: "left", background: showMoodForm ? "var(--ink)" : "var(--paper)", color: showMoodForm ? "var(--paper)" : "var(--ink)", fontWeight: 700, fontSize: "13px" }}
        >
          <div style={{ fontSize: "20px", marginBottom: "4px" }}><PlusCircle size={20} /></div>
          New Mood
        </button>
      </div>

      {showMoodForm && (
        <div className="panel" style={{ ...panelStyle, padding: "16px", marginBottom: "24px" }}>
          <p style={{ fontWeight: 800, fontSize: "15px", marginBottom: "10px" }}>Create a mood</p>
          <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
            <input value={moodEmoji} onChange={(e) => setMoodEmoji(e.target.value)} className="mono" style={{ width: "56px", padding: "8px", border: "2px solid var(--ink)", fontSize: "16px", textAlign: "center" }} maxLength={4} />
            <input value={moodLabel} onChange={(e) => setMoodLabel(e.target.value)} placeholder="Mood name (e.g. Sunday Reset)" className="mono" style={{ flex: 1, padding: "8px", border: "2px solid var(--ink)", fontSize: "13px" }} />
          </div>

          <p className="mono" style={{ fontSize: "11px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "6px" }}>Add picks for this mood</p>
          <div style={{ display: "grid", gap: "8px", marginBottom: "10px" }}>
            <input value={pickShow} onChange={(e) => setPickShow(e.target.value)} placeholder="Show name" className="mono" style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "13px" }} />
            <input value={pickEpisode} onChange={(e) => setPickEpisode(e.target.value)} placeholder="Episode starter" className="mono" style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "13px" }} />
            <select value={pickBadge} onChange={(e) => setPickBadge(e.target.value)} className="mono" style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "12px" }}>
              <option>Standalone Story • No Prior Context Needed</option>
              <option>Serialized • Start From Season 1</option>
              <option>Serialized • Prior Context Recommended</option>
              <option>Serialized • Some Prior Context Helpful</option>
            </select>
            <textarea value={pickWhy} onChange={(e) => setPickWhy(e.target.value)} placeholder="Why this fits the mood" className="mono" style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "13px", minHeight: "50px", boxSizing: "border-box" }} />
            <button onClick={addDraftPick} className="mono" style={{ padding: "8px 14px", border: "2px solid var(--ink)", background: "var(--paper)", fontWeight: 700, cursor: "pointer" }}>+ Add pick</button>
          </div>

          {draftPicks.length > 0 && (
            <div style={{ display: "grid", gap: "6px", marginBottom: "14px" }}>
              {draftPicks.map((p, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", border: "2px solid var(--ink)", background: "var(--paper)" }}>
                  <p className="mono" style={{ fontSize: "12px" }}>{p.show}</p>
                  <button onClick={() => removeDraftPick(i)} style={{ background: "none", border: "none", cursor: "pointer" }} aria-label="Remove pick"><Trash2 size={14} color="var(--red)" /></button>
                </div>
              ))}
            </div>
          )}

          <button onClick={saveCustomMood} className="mono" style={{ padding: "8px 16px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer" }}>
            Save mood ({draftPicks.length} pick{draftPicks.length === 1 ? "" : "s"})
          </button>
        </div>
      )}

      {SCENE_MOODS.some((m) => m.id === mood.id) && (
        <div style={{ marginBottom: "22px" }}>
          <p className="mono" style={{ fontSize: "12px", fontWeight: 700, marginBottom: "10px" }}>🎞️ FROM YOUR VAULT</p>
          {vault.ready && vaultScenes.length === 0 && (
            <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>
              No scenes tagged {mood.emoji} {mood.label} yet. Tag some in Scene Vault.
            </p>
          )}
          {vaultScenes.length > 0 && (
            <div style={{ display: "flex", gap: "12px", overflowX: "auto", padding: "2px 6px 10px 2px" }}>
              {vaultScenes.map((sc) => {
                const sh = vault.shows.find((x) => x.id === sc.showId);
                return (
                  <div key={sc.id} style={{ flex: "0 0 auto", width: "136px", border: "3px solid var(--ink)", boxShadow: "3px 3px 0 var(--shadow)", background: "var(--paper)" }}>
                    <div style={{ position: "relative", lineHeight: 0, borderBottom: "3px solid var(--ink)" }}>
                      <SceneThumb scene={sc} />
                      {sc.kind === "video" && (
                        <span style={{ position: "absolute", left: 4, bottom: 4, background: "var(--ink)", color: "var(--paper)", fontSize: "10px", padding: "1px 6px", lineHeight: 1.4 }}>▶</span>
                      )}
                    </div>
                    <p className="mono" style={{ fontSize: "10px", fontWeight: 700, padding: "4px 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sh ? sh.name : "Unsorted"}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div style={{ display: "grid", gap: "16px" }}>
        {picks.map((p, i) => {
          const isOpen = expandedIdx === i;
          return (
            <div
              key={p.show + i}
              className="panel"
              style={{ ...panelStyle, padding: 0, overflow: "hidden", cursor: "pointer" }}
              onClick={() => setExpandedIdx(isOpen ? null : i)}
            >
              <div style={{ background: ACCENTS[mood.accent], color: "var(--on-accent)", borderBottom: "3px solid var(--ink)", padding: "8px 14px" }}>
                <span className="mono" style={{ fontSize: "11px", fontWeight: 700 }}>{mood.emoji} {mood.label}</span>
              </div>
              <div style={{ padding: "16px", display: "flex", gap: "12px" }}>
                <PosterThumb apiKey={tmdbKey} showName={p.show} size="w154" style={{ width: "64px", height: "94px", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontWeight: 800, fontSize: "18px", marginBottom: "6px" }}>{p.show}</h3>
                  <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "8px" }}>🎬 {p.episode}</p>
                  <span className="mono" style={{ fontSize: "10px", fontWeight: 700, border: "2px solid var(--ink)", padding: "3px 8px", display: "inline-block" }}>
                    🏷️ {p.badge}
                  </span>
                  {isOpen && (
                    <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "2px dashed color-mix(in srgb, var(--ink) 33%, transparent)" }}>
                      <p style={{ fontSize: "13px", lineHeight: 1.4 }}>💡 {p.why}</p>
                    </div>
                  )}
                  <p className="mono" style={{ fontSize: "10px", color: "color-mix(in srgb, var(--ink) 47%, transparent)", marginTop: "10px" }}>
                    {isOpen ? "tap to collapse" : "tap for more"}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {tmdbKey && mood.genreIds && (
        <div style={{ marginTop: "24px" }}>
          <p className="mono" style={{ fontSize: "12px", fontWeight: 700, marginBottom: "12px" }}>
            🔍 MORE MATCHES, PULLED LIVE
          </p>
          {discoverStatus === "loading" && <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>Finding real shows that fit this mood…</p>}
          {discoverStatus === "error" && <p className="mono" style={{ fontSize: "12px", color: "var(--red)" }}>Couldn't reach TMDb for this one.</p>}
          {discoverStatus === "success" && discoveredShows.length === 0 && (
            <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>No extra matches beyond the curated picks today.</p>
          )}
          {discoverStatus === "success" && discoveredShows.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "12px" }}>
              {discoveredShows.map((s) => (
                <div key={s.id} className="panel" style={{ ...panelStyle, padding: "10px" }}>
                  {s.poster_path && (
                    <img src={posterUrl(s.poster_path, "w200")} alt={s.name} style={{ width: "100%", height: "auto", border: "2px solid var(--ink)", marginBottom: "6px", display: "block" }} />
                  )}
                  <p style={{ fontWeight: 700, fontSize: "12px", lineHeight: 1.3 }}>{s.name}</p>
                  <p className="mono" style={{ fontSize: "10px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginTop: "2px" }}>Genre match · not yet curated</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function RecapTool() {
  const vault = useVaultData();
  const [extra, setExtra] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      const [champRaw, tapsRaw] = await Promise.all([readStorageValue("bracket-last-champion"), readStorageValue("mood-taps")]);
      let champion = null;
      let taps = {};
      try { champion = champRaw ? JSON.parse(champRaw) : null; } catch (e) {}
      try { taps = tapsRaw ? JSON.parse(tapsRaw) : {}; } catch (e) {}
      setExtra({ champion, taps });
    })();
  }, []);

  if (!vault.ready || !extra) return <p className="mono" style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>Building your recap…</p>;

  const total = vault.scenes.length;

  const showCounts = {};
  vault.scenes.forEach((s) => { if (s.showId) showCounts[s.showId] = (showCounts[s.showId] || 0) + 1; });
  const topShowId = Object.keys(showCounts).sort((a, b) => showCounts[b] - showCounts[a])[0];
  const topShow = topShowId ? vault.shows.find((s) => s.id === topShowId) : null;
  const topShowText = topShow ? `${topShow.name} (${showCounts[topShowId]})` : "None yet";

  const moodCounts = {};
  vault.scenes.forEach((s) => { if (s.mood) moodCounts[s.mood] = (moodCounts[s.mood] || 0) + 1; });
  const topMoodId = Object.keys(moodCounts).sort((a, b) => moodCounts[b] - moodCounts[a])[0];
  let topMoodText = "None yet";
  if (topMoodId) {
    const m = SCENE_MOODS.find((x) => x.id === topMoodId);
    topMoodText = `${m ? `${m.icon} ${m.label}` : topMoodId} (${moodCounts[topMoodId]} scene${moodCounts[topMoodId] === 1 ? "" : "s"})`;
  } else {
    const hubTop = Object.entries(extra.taps).sort((a, b) => b[1] - a[1])[0];
    const hubMood = hubTop ? MOOD_HUB.find((m) => m.id === hubTop[0]) : null;
    if (hubMood) topMoodText = `${hubMood.emoji} ${hubMood.label} (Mood Hub)`;
  }

  const champ = extra.champion;
  const champText = champ && champ.label ? champ.label : "None yet";
  const champScene = champ && champ.sceneId ? vault.scenes.find((s) => s.id === champ.sceneId) : null;

  const lines = [
    `🎞️ Total saved scenes: ${total}`,
    `📺 Most captured cartoon: ${topShowText}`,
    `💭 Top mood: ${topMoodText}`,
    `🏆 Bracket Battle champion: ${champText}`,
  ];
  const summaryText = ["🎭 MY CARTOON-VERSE RECAP", ...lines].join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) { console.error(e); }
  };

  return (
    <div>
      <div style={{ border: "3px solid var(--ink)", background: "var(--yellow)", color: "var(--on-accent)", padding: "16px", marginBottom: "16px" }}>
        <p style={{ fontWeight: 800, fontSize: "16px", marginBottom: "10px" }}>🎭 My Cartoon-Verse Recap</p>
        <div style={{ display: "grid", gap: "6px" }} className="mono">
          {lines.map((l, i) => (
            <p key={i} style={{ fontSize: "12px" }}>{l}</p>
          ))}
        </div>
        {champScene && (
          <div style={{ width: "140px", marginTop: "12px", border: "3px solid var(--ink)", lineHeight: 0 }}>
            <SceneThumb scene={champScene} />
          </div>
        )}
      </div>
      <button onClick={copy} className="mono" style={{ padding: "10px 18px", border: "2px solid var(--ink)", background: copied ? "var(--green)" : "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}>
        <Share2 size={14} /> {copied ? "Copied!" : "Copy recap to share"}
      </button>
    </div>
  );
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(" ");
  let line = "";
  let curY = y;
  const lines = [];
  for (let i = 0; i < words.length; i++) {
    const testLine = line + words[i] + " ";
    if (ctx.measureText(testLine).width > maxWidth && line !== "") {
      lines.push(line.trim());
      line = words[i] + " ";
    } else {
      line = testLine;
    }
  }
  lines.push(line.trim());
  lines.forEach((l) => {
    ctx.fillText(l, x, curY);
    curY += lineHeight;
  });
  return curY;
}

async function shareOrDownloadImage(canvas, filename, shareText) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  try {
    const file = new File([blob], filename, { type: "image/png" });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Cartoon-Verse Daily", text: shareText || "" });
      return "shared";
    }
  } catch (e) {
    if (e && e.name === "AbortError") return "cancelled";
    // fall through to download
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return "downloaded";
}

async function drawMoodsShareImage(moods) {
  try { await document.fonts.ready; } catch (e) {}
  const W = 1080, H = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#EFEEE9";
  ctx.fillRect(0, 0, W, H);

  const pad = 64;
  ctx.fillStyle = "#FAF9F5";
  ctx.fillRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#14140f";
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  ctx.fillStyle = "#14140f";
  ctx.fillRect(pad, pad, W - pad * 2, 140);
  ctx.fillStyle = "#FAF9F5";
  ctx.textBaseline = "middle";
  ctx.font = "800 56px Archivo, sans-serif";
  ctx.fillText("📊 Top Moods", pad + 44, pad + 72);

  let y = pad + 250;
  const rowGap = (H - pad * 2 - 340) / Math.max(moods.length, 1);
  moods.forEach((m) => {
    const isZero = m.percent === 0;
    const fillColor = isZero ? "#B8B8B8" : (ACCENTS_RAW[m.accent] || "#FFC700");

    ctx.fillStyle = "#14140f";
    ctx.textAlign = "left";
    ctx.font = "700 42px Archivo, sans-serif";
    ctx.fillText(`${m.emoji}  ${m.label}`, pad + 44, y);

    ctx.textAlign = "right";
    ctx.font = "700 42px 'Space Mono', monospace";
    ctx.fillText(`${m.percent}%`, W - pad - 44, y);
    ctx.textAlign = "left";

    const barY = y + 34;
    const barW = W - pad * 2 - 88;
    const barH = 36;
    ctx.strokeStyle = "#14140f";
    ctx.lineWidth = 5;
    ctx.strokeRect(pad + 44, barY, barW, barH);
    const fillW = isZero ? barW * 0.06 : barW * (m.percent / 100);
    ctx.fillStyle = fillColor;
    ctx.fillRect(pad + 44, barY, Math.max(fillW, 4), barH);

    y += rowGap;
  });

  ctx.fillStyle = "#14140f99";
  ctx.font = "700 28px 'Space Mono', monospace";
  ctx.fillText("CARTOON-VERSE DAILY · MOOD HUB", pad + 44, H - pad - 34);

  return canvas;
}

function ShareMoodsImageButton({ moods }) {
  const [status, setStatus] = useState("idle");

  const handleShare = async () => {
    setStatus("working");
    try {
      const canvas = await drawMoodsShareImage(moods);
      const result = await shareOrDownloadImage(canvas, `top-moods-${dateKey(new Date())}.png`, "My Top Moods on Cartoon-Verse Daily");
      setStatus(result === "cancelled" ? "idle" : "done");
      if (result !== "cancelled") setTimeout(() => setStatus("idle"), 2200);
    } catch (e) {
      console.error(e);
      setStatus("idle");
    }
  };

  return (
    <button
      onClick={handleShare}
      disabled={status === "working"}
      className="mono"
      style={{ marginTop: "16px", padding: "8px 16px", border: "2px solid var(--ink)", background: status === "done" ? "var(--green)" : "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
    >
      <Share2 size={14} /> {status === "working" ? "Rendering…" : status === "done" ? "Done!" : "Share as image"}
    </button>
  );
}

function TopMoodsStatsCard({ moods }) {
  const hasData = moods && moods.length > 0;

  return (
    <div className="panel" style={{ ...panelStyle, padding: "18px", marginBottom: "22px" }}>
      <p className="mono" style={{ fontSize: "12px", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: hasData ? "16px" : "6px" }}>
        📊 Top Moods
      </p>

      {!hasData && (
        <p style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>Tap a mood below and this starts tracking your top 3.</p>
      )}

      {hasData && (
        <div style={{ display: "grid", gap: "14px" }}>
          {moods.map((m, i) => {
            const isZero = m.percent === 0;
            const fillColor = isZero ? "color-mix(in srgb, var(--ink) 30%, var(--paper))" : ACCENTS[m.accent];
            const fillWidth = isZero ? "6%" : `${m.percent}%`;
            return (
              <div key={m.id + i}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", gap: "8px" }}>
                  <span style={{ fontWeight: 700, fontSize: "13px", display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    <span>{m.emoji}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label}</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 700, fontSize: "13px", flexShrink: 0 }}>{m.percent}%</span>
                </div>
                <div style={{ height: "14px", border: "2px solid var(--ink)", background: "var(--paper)", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: fillWidth, background: fillColor }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      {hasData && <ShareMoodsImageButton moods={moods} />}
    </div>
  );
}

function BackupTool() {
  const [exportStatus, setExportStatus] = useState("idle");
  const [importStatus, setImportStatus] = useState("idle");

  const exportBackup = async () => {
    setExportStatus("working");
    try {
      const listRes = await storage.list(undefined, false);
      const keys = listRes && listRes.keys ? listRes.keys : [];
      const data = {};
      for (const key of keys) {
        try {
          const res = await storage.get(key, false);
          if (res) data[key] = res.value;
        } catch (e) {}
      }
      const payload = { app: "Cartoon-Verse Daily", exportedAt: new Date().toISOString(), data };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cartoon-verse-backup-${dateKey(new Date())}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setExportStatus("done");
      setTimeout(() => setExportStatus("idle"), 2500);
    } catch (e) {
      console.error(e);
      setExportStatus("idle");
    }
  };

  const importBackup = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setImportStatus("working");
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const parsed = JSON.parse(evt.target.result);
        const data = parsed.data || parsed;
        const keys = Object.keys(data);
        for (const key of keys) {
          try { await storage.set(key, data[key], false); } catch (err) {}
        }
        setImportStatus("done");
        setTimeout(() => setImportStatus("idle"), 3000);
      } catch (err) {
        console.error(err);
        setImportStatus("error");
        setTimeout(() => setImportStatus("idle"), 3000);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div>
      <p style={{ fontSize: "14px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "18px", lineHeight: 1.4 }}>
        Scenes, saved shows, learned color profiles, moods, theme — everything lives only on this device. Back it up so a browser clear-out can't wipe it out. Video clips are stored separately and are not in the backup file; their thumbnails and details are.
      </p>
      <button
        onClick={exportBackup}
        disabled={exportStatus === "working"}
        className="mono"
        style={{ padding: "10px 18px", border: "2px solid var(--ink)", background: exportStatus === "done" ? "var(--green)" : "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer", marginBottom: "24px", display: "flex", alignItems: "center", gap: "6px" }}
      >
        <Download size={14} /> {exportStatus === "working" ? "Building backup…" : exportStatus === "done" ? "Downloaded!" : "Export backup (.json)"}
      </button>

      <div style={{ borderTop: "2px dashed color-mix(in srgb, var(--ink) 33%, transparent)", paddingTop: "18px" }}>
        <p style={{ fontSize: "13px", fontWeight: 700, marginBottom: "10px" }}>Restore from a backup file</p>
        <input type="file" accept="application/json" onChange={importBackup} className="mono" style={{ fontSize: "12px" }} />
        {importStatus === "working" && <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginTop: "8px" }}>Restoring…</p>}
        {importStatus === "done" && <p className="mono" style={{ fontSize: "12px", color: "var(--green)", marginTop: "8px" }}>Restored! Reopen any tool to see it reflected.</p>}
        {importStatus === "error" && <p className="mono" style={{ fontSize: "12px", color: "var(--red)", marginTop: "8px" }}>That file didn't look like a valid backup.</p>}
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

function QuickMenu({ open, onClose, avatarEmoji, avatarColor, displayName, memberSince, theme, onTheme, onProfile, onRecap, onBackup }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;

  const rows = [
    { key: "profile", icon: User, label: "Profile & settings", sub: "Name, avatar and TMDb key", accent: "cyan", action: onProfile },
    { key: "recap", icon: Share2, label: "Recap card", sub: "Your vault in numbers", accent: "magenta", action: onRecap },
    { key: "backup", icon: Download, label: "Backup & restore", sub: "Export or import your data", accent: "yellow", action: onBackup },
  ];

  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 880, background: "rgba(8,8,12,0.6)", display: "flex", alignItems: "flex-end" }}>
      <div
        className="sheet-up"
        role="dialog"
        aria-label="Menu"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%", maxHeight: "90vh", overflowY: "auto", boxSizing: "border-box",
          background: "var(--paper)", color: "var(--ink)", borderTop: "4px solid var(--ink)", fontFamily: "var(--font-body)",
          padding: "16px 16px calc(22px + env(safe-area-inset-bottom))",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
          <div style={{ width: "52px", height: "52px", borderRadius: "50%", border: "3px solid var(--ink)", background: ACCENTS[avatarColor] || ACCENTS.yellow, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "26px", flex: "0 0 auto" }}>
            {avatarEmoji}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "var(--font-display)", fontSize: "26px", letterSpacing: "1px", lineHeight: 1.05, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {displayName || "Your menu"}
            </div>
            {memberSince && <div className="mono" style={{ fontSize: "11px", opacity: 0.65 }}>Member since {memberSince}</div>}
          </div>
          <button onClick={onClose} aria-label="Close menu" style={{ width: "40px", height: "40px", border: "3px solid var(--ink)", background: "var(--paper)", color: "var(--ink)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}>
            <X size={20} />
          </button>
        </div>

        <div style={{ display: "grid", gap: "12px", marginBottom: "22px" }}>
          {rows.map((r) => {
            const Icon = r.icon;
            return (
              <button
                key={r.key}
                onClick={r.action}
                className="panel"
                style={{ display: "flex", alignItems: "center", gap: "14px", textAlign: "left", padding: "10px 12px", border: "3px solid var(--ink)", background: "var(--paper)", color: "var(--ink)", boxShadow: "4px 4px 0 var(--shadow)", cursor: "pointer", font: "inherit" }}
              >
                <span style={{ width: "44px", height: "44px", border: "3px solid var(--ink)", background: ACCENTS[r.accent], color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}>
                  <Icon size={20} />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 800, fontSize: "16px" }}>{r.label}</span>
                  <span className="mono" style={{ display: "block", fontSize: "11px", opacity: 0.65, marginTop: "2px" }}>{r.sub}</span>
                </span>
                <span aria-hidden="true" style={{ fontSize: "22px", fontWeight: 800 }}>›</span>
              </button>
            );
          })}
        </div>

        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "10px" }}>THEME</p>
        <ThemePicker theme={theme} onChange={onTheme} />
      </div>
    </div>,
    document.body
  );
}

function ProfilePanel({ onClose, displayName, onNameChange, avatarEmoji, onEmojiChange, avatarColor, onColorChange, memberSince, theme, onThemeChange, supabaseConfigured, supabaseUser, authBusy, onConnectSupabase, onSignUp, onSignIn, onSignOut, onNavigate }) {
  const vault = useVaultData();
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [connectUrl, setConnectUrl] = useState("");
  const [connectKey, setConnectKey] = useState("");
  const [connectError, setConnectError] = useState("");
  const [authMode, setAuthMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authMessage, setAuthMessage] = useState("");

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 600, display: "flex", alignItems: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "color-mix(in srgb, var(--ink) 47%, transparent)" }} />
      <div className="sheet-up" style={{ position: "relative", width: "100%", maxHeight: "85vh", overflowY: "auto", background: "var(--paper)", borderTop: "4px solid var(--ink)", padding: "20px 20px 32px" }}>
        <button onClick={onClose} aria-label="Close profile" style={{ position: "absolute", top: "14px", right: "16px", background: "none", border: "none", cursor: "pointer" }}>
          <X size={22} />
        </button>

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
                  <button key={e} onClick={() => onEmojiChange(e)} style={{ fontSize: "22px", width: "38px", height: "38px", border: e === avatarEmoji ? "2px solid var(--ink)" : "1px solid color-mix(in srgb, var(--ink) 33%, transparent)", background: "var(--paper)", cursor: "pointer" }}>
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

        <div style={{ border: "2px solid var(--ink)", padding: "14px", marginBottom: "20px", background: "var(--bg)" }}>
          <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "10px" }}>ACCOUNT</p>

          {!supabaseConfigured && (
            <div>
              <p style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "10px", lineHeight: 1.4 }}>
                Not connected yet. Paste your Supabase project details to enable a real synced account.
              </p>
              <div style={{ display: "grid", gap: "8px" }}>
                <input
                  value={connectUrl}
                  onChange={(e) => setConnectUrl(e.target.value)}
                  placeholder="Project URL"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "12px" }}
                />
                <input
                  value={connectKey}
                  onChange={(e) => setConnectKey(e.target.value)}
                  placeholder="anon public key"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "12px" }}
                />
                <button
                  onClick={async () => {
                    setConnectError("");
                    const res = await onConnectSupabase(connectUrl, connectKey);
                    if (!res.ok) setConnectError(res.error);
                  }}
                  className="mono"
                  style={{ padding: "8px 14px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer" }}
                >
                  Connect
                </button>
                {connectError && <p style={{ fontSize: "12px", color: "var(--red)" }}>{connectError}</p>}
              </div>
            </div>
          )}

          {supabaseConfigured && !supabaseUser && (
            <div>
              <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
                <button
                  onClick={() => { setAuthMode("signin"); setAuthError(""); setAuthMessage(""); }}
                  className="mono"
                  style={{ flex: 1, padding: "6px", border: "2px solid var(--ink)", background: authMode === "signin" ? "var(--ink)" : "var(--paper)", color: authMode === "signin" ? "var(--paper)" : "var(--ink)", fontWeight: 700, fontSize: "12px", cursor: "pointer" }}
                >
                  Sign In
                </button>
                <button
                  onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthMessage(""); }}
                  className="mono"
                  style={{ flex: 1, padding: "6px", border: "2px solid var(--ink)", background: authMode === "signup" ? "var(--ink)" : "var(--paper)", color: authMode === "signup" ? "var(--paper)" : "var(--ink)", fontWeight: 700, fontSize: "12px", cursor: "pointer" }}
                >
                  Sign Up
                </button>
              </div>
              <div style={{ display: "grid", gap: "8px" }}>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  type="email"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "12px" }}
                />
                <input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  type="password"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid var(--ink)", fontSize: "12px" }}
                />
                <button
                  onClick={async () => {
                    setAuthError(""); setAuthMessage("");
                    const action = authMode === "signin" ? onSignIn : onSignUp;
                    const res = await action(email, password);
                    if (!res.ok) setAuthError(res.error);
                    else if (authMode === "signup") setAuthMessage("Check your email to confirm your account.");
                  }}
                  disabled={authBusy}
                  className="mono"
                  style={{ padding: "8px 14px", border: "2px solid var(--ink)", background: "var(--ink)", color: "var(--paper)", fontWeight: 700, cursor: "pointer" }}
                >
                  {authBusy ? "Working…" : authMode === "signin" ? "Sign In" : "Create Account"}
                </button>
                {authError && <p style={{ fontSize: "12px", color: "var(--red)" }}>{authError}</p>}
                {authMessage && <p style={{ fontSize: "12px", color: "var(--green)" }}>{authMessage}</p>}
              </div>
            </div>
          )}

          {supabaseConfigured && supabaseUser && (
            <div>
              <p style={{ fontSize: "13px", marginBottom: "10px" }}>✅ Signed in as <strong>{supabaseUser.email}</strong></p>
              <button
                onClick={onSignOut}
                className="mono"
                style={{ padding: "8px 14px", border: "2px solid var(--ink)", background: "var(--paper)", fontWeight: 700, cursor: "pointer" }}
              >
                Sign Out
              </button>
            </div>
          )}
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

        <div style={{ display: "grid", gap: "8px" }}>
          <button onClick={() => onNavigate("playground", "recap")} className="mono tab-btn" style={{ padding: "10px", background: "var(--paper)", fontWeight: 700, fontSize: "13px", textAlign: "left" }}>
            📊 View my Recap Card
          </button>
          <button onClick={() => onNavigate("playground", "backup")} className="mono tab-btn" style={{ padding: "10px", background: "var(--paper)", fontWeight: 700, fontSize: "13px", textAlign: "left" }}>
            💾 Backup & Restore
          </button>
        </div>
      </div>
    </div>
  );
}
