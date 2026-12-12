import { useState, useEffect, useRef, createContext, useContext } from "react";
import { createPortal } from "react-dom";
import { storage, storageBackend } from "./storage";
import { THEMES, THEME_CSS, FONT_IMPORT, ThemePicker, resolveTheme, initialTheme, applyTheme } from "./themes";
import { configureSupabase, isConfigured, signUpWithEmail, signInWithEmail, signOut as supabaseSignOut, onAuthChange, getCurrentUser } from "./supabase";
import { searchTV, posterUrl, discoverByGenre } from "./tmdb";
import SceneVault from "./SceneVaultV7";
import { shareFile, cleanShareCache, shareCacheBytes } from "./shareTools2";
import { useVaultData, SCENE_MOODS } from "./vaultData";
import {
  RotateCw, ArrowLeft, Trash2, Check, Trophy, Skull, Share2, X, PlusCircle, Download, KeyRound, User, Pencil, Crown,
  Clapperboard, Smile, Gamepad2, Dices,
} from "lucide-react";
import { APP_NAME, APP_BY, loadBrandLogo, drawBrandLogo, LOGO_SRC } from "./brand";
import { getClipBlob, saveClipBlob, deleteClipBlob } from "./videoStore";
import { buildZip, readZip, looksLikeZip } from "./zipStore";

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
  {
    id: "feels",
    label: "Right in the Feels",
    emoji: "😭",
    accent: "cyan",
    genreIds: "16,18",
    pool: [
      { show: "Adventure Time", episode: "S4E25 – \"I Remember You\"", badge: "Serialized • Prior Context Recommended", why: "A quiet, devastating look at what memory and loss do to two lonely characters." },
      { show: "Avatar: The Last Airbender", episode: "S2E7 – \"Zuko Alone\"", badge: "Standalone Story • No Prior Context Needed", why: "A lonely flashback episode that lands even if you only know Zuko as the angry prince." },
      { show: "Futurama", episode: "S5E7 – \"Jurassic Bark\"", badge: "Standalone Story • No Prior Context Needed", why: "A short, gut-punch story about loyalty that has made grown adults cry for years." },
      { show: "Over the Garden Wall", episode: "Chapter 10 – \"The Unknown\"", badge: "Serialized • Start From Chapter 1", why: "A gentle, bittersweet finale where everything the miniseries built finally lands." },
    ],
  },
  {
    id: "peakfight",
    label: "Peak Fight Scene",
    emoji: "🔥",
    accent: "red",
    genreIds: "16,10759",
    pool: [
      { show: "Avatar: The Last Airbender", episode: "S3E20 – \"Sozin's Comet, Part 3: Into the Inferno\"", badge: "Serialized • Prior Context Recommended", why: "Zuko and Katara against Azula, lightning and blue fire, the duel the whole series builds to." },
      { show: "The Legend of Korra", episode: "S3E13 – \"Enter the Void\"", badge: "Serialized • Prior Context Recommended", why: "Korra's fight against Zaheer is one of the most intense stretches of the show." },
      { show: "Dragon Ball Z", episode: "Namek Saga – Goku vs. Frieza", badge: "Serialized • Prior Context Recommended", why: "A fight that stretches across episodes and keeps raising the stakes." },
      { show: "Spider-Man: Into the Spider-Verse", episode: "Feature film", badge: "Standalone Story • No Prior Context Needed", why: "The finale fight moves like a comic book come alive." },
    ],
  },
  {
    id: "jawdrop",
    label: "Jaw Drop Twist",
    emoji: "😱",
    accent: "magenta",
    genreIds: "16,9648",
    pool: [
      { show: "Gravity Falls", episode: "Season 2 – \"Not What He Seems\"", badge: "Serialized • Prior Context Recommended", why: "A reveal that recolors everything you thought you knew about the Mystery Shack." },
      { show: "Avatar: The Last Airbender", episode: "S2E20 – \"The Crossroads of Destiny\"", badge: "Serialized • Prior Context Recommended", why: "A betrayal that flips the whole season in the last few minutes." },
      { show: "Invincible", episode: "S1E8 – \"Where I Really Come From\"", badge: "Serialized • Start From Season 1", why: "Mature animation: a twist and a fight that change what the show is about." },
      { show: "Rick and Morty", episode: "S3E7 – \"The Ricklantis Mixup\"", badge: "Serialized • Some Prior Context Helpful", why: "A side story that turns out to be much bigger than it looks." },
    ],
  },
  {
    id: "bigbrain",
    label: "Big Brain Moment",
    emoji: "🧠",
    accent: "riddle",
    genreIds: "16,9648",
    pool: [
      { show: "Death Note", episode: "Ep. 2 – \"Confrontation\"", badge: "Serialized • Start From Episode 1", why: "Two geniuses trading traps and counter-traps." },
      { show: "Futurama", episode: "S6E10 – \"The Prisoner of Benda\"", badge: "Standalone Story • No Prior Context Needed", why: "A body-swap mess that gets solved with an actual mathematical proof." },
      { show: "Avatar: The Last Airbender", episode: "S3E10 – \"The Day of Black Sun, Part 1: The Invasion\"", badge: "Serialized • Prior Context Recommended", why: "A giant plan with many moving parts, timed to an eclipse." },
      { show: "Rick and Morty", episode: "S2E4 – \"Total Rickall\"", badge: "Standalone Story • No Prior Context Needed", why: "A paranoid whodunit about spotting the fake memories." },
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
  const [activeTool, setActiveTool] = useState(null);
  const [theme, setTheme] = useState(initialTheme);
  const [burst, setBurst] = useState(null);
  const [showTitleCard, setShowTitleCard] = useState(true);
  const rootRef = useRef(null);
  useEffect(() => { cleanShareCache(); }, []); // old share files from earlier sessions
  const swipeRef = useRef(null);
  const TABS = ["vault", "moodhub", "playground", "profile"];
  const goTab = (id) => { setMode(id); setActiveTool(null); scrollToTopNow(); };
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
    <div ref={rootRef} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className="cv-root" style={{ fontFamily: "var(--font-body)", background: "var(--bg)", minHeight: "100vh", maxWidth: "100vw", paddingBottom: "calc(104px + env(safe-area-inset-bottom))", boxSizing: "border-box", position: "relative", color: "var(--ink)" }}>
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
      <header className="halftone" style={{ borderBottom: "4px solid var(--ink)", padding: "20px 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <h1 className="misreg" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(32px, 8vw, 52px)", letterSpacing: "1px", margin: 0 }}>
            TOONVAULT
          </h1>
          <span className="mono" style={{ fontSize: "12px", background: "var(--ink)", color: "var(--paper)", padding: "3px 8px" }}>
            EDITION: PERSONAL USE
          </span>
        </div>
        <p className="mono" style={{ fontSize: "13px", marginTop: "6px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>
          your scenes · your moods · a little playground
        </p>
      </header>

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
        className="glass-nav"
        style={{
          position: "fixed",
          left: "50%",
          transform: "translateX(-50%)",
          width: "min(92vw, 400px)",
          bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
          zIndex: 60,
          display: "flex",
          justifyContent: "space-around",
          alignItems: "center",
          padding: "6px 8px",
          borderRadius: 999,
          border: "1px solid color-mix(in srgb, var(--paper) 38%, transparent)",
          boxShadow: "0 12px 32px rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.35)",
        }}
      >
        {[
          { id: "vault", label: "Scene Vault", Icon: Clapperboard },
          { id: "moodhub", label: "Mood Hub", Icon: Smile },
          { id: "playground", label: "Playground", Icon: Gamepad2 },
          { id: "profile", label: "Me", Icon: null },
        ].map((t) => {
          const on = mode === t.id;
          const Icon = t.Icon;
          return (
            <button
              key={t.id}
              onClick={() => (on ? scrollToTopNow() : goTab(t.id))}
              aria-label={t.label}
              aria-current={on ? "page" : undefined}
              className="tab-btn2 glass-nav-btn"
              style={{ flex: 1, display: "flex", justifyContent: "center", background: "none", border: "none", padding: 0, cursor: "pointer", transition: "transform .12s ease" }}
            >
              <span
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minWidth: "64px",
                  height: "44px",
                  borderRadius: "999px",
                  background: on ? "color-mix(in srgb, var(--ink) 16%, transparent)" : "transparent",
                  boxShadow: on ? "inset 0 0 0 1px color-mix(in srgb, var(--paper) 45%, transparent), 0 2px 10px rgba(0,0,0,0.18)" : "none",
                  color: "var(--ink)",
                  transition: "background-color .15s ease",
                }}
              >
                {Icon ? (
                  <Icon size={26} strokeWidth={on ? 2.6 : 2} />
                ) : (
                  <span style={{ width: "28px", height: "28px", borderRadius: "50%", background: ACCENTS[avatarColor] || "var(--yellow)", border: "2px solid var(--ink)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "16px", lineHeight: 1 }}>{avatarEmoji}</span>
                )}
              </span>
            </button>
          );
        })}
      </nav>

      <div key={mode} className="page-turn">
        {mode === "vault" ? (
          <SceneVault tmdbKey={tmdbKey} setTmdbKey={setTmdbKey} onBurst={(text, color) => triggerBurst(text, color)} />
        ) : mode === "playground" ? (
          <Playground activeTool={activeTool} setActiveTool={setActiveTool} />
        ) : mode === "profile" ? (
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

const moodColorOf = (m) => {
  const sm = SCENE_MOODS.find((x) => x.id === m.id);
  return (sm && sm.color) || ACCENTS_RAW[m.accent] || "#FFC700";
};
const DARK_INK = "#14140f";
const sectionLabelStyle = { fontSize: "12px", fontWeight: 800, letterSpacing: "0.06em", marginBottom: "10px" };

function MoodHubView() {
  const { tmdbKey } = useTmdbKeyCtx();
  const vault = useVaultData();
  const [customMoods, setCustomMoods] = useState([]);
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
        const moodsRes = await storage.get("custom-moods", false).catch(() => null);
        if (moodsRes && moodsRes.value) setCustomMoods(JSON.parse(moodsRes.value));
      } catch (e) {}
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      const d = getDayIndex();
      setDayIndex((prev) => (prev !== d ? d : prev));
    }, 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const vaultOwnMoods = SCENE_MOODS.filter((m) => m.custom).map((m) => ({ id: m.id, label: m.label, emoji: m.icon, accent: "yellow", pool: [] }));
  const allMoods = [...MOOD_HUB, ...vaultOwnMoods, ...customMoods];
  const mood = allMoods.find((m) => m.id === selectedMood) || allMoods[0];
  const vaultScenes = vault.scenes.filter((s) => s.mood === mood.id).sort((a, b) => b.ts - a.ts);
  const picks = getDailyPicks(mood.pool, dayIndex, 3);
  const accentCycle = ["cyan", "magenta", "yellow", "red"];
  const color = moodColorOf(mood);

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

  const surprise = () => {
    const others = allMoods.filter((m) => m.id !== mood.id);
    if (!others.length) return;
    setSelectedMood(others[Math.floor(Math.random() * others.length)].id);
    setExpandedIdx(null);
  };

  const heroBtn = { padding: "8px 12px", border: "2px solid " + DARK_INK, background: "#FAF9F5", color: DARK_INK, fontWeight: 700, fontSize: "12px", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" };

  return (
    <main style={{ padding: "16px" }}>
      {/* Hero: changes colour with the selected mood */}
      <div className="halftone" style={{ border: "3px solid var(--ink)", boxShadow: "5px 5px 0 var(--ink)", background: color, color: DARK_INK, padding: "18px", marginBottom: "16px", transition: "background-color 0.2s ease" }}>
        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.12em", opacity: 0.75, marginBottom: "10px" }}>MOOD HUB · TODAY'S PICKS REFRESH AT MIDNIGHT</p>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div style={{ fontSize: "58px", lineHeight: 1 }}>{mood.emoji}</div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontFamily: "var(--font-display)", fontSize: "32px", lineHeight: 1.04, margin: 0, letterSpacing: "0.5px" }}>{mood.label}</h2>
            <p className="mono" style={{ fontSize: "12px", marginTop: "6px" }}>
              {SCENE_MOODS.some((m) => m.id === mood.id)
                ? vault.ready
                  ? vaultScenes.length
                    ? `${vaultScenes.length} scene${vaultScenes.length === 1 ? "" : "s"} in your vault`
                    : "No scenes tagged with this yet"
                  : "Loading your vault…"
                : mood.custom ? "Your own mood" : "Curated picks"}
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", marginTop: "14px", flexWrap: "wrap" }}>
          <button onClick={surprise} className="mono" style={heroBtn}><Dices size={16} /> Surprise me</button>
          {mood.custom && (
            <button onClick={() => removeCustomMood(mood.id)} className="mono" style={heroBtn}><Trash2 size={14} /> Delete mood</button>
          )}
        </div>
      </div>

      {/* Mood chips */}
      <div style={{ display: "flex", gap: "8px", overflowX: "auto", padding: "2px 2px 12px", marginBottom: "10px" }}>
        {allMoods.map((m) => {
          const on = selectedMood === m.id;
          const c = moodColorOf(m);
          return (
            <button
              key={m.id}
              onClick={() => { setSelectedMood(m.id); setExpandedIdx(null); }}
              aria-pressed={on}
              className="mono"
              style={{
                flex: "0 0 auto", display: "flex", alignItems: "center", gap: "6px", padding: "8px 12px", border: "2px solid var(--ink)", borderRadius: "999px",
                background: on ? c : "var(--paper)", color: on ? DARK_INK : "var(--ink)", fontWeight: 700, fontSize: "12px", whiteSpace: "nowrap", cursor: "pointer",
                boxShadow: on ? "2px 2px 0 var(--shadow)" : `inset 6px 0 0 ${c}`, paddingLeft: on ? "12px" : "16px",
              }}
            >
              <span style={{ fontSize: "16px" }}>{m.emoji}</span>
              {m.label}{m.custom ? " ★" : ""}
            </button>
          );
        })}
        <button
          onClick={() => setShowMoodForm((s) => !s)}
          className="mono"
          style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: "6px", padding: "8px 12px", border: "2px dashed var(--ink)", borderRadius: "999px", background: showMoodForm ? "var(--ink)" : "var(--paper)", color: showMoodForm ? "var(--paper)" : "var(--ink)", fontWeight: 700, fontSize: "12px", whiteSpace: "nowrap", cursor: "pointer" }}
        >
          <PlusCircle size={16} /> New mood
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

      {/* Today's picks */}
      <p className="mono" style={sectionLabelStyle}>🎬 TODAY'S PICKS</p>
      <div style={{ display: "grid", gap: "14px", marginBottom: "24px" }}>
        {picks.length === 0 && (
          <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>
            No curated picks for this mood yet. It's your own, so its scenes show up below once you tag them in Scene Vault.
          </p>
        )}
        {picks.map((p, i) => {
          const isOpen = expandedIdx === i;
          return (
            <div
              key={p.show + i}
              className="panel"
              style={{ ...panelStyle, padding: 0, overflow: "hidden", cursor: "pointer", display: "flex" }}
              onClick={() => setExpandedIdx(isOpen ? null : i)}
            >
              <div style={{ width: "12px", flexShrink: 0, background: color, borderRight: "3px solid var(--ink)" }} />
              <div style={{ padding: "14px", display: "flex", gap: "12px", flex: 1, minWidth: 0 }}>
                <PosterThumb apiKey={tmdbKey} showName={p.show} size="w154" style={{ width: "64px", height: "94px", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "color-mix(in srgb, var(--ink) 55%, transparent)", marginBottom: "2px" }}>PICK {i + 1}</p>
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

      {/* Scenes from your vault with this mood */}
      {SCENE_MOODS.some((m) => m.id === mood.id) && (
        <div style={{ marginBottom: "24px" }}>
          <p className="mono" style={sectionLabelStyle}>🎞️ FROM YOUR VAULT{vaultScenes.length ? ` · ${vaultScenes.length}` : ""}</p>
          {vault.ready && vaultScenes.length === 0 && (
            <p className="mono" style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>
              Nothing tagged {mood.emoji} {mood.label} yet. Tag scenes in Scene Vault and they show up here.
            </p>
          )}
          {vaultScenes.length > 0 && (
            <div style={{ display: "flex", gap: "12px", overflowX: "auto", padding: "2px 6px 10px 2px" }}>
              {vaultScenes.map((sc) => {
                const sh = vault.shows.find((x) => x.id === sc.showId);
                return (
                  <div key={sc.id} style={{ flex: "0 0 auto", width: "136px", border: "3px solid var(--ink)", boxShadow: `3px 3px 0 ${color}`, background: "var(--paper)" }}>
                    <div style={{ position: "relative", lineHeight: 0, borderBottom: "3px solid var(--ink)" }}>
                      <SceneThumb scene={sc} />
                      {sc.kind === "video" && (
                        <span style={{ position: "absolute", left: 4, bottom: 4, background: "var(--ink)", color: "var(--paper)", fontSize: "10px", padding: "1px 6px", lineHeight: 1.4 }}>▶</span>
                      )}
                      {sc.episode && (
                        <span className="mono" style={{ position: "absolute", left: 4, top: 4, background: "#14140f", color: "#FAF9F5", fontSize: "9px", fontWeight: 700, padding: "1px 5px", lineHeight: 1.3, maxWidth: "85%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sc.episode}</span>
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

      {/* Your mood mix, counted from the moods you tagged in Scene Vault */}
      <MoodMixCard scenes={vault.scenes} ready={vault.ready} />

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
    "by Libz",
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

        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, textAlign: "right", marginTop: "12px" }}>{APP_BY}</p>
      </div>

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
        <ShareImageButton make={() => drawRecapImage(st)} filename={`toonvault-recap-${dateKey(new Date())}.png`} title="My ToonVault Recap" text="My ToonVault Recap • by Libz" />
        <button onClick={copy} className="mono" style={{ padding: "10px 16px", border: "2px solid var(--ink)", background: copied ? "var(--green)" : "var(--paper)", color: copied ? "var(--paper)" : "var(--ink)", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}>
          {copied ? "Copied!" : "Copy text"}
        </button>
      </div>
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
      await navigator.share({ files: [file], title: "ToonVault", text: shareText || "" });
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
  g.font = `bold 34px ${CARD_MONO}`;
  g.fillText(APP_BY, x0 + ls + gap + 4, y + 98);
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
  scenes.forEach((s) => { if (s.mood) counts[s.mood] = (counts[s.mood] || 0) + 1; });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const rows = SCENE_MOODS.filter((m) => counts[m.id])
    .map((m) => ({ ...m, count: counts[m.id], percent: Math.round((counts[m.id] / total) * 100) }))
    .sort((a, b) => b.count - a.count);
  return { rows, total };
}

async function drawMoodMixImage(rows, total) {
  await prepCardFonts();
  const logo = await loadBrandLogo();
  const W = 1080;
  const H = 1920;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  paintCardBackdrop(g, W, H);
  paintCardTitle(g, W, "MY", "MOOD MIX");
  const top = rows.slice(0, 5);
  const rowH = 210;
  const panelH = top.length * rowH + 50;
  paintCardPanel(g, 90, 400, W - 180, panelH);
  top.forEach((m, i) => {
    const y = 470 + i * rowH;
    g.textAlign = "left";
    g.fillStyle = DARK_INK;
    fitCardText(g, `${m.icon} ${m.label}`, 560, 54, CARD_DISPLAY);
    g.fillText(`${m.icon} ${m.label}`, 140, y + 44);
    g.textAlign = "right";
    g.font = `bold 44px ${CARD_MONO}`;
    g.fillText(`${m.percent}%`, W - 140, y + 44);
    g.textAlign = "left";
    const barW = W - 280;
    g.fillStyle = "#FAF9F5";
    g.fillRect(140, y + 78, barW, 46);
    g.fillStyle = m.color;
    g.fillRect(140, y + 78, Math.max(barW * (m.percent / 100), 16), 46);
    g.strokeStyle = DARK_INK;
    g.lineWidth = 6;
    g.strokeRect(140, y + 78, barW, 46);
    g.fillStyle = DARK_INK;
    g.font = `bold 26px ${CARD_MONO}`;
    g.fillText(`${m.count} scene${m.count === 1 ? "" : "s"}`, 140, y + 160);
  });
  g.textAlign = "center";
  g.fillStyle = DARK_INK;
  g.font = `bold 30px ${CARD_MONO}`;
  g.fillText(`${total} scene${total === 1 ? "" : "s"} tagged with a mood`, W / 2, 400 + panelH + 70);
  paintBrandFooter(g, W, logo, 1770);
  return c;
}

function MoodMixCard({ scenes, ready }) {
  const { rows, total } = moodMixFrom(scenes);
  const shown = rows.slice(0, 5);
  return (
    <div className="panel" style={{ ...panelStyle, padding: "18px", marginBottom: "22px" }}>
      <p className="mono" style={{ fontSize: "12px", fontWeight: 800, letterSpacing: "0.06em", marginBottom: "4px" }}>📊 YOUR MOOD MIX</p>
      <p style={{ fontSize: "12px", color: "color-mix(in srgb, var(--ink) 60%, transparent)", marginBottom: "14px" }}>
        {total ? `Counted from the ${total} scene${total === 1 ? "" : "s"} you tagged with a mood.` : "Counted from the moods you tag in Scene Vault."}
      </p>
      {ready && total === 0 && (
        <p style={{ fontSize: "13px", color: "color-mix(in srgb, var(--ink) 60%, transparent)" }}>Tag a few scenes with a mood and your mix shows up here.</p>
      )}
      {total > 0 && (
        <>
          <div style={{ display: "flex", height: "16px", border: "2px solid var(--ink)", marginBottom: "16px", background: "var(--paper)" }}>
            {rows.map((m) => (<div key={m.id} style={{ flex: m.count, background: m.color }} />))}
          </div>
          <div style={{ display: "grid", gap: "14px" }}>
            {shown.map((m) => (
              <div key={m.id}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", gap: "8px" }}>
                  <span style={{ fontWeight: 700, fontSize: "13px", display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    <span>{m.icon}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label}</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 700, fontSize: "12px", flexShrink: 0 }}>{m.count} · {m.percent}%</span>
                </div>
                <div style={{ height: "14px", border: "2px solid var(--ink)", background: "var(--paper)", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.max(m.percent, 5)}%`, background: m.color }} />
                </div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: "16px" }}>
            <ShareImageButton make={() => drawMoodMixImage(rows, total)} filename={`toonvault-mood-mix-${dateKey(new Date())}.png`} title="My ToonVault Mood Mix" text="My ToonVault Mood Mix • by Libz" />
          </div>
        </>
      )}
    </div>
  );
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
