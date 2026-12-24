// Real colour themes (CSS variables), replacing the old whole-page colour filters.
// Every colour and font in the app comes from these variables, so photos and posters
// are never inverted or tinted, and each theme is designed rather than filtered.

export const FONT_IMPORT =
  "https://fonts.googleapis.com/css2?family=Bangers&family=Archivo:wght@400;600;800&family=Space+Mono:wght@400;700&family=Bebas+Neue&family=Orbitron:wght@700&family=Righteous&family=Anton&display=swap";

const CLASSIC_FONTS = {
  "--font-display": "'Bangers', 'Impact', cursive",
  "--font-body": "'Archivo', system-ui, sans-serif",
  "--font-mono": "'Space Mono', ui-monospace, monospace",
};

export const THEMES = {
  classic: {
    label: "Classic",
    note: "The original comic paper",
    dark: false,
    vars: {
      "--bg": "#EFEEE9", "--paper": "#FAF9F5", "--ink": "#14140F", "--shadow": "#14140F", "--field": "#FFFFFF", "--on-accent": "#14140F",
      "--cyan": "#00AEEF", "--magenta": "#EC008C", "--yellow": "#FFC700", "--red": "#E31E24", "--green": "#00A651",
      ...CLASSIC_FONTS,
    },
  },
  midnight: {
    label: "Midnight",
    note: "Clean dark, easy on the eyes",
    dark: true,
    vars: {
      "--bg": "#0D1017", "--paper": "#171B26", "--ink": "#ECE9F2", "--shadow": "#3A4468", "--field": "#0F131C", "--on-accent": "#0D1017",
      "--cyan": "#4CC9F0", "--magenta": "#F472B6", "--yellow": "#FFD166", "--red": "#FF6B6B", "--green": "#4ADE80",
      "--font-display": "'Bebas Neue', 'Impact', sans-serif",
      "--font-body": "'Archivo', system-ui, sans-serif",
      "--font-mono": "'Archivo', system-ui, sans-serif",
    },
  },
  neon: {
    label: "Neon Arcade",
    note: "Electric purple and pink",
    dark: true,
    vars: {
      "--bg": "#0E0823", "--paper": "#1B1040", "--ink": "#F4EEFF", "--shadow": "#FF2E93", "--field": "#120A2E", "--on-accent": "#0E0823",
      "--cyan": "#00E5FF", "--magenta": "#FF2E93", "--yellow": "#FFE14D", "--red": "#FF4D6D", "--green": "#39FF9A",
      "--font-display": "'Orbitron', 'Impact', sans-serif",
      "--font-body": "'Archivo', system-ui, sans-serif",
      "--font-mono": "'Space Mono', ui-monospace, monospace",
    },
  },
  gotham: {
    label: "Gotham",
    note: "Charcoal with bat-signal yellow",
    dark: true,
    vars: {
      "--bg": "#0A0B0E", "--paper": "#15171D", "--ink": "#E9E7DF", "--shadow": "#F2C200", "--field": "#0F1014", "--on-accent": "#0A0B0E",
      "--cyan": "#7DB9D8", "--magenta": "#D9617E", "--yellow": "#F2C200", "--red": "#E04F4F", "--green": "#5FB46A",
      "--font-display": "'Bebas Neue', 'Impact', sans-serif",
      "--font-body": "'Archivo', system-ui, sans-serif",
      "--font-mono": "'Archivo', system-ui, sans-serif",
    },
  },
  sunset: {
    label: "Westlea Sunset",
    note: "Warm peach, plum and gold",
    dark: false,
    vars: {
      "--bg": "#FFE2CC", "--paper": "#FFF6EC", "--ink": "#3B1D2F", "--shadow": "#3B1D2F", "--field": "#FFFFFF", "--on-accent": "#3B1D2F",
      "--cyan": "#25B3B7", "--magenta": "#F5628F", "--yellow": "#FFB627", "--red": "#F06A45", "--green": "#4FAF5A",
      "--font-display": "'Righteous', 'Impact', sans-serif",
      "--font-body": "'Archivo', system-ui, sans-serif",
      "--font-mono": "'Archivo', system-ui, sans-serif",
    },
  },
  matchday: {
    label: "Match Day",
    note: "Fresh pitch green and white",
    dark: false,
    vars: {
      "--bg": "#DDF1E4", "--paper": "#FFFFFF", "--ink": "#0C2A1A", "--shadow": "#0C2A1A", "--field": "#FFFFFF", "--on-accent": "#0C2A1A",
      "--cyan": "#2B9BE0", "--magenta": "#FF5C63", "--yellow": "#FFD60A", "--red": "#F0504F", "--green": "#1FA35B",
      "--font-display": "'Anton', 'Impact', sans-serif",
      "--font-body": "'Archivo', system-ui, sans-serif",
      "--font-mono": "'Archivo', system-ui, sans-serif",
    },
  },
};

// Old saved choices map onto the nearest new theme
const ALIASES = { dark: "midnight", sepia: "classic", villain: "gotham" };
export const resolveTheme = (key) => (THEMES[key] ? key : ALIASES[key] || "classic");

export const THEME_CSS = Object.entries(THEMES)
  .map(([key, t]) => {
    const body = Object.entries(t.vars).map(([n, v]) => `${n}:${v};`).join("");
    return `:root${key === "classic" ? "" : `[data-theme="${key}"]`}{${body}color-scheme:${t.dark ? "dark" : "light"};}`;
  })
  .join("\n");

// Read the saved theme synchronously so the first paint already has the right colours
export function initialTheme() {
  try {
    return resolveTheme(window.localStorage.getItem("cvd:personal:app-theme"));
  } catch (e) {
    return "classic";
  }
}

export function applyTheme(key) {
  try {
    document.documentElement.dataset.theme = resolveTheme(key);
  } catch (e) { /* ignore */ }
}

// Keep a small copy in localStorage so the first paint after a reload has the right theme
export function saveTheme(key) {
  try {
    window.localStorage.setItem("cvd:personal:app-theme", resolveTheme(key));
  } catch (e) { /* ignore */ }
}

applyTheme(initialTheme());

/* ---------- picker ---------- */

function ThemeCard({ id, theme, selected, onPick }) {
  const v = theme.vars;
  return (
    <button
      onClick={() => onPick(id)}
      aria-pressed={selected}
      aria-label={`${theme.label} theme`}
      style={{
        textAlign: "left", padding: 0, background: "var(--paper)", color: "var(--ink)", cursor: "pointer",
        border: "3px solid var(--ink)", boxShadow: selected ? "0 0 0 4px var(--yellow), 4px 4px 0 4px var(--shadow)" : "4px 4px 0 var(--shadow)",
        font: "inherit",
      }}
    >
      <div style={{ position: "relative", height: 84, background: v["--bg"], overflow: "hidden", borderBottom: "3px solid var(--ink)" }}>
        <div style={{
          position: "absolute", left: 10, top: 12, width: "56%", height: 46, background: v["--paper"],
          border: `2px solid ${v["--ink"]}`, boxShadow: `3px 3px 0 ${v["--shadow"]}`, display: "flex", alignItems: "center",
          justifyContent: "center", fontFamily: v["--font-display"], fontSize: 24, color: v["--ink"], letterSpacing: 1,
        }}>
          Aa
        </div>
        <div style={{ position: "absolute", right: 10, top: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          {["--cyan", "--magenta", "--yellow"].map((k) => (
            <span key={k} style={{ width: 22, height: 11, background: v[k], border: `2px solid ${v["--ink"]}` }} />
          ))}
        </div>
        <div style={{ position: "absolute", left: 10, right: 10, bottom: 8, height: 10, background: v["--yellow"], border: `2px solid ${v["--ink"]}` }} />
      </div>
      <div style={{ padding: "7px 9px 8px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <span style={{ fontFamily: "var(--font-body)", fontWeight: 800, fontSize: 13 }}>{theme.label}</span>
          {selected && <span style={{ background: "var(--yellow)", color: "var(--on-accent)", border: "2px solid var(--ink)", fontSize: 11, fontWeight: 800, padding: "0 5px", lineHeight: 1.4 }}>✓</span>}
        </div>
        <div style={{ fontFamily: "var(--font-body)", fontSize: 11, opacity: 0.7, marginTop: 2 }}>{theme.note}</div>
      </div>
    </button>
  );
}

export function ThemePicker({ theme, onChange }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14, padding: "2px 4px 8px 2px" }}>
      {Object.entries(THEMES).map(([key, t]) => (
        <ThemeCard key={key} id={key} theme={t} selected={theme === key} onPick={onChange} />
      ))}
    </div>
  );
}
