import { APP_NAME, APP_BY, loadBrandLogo, drawBrandLogo } from "./brand";
// Sharing helpers + the 9:16 story card renderer.
//
// shareFile() tries, in order:
//   1. Android's native share sheet (Capacitor Filesystem + Share plugins, when installed)
//   2. The Web Share API with files
//   3. A plain download
const INK = "#14140f";
const PAPER = "#FAF9F5";
const YELLOW = "#FFD93B";

/* ------------------------------ sharing ------------------------------ */

const pluginCache = {};
function getPlugin(cap, name) {
  if (cap.Plugins && cap.Plugins[name]) return cap.Plugins[name];
  if (!pluginCache[name]) pluginCache[name] = cap.registerPlugin(name);
  return pluginCache[name];
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// Writes the file to the app cache in chunks (so big clips don't need one giant string).
const SHARE_DIR = "cartoon-verse-share";

function nativeFilesystem() {
  const cap = typeof window !== "undefined" ? window.Capacitor : null;
  if (!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform())) return null;
  try { return getPlugin(cap, "Filesystem"); } catch (e) { return null; }
}

// Share files are copied into the app's cache so other apps can read them. Nothing used to delete
// them, so they piled up. Files older than `olderThanMs` (default 10 min) are removed.
export async function cleanShareCache({ olderThanMs = 10 * 60 * 1000 } = {}) {
  const fs = nativeFilesystem();
  if (!fs) return 0;
  let removed = 0;
  try {
    const list = await fs.readdir({ path: SHARE_DIR, directory: "CACHE" });
    for (const f of list.files || []) {
      const name = typeof f === "string" ? f : f.name;
      const stamp = parseInt(String(name).split("-")[0], 10);
      if (olderThanMs && stamp && Date.now() - stamp < olderThanMs) continue;
      try { await fs.deleteFile({ path: `${SHARE_DIR}/${name}`, directory: "CACHE" }); removed++; } catch (e) { /* ignore */ }
    }
  } catch (e) { /* folder doesn't exist yet */ }
  return removed;
}

export async function shareCacheBytes() {
  const fs = nativeFilesystem();
  if (!fs) return 0;
  try {
    const list = await fs.readdir({ path: SHARE_DIR, directory: "CACHE" });
    return (list.files || []).reduce((n, f) => n + ((f && f.size) || 0), 0);
  } catch (e) {
    return 0;
  }
}

async function writeToCache(Filesystem, file, onProgress) {
  await cleanShareCache().catch(() => {});
  const safe = (file.name || "file").replace(/[^\w.\-]+/g, "_");
  const path = `${SHARE_DIR}/${Date.now()}-${safe}`;
  const CHUNK = 3 * 1024 * 1024; // multiple of 3 bytes so every chunk is clean base64
  for (let off = 0; off === 0 || off < file.size; off += CHUNK) {
    const data = await blobToBase64(file.slice(off, off + CHUNK));
    if (off === 0) await Filesystem.writeFile({ path, data, directory: "CACHE", recursive: true });
    else await Filesystem.appendFile({ path, data, directory: "CACHE" });
    if (onProgress) onProgress(Math.min(off + CHUNK, file.size), file.size);
  }
  const res = await Filesystem.getUri({ path, directory: "CACHE" });
  return res.uri;
}

const isCancel = (e) => /cancel|dismiss/i.test((e && (e.message || e.errorMessage || e.name)) || "");

export function downloadFile(file) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Resolves "shared" | "downloaded" | "cancelled" | "failed". Never throws.
// nativeOnly: for very large files, don't fall back to a browser download (it silently hangs in the app).
export async function shareFile(file, { title = "", text = "", onProgress = null, nativeOnly = false } = {}) {
  const cap = typeof window !== "undefined" ? window.Capacitor : null;
  if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) {
    try {
      const Filesystem = getPlugin(cap, "Filesystem");
      const Share = getPlugin(cap, "Share");
      const uri = await writeToCache(Filesystem, file, onProgress);
      await Share.share({ title, text, files: [uri], dialogTitle: title || "Share" });
      return "shared";
    } catch (e) {
      if (isCancel(e)) return "cancelled";
      if (nativeOnly) return "failed";
      // plugins not installed or failed: fall through to the web paths
    }
  }
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title, text });
      return "shared";
    }
  } catch (e) {
    if (e && e.name === "AbortError") return "cancelled";
  }
  try {
    downloadFile(file);
    return "downloaded";
  } catch (e) {
    return "cancelled";
  }
}

/* --------------------------- story card (9:16) --------------------------- */

function loadImage(src, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => { clearTimeout(t); resolve(img); };
    img.onerror = () => { clearTimeout(t); resolve(null); };
    img.src = src;
  });
}

const imgW = (img) => img.naturalWidth || img.width;
const imgH = (img) => img.naturalHeight || img.height;

function coverDraw(g, img, w, h) {
  const s = Math.max(w / imgW(img), h / imgH(img));
  const dw = imgW(img) * s;
  const dh = imgH(img) * s;
  g.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

// Vivid, bright pixels count more, so the backdrop picks the scene's "colour", not its shadows.
function dominantColor(img) {
  const c = document.createElement("canvas");
  c.width = 16;
  c.height = 16;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let r = 0, gr = 0, b = 0, wsum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const mx = Math.max(d[i], d[i + 1], d[i + 2]);
    const mn = Math.min(d[i], d[i + 1], d[i + 2]);
    const sat = mx ? (mx - mn) / mx : 0;
    const w = 0.15 + (sat * mx) / 255;
    r += d[i] * w;
    gr += d[i + 1] * w;
    b += d[i + 2] * w;
    wsum += w;
  }
  if (!wsum) return [255, 217, 59];
  let out = [r / wsum, gr / wsum, b / wsum];
  const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  if (lum < 70) {
    const f = 70 / Math.max(lum, 1);
    out = out.map((v) => Math.min(255, v * f));
  }
  return out.map(Math.round);
}

function chamferPath(g, x, y, w, h, c) {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x, y + h);
  g.lineTo(x, y + c);
  g.closePath();
}

function pillPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
  g.lineTo(x + w, y + h - r);
  g.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  g.lineTo(x + r, y + h);
  g.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  g.lineTo(x, y + r);
  g.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  g.closePath();
}

function wrapLines(g, text, maxW, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? cur + " " + w : w;
    if (g.measureText(test).width <= maxW || !cur) cur = test;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  const overflow = lines.length > maxLines || lines.some((l) => g.measureText(l).width > maxW);
  return { lines: lines.slice(0, maxLines), overflow };
}

const fmtDur = (sec) => {
  if (!sec || !isFinite(sec)) return "";
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
};

// info: { title, mood: {icon,label,color?}|null, isVideo, duration, episodeTag? }
export async function drawStoryCard(scene, info, scale = 1) {
  const k = scale;
  const theme = info.theme || "comic";
  const ROUND = { minimal: 30, neon: 26, tv: 60, sticker: 38, glass: 36 }[theme] || 0;
  const EXTRA_BOTTOM = { polaroid: 70, tv: 130 }[theme] || 0;
  const S = (n) => n * k;
  const W = Math.round(1080 * k);
  const H = Math.round(1920 * k);
  try {
    await Promise.all([document.fonts.load("96px Bangers"), document.fonts.load("bold 40px 'Space Mono'")]);
  } catch (e) { /* fonts unavailable: fall back below */ }
  const display = "Bangers, Impact, sans-serif";
  const mono = "'Space Mono', monospace";
  const img = scene.thumb ? await loadImage(scene.thumb) : null;
  const logo = await loadBrandLogo();

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");

  // base + soft backdrop (tiny copy stretched = natural blur, no ctx.filter needed)
  g.fillStyle = "#0a0a0c";
  g.fillRect(0, 0, W, H);
  const dom = img ? dominantColor(img) : [255, 217, 59];
  if (img) {
    const tiny = document.createElement("canvas");
    tiny.width = 27;
    tiny.height = 48;
    coverDraw(tiny.getContext("2d"), img, 27, 48);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.globalAlpha = 0.6;
    g.drawImage(tiny, 0, 0, W, H);
    g.globalAlpha = 1;
  }
  const wash = g.createRadialGradient(W / 2, S(780), 0, W / 2, S(780), S(1250));
  wash.addColorStop(0, `rgba(${dom[0]},${dom[1]},${dom[2]},0.5)`);
  wash.addColorStop(1, "rgba(10,10,12,0.92)");
  g.fillStyle = wash;
  g.fillRect(0, 0, W, H);
  const fade = g.createLinearGradient(0, S(1250), 0, H);
  fade.addColorStop(0, "rgba(10,10,12,0)");
  fade.addColorStop(1, "rgba(10,10,12,0.8)");
  g.fillStyle = fade;
  g.fillRect(0, S(1250), W, H - S(1250));
  if (theme === "neon") {
    g.fillStyle = "rgba(8,0,28,0.6)";
    g.fillRect(0, 0, W, H);
  }
  if (theme === "comic" || theme === "film") {
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let y = 18; y < 1920; y += 36) {
      for (let x = 18; x < 1080; x += 36) {
        g.beginPath();
        g.arc(S(x), S(y), S(3), 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  g.textAlign = "center";
  g.textBaseline = "alphabetic";

  // top label
  g.fillStyle = "rgba(255,255,255,0.72)";
  g.font = `bold ${S(40)}px ${mono}`;
  if ("letterSpacing" in g) g.letterSpacing = `${S(8)}px`;
  g.fillText("SCENE FROM", W / 2, S(250));
  if ("letterSpacing" in g) g.letterSpacing = "0px";

  // comic-framed artwork
  // measure the text block first, so the artwork band leaves room for it (no overlap on long titles)
  let fs = 132;
  let wrapped;
  do {
    g.font = `${S(fs)}px ${display}`;
    wrapped = wrapLines(g, info.title || "ToonVault", S(940), 2);
    fs -= 8;
  } while (wrapped.overflow && fs > 72);
  const lineUnits = (fs + 8) * 1.02; // line height in 1080-wide units
  const textH = wrapped.lines.length * lineUnits + (info.mood ? 30 + 92 : 0);
  const textTop = 1700 - textH; // keeps clear of the footer bar at 1768
  const maxW = 900;
  const maxH = Math.max(520, Math.min(980, textTop - 60 - 340)) - EXTRA_BOTTOM;
  const ar = img ? imgW(img) / imgH(img) : 1.5;
  const aw = Math.min(maxW, maxH * ar);
  const ah = aw / ar;
  const frame = 22;
  const fx = (1080 - aw) / 2;
  const fy = 340 + (maxH - ah) / 2;
  if (theme === "manga") {
    // speed lines bursting out from behind the panel
    const cx = S(540), cy = S(fy + ah / 2);
    g.fillStyle = "rgba(255,255,255,0.09)";
    const rays = 56;
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2) / rays / 2.2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a0) * S(2400), cy + Math.sin(a0) * S(2400));
      g.lineTo(cx + Math.cos(a1) * S(2400), cy + Math.sin(a1) * S(2400));
      g.closePath();
      g.fill();
    }
  }
  if (theme === "neon") {
    // synthwave floor grid
    g.save();
    g.strokeStyle = "rgba(255,43,214,0.22)";
    g.lineWidth = S(2);
    for (let y = 1280; y <= 1760; y += 48) { g.beginPath(); g.moveTo(0, S(y)); g.lineTo(W, S(y)); g.stroke(); }
    for (let x = -1080; x <= 2160; x += 120) { g.beginPath(); g.moveTo(S(540 + (x - 540) * 0.25), S(1280)); g.lineTo(S(x), S(1760)); g.stroke(); }
    g.restore();
  }
  if (theme === "film") {
    // black film strip with sprocket holes down both sides
    const bx = S(fx - 46), by = S(fy - 26), bw = S(aw + 92), bh = S(ah + 52);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(bx + S(16), by + S(16), bw, bh);
    g.fillStyle = "#050505";
    g.fillRect(bx, by, bw, bh);
    g.fillStyle = "#e9e6dc";
    for (let hy = fy - 12; hy + 28 < fy + ah + 24; hy += 44) {
      pillPath(g, S(fx - 36), S(hy), S(22), S(28), S(6));
      g.fill();
      pillPath(g, S(fx + aw + 14), S(hy), S(22), S(28), S(6));
      g.fill();
    }
  } else if (theme === "polaroid") {
    const px = S(fx - frame), py = S(fy - frame), pw = S(aw + frame * 2), ph = S(ah + frame * 2 + 70);
    g.fillStyle = "rgba(0,0,0,0.38)";
    g.fillRect(px + S(14), py + S(20), pw, ph);
    g.fillStyle = "#fbfaf6";
    g.fillRect(px, py, pw, ph);
    g.fillStyle = "rgba(255,217,59,0.8)";
    g.fillRect(W / 2 - S(90), py - S(26), S(180), S(52));
  } else if (theme === "minimal") {
    pillPath(g, S(fx), S(fy + 16), S(aw), S(ah), S(30));
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fill();
  } else if (theme === "neon") {
    const x = S(fx), y = S(fy), w = S(aw), h = S(ah);
    pillPath(g, x - S(14), y - S(14), w + S(28), h + S(28), S(40));
    g.fillStyle = "#05010f";
    g.fill();
    g.save();
    g.shadowColor = "#ff2bd6";
    g.shadowBlur = S(46);
    g.lineWidth = S(10);
    g.strokeStyle = "#ff2bd6";
    pillPath(g, x - S(14), y - S(14), w + S(28), h + S(28), S(40));
    g.stroke();
    g.shadowColor = "#00e5ff";
    g.shadowBlur = S(34);
    g.lineWidth = S(7);
    g.strokeStyle = "#00e5ff";
    pillPath(g, x - S(34), y - S(34), w + S(68), h + S(68), S(58));
    g.stroke();
    g.restore();
  } else if (theme === "tv") {
    const bx = S(fx - 54), by = S(fy - 54), bw = S(aw + 108), bh = S(ah + 54 + 54 + 90);
    g.fillStyle = "rgba(0,0,0,0.45)";
    pillPath(g, bx + S(16), by + S(20), bw, bh, S(84));
    g.fill();
    const body = g.createLinearGradient(bx, by, bx, by + bh);
    body.addColorStop(0, "#8f6e4c");
    body.addColorStop(1, "#573f2d");
    g.fillStyle = body;
    pillPath(g, bx, by, bw, bh, S(84));
    g.fill();
    g.lineWidth = S(8);
    g.strokeStyle = "#1a120b";
    g.stroke();
    g.fillStyle = "#0b0b0b";
    pillPath(g, S(fx - 18), S(fy - 18), S(aw + 36), S(ah + 36), S(76));
    g.fill();
    const ky = by + bh - S(58);
    g.fillStyle = "#1a120b";
    for (let i = 0; i < 6; i++) g.fillRect(bx + S(80) + i * S(20), ky - S(26), S(9), S(52));
    for (const kx of [bx + bw - S(170), bx + bw - S(96)]) {
      g.beginPath();
      g.arc(kx, ky, S(26), 0, Math.PI * 2);
      g.fillStyle = "#d9cdb8";
      g.fill();
      g.lineWidth = S(5);
      g.strokeStyle = "#1a120b";
      g.stroke();
      g.beginPath();
      g.moveTo(kx, ky - S(18));
      g.lineTo(kx, ky);
      g.stroke();
    }
  } else if (theme === "vhs") {
    g.fillStyle = "#000";
    g.fillRect(S(fx - 20), S(fy - 20), S(aw + 40), S(ah + 40));
  } else if (theme === "manga") {
    chamferPath(g, S(fx - 26) + S(14), S(fy - 26) + S(14), S(aw + 52), S(ah + 52), S(70));
    g.fillStyle = "#000";
    g.fill();
    chamferPath(g, S(fx - 26), S(fy - 26), S(aw + 52), S(ah + 52), S(70));
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = S(12);
    g.strokeStyle = "#000";
    g.stroke();
  } else if (theme === "sticker") {
    g.save();
    g.shadowColor = "rgba(0,0,0,0.55)";
    g.shadowBlur = S(44);
    g.shadowOffsetY = S(20);
    pillPath(g, S(fx - 30), S(fy - 30), S(aw + 60), S(ah + 60), S(ROUND + 30));
    g.fillStyle = "#ffffff";
    g.fill();
    g.restore();
    g.lineWidth = S(3);
    g.strokeStyle = "rgba(0,0,0,0.14)";
    pillPath(g, S(fx - 30), S(fy - 30), S(aw + 60), S(ah + 60), S(ROUND + 30));
    g.stroke();
  } else if (theme === "glass") {
    g.save();
    g.shadowColor = "rgba(0,0,0,0.45)";
    g.shadowBlur = S(54);
    g.shadowOffsetY = S(22);
    pillPath(g, S(fx - 26), S(fy - 26), S(aw + 52), S(ah + 52), S(ROUND + 26));
    g.fillStyle = "rgba(255,255,255,0.16)";
    g.fill();
    g.restore();
    g.lineWidth = S(4);
    g.strokeStyle = "rgba(255,255,255,0.6)";
    pillPath(g, S(fx - 26), S(fy - 26), S(aw + 52), S(ah + 52), S(ROUND + 26));
    g.stroke();
  } else {
    g.fillStyle = YELLOW;
    g.fillRect(S(fx - frame + 26), S(fy - frame + 26), S(aw + frame * 2), S(ah + frame * 2));
    g.fillStyle = PAPER;
    g.fillRect(S(fx - frame), S(fy - frame), S(aw + frame * 2), S(ah + frame * 2));
    g.strokeStyle = INK;
    g.lineWidth = S(8);
    g.strokeRect(S(fx - frame), S(fy - frame), S(aw + frame * 2), S(ah + frame * 2));
  }
  const clipped = ROUND > 0 || theme === "manga";
  if (clipped) {
    g.save();
    if (theme === "manga") chamferPath(g, S(fx), S(fy), S(aw), S(ah), S(46));
    else pillPath(g, S(fx), S(fy), S(aw), S(ah), S(ROUND));
    g.clip();
  }
  if (img) {
    g.drawImage(img, S(fx), S(fy), S(aw), S(ah));
  } else {
    g.fillStyle = YELLOW;
    g.fillRect(S(fx), S(fy), S(aw), S(ah));
    g.fillStyle = INK;
    g.font = `${S(120)}px ${display}`;
    g.fillText(info.isVideo ? "VIDEO CLIP" : "SCENE", W / 2, S(fy + ah / 2 + 40));
  }
  if (theme === "vhs" || theme === "tv") {
    g.fillStyle = theme === "vhs" ? "rgba(0,0,0,0.24)" : "rgba(0,0,0,0.13)";
    for (let y = fy; y < fy + ah; y += 6) g.fillRect(S(fx), S(y), S(aw), S(2.5));
  }
  if (theme === "tv" || theme === "glass" || theme === "sticker") {
    const glare = g.createLinearGradient(S(fx), S(fy), S(fx + aw * 0.7), S(fy + ah * 0.7));
    glare.addColorStop(0, "rgba(255,255,255,0.20)");
    glare.addColorStop(0.45, "rgba(255,255,255,0)");
    g.fillStyle = glare;
    g.fillRect(S(fx), S(fy), S(aw), S(ah));
  }
  if (theme === "vhs") {
    g.textBaseline = "alphabetic";
    g.font = `bold ${S(52)}px ${mono}`;
    g.textAlign = "right";
    g.fillStyle = "#000";
    g.fillText("PLAY ▶", S(fx + aw - 30) + S(3), S(fy + ah - 34) + S(3));
    g.fillStyle = "#ffffff";
    g.fillText("PLAY ▶", S(fx + aw - 30), S(fy + ah - 34));
    const tcode = info.duration ? "SP  " + fmtDur(info.duration) : "SP  0:00";
    g.fillStyle = "#000";
    g.fillText(tcode, S(fx + aw - 30) + S(3), S(fy + 82) + S(3));
    g.fillStyle = "#ffffff";
    g.fillText(tcode, S(fx + aw - 30), S(fy + 82));
    g.textAlign = "center";
  }
  if (theme === "manga") {
    // halftone tone in the bottom-right corner
    g.fillStyle = "rgba(0,0,0,0.6)";
    for (let y = fy; y < fy + ah; y += 22) {
      for (let x = fx; x < fx + aw; x += 22) {
        const r = Math.max(0, Math.min(9, ((x - fx) / aw + (y - fy) / ah - 1.1) * 18));
        if (r < 0.8) continue;
        g.beginPath();
        g.arc(S(x + 11), S(y + 11), S(r), 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  if (clipped) g.restore();
  if (theme === "comic") {
    g.lineWidth = S(5);
    g.strokeStyle = INK;
    g.strokeRect(S(fx), S(fy), S(aw), S(ah));
  }

  if (info.isVideo) {
    const label = "▶ CLIP" + (info.duration ? "  " + fmtDur(info.duration) : "");
    g.font = `${S(54)}px ${display}`;
    const tw = g.measureText(label).width;
    const pw = tw + S(54);
    const ph = S(84);
    const px = S(fx + 22);
    const py = S(fy + ah - 22) - ph;
    pillPath(g, px, py, pw, ph, ph / 2);
    g.fillStyle = YELLOW;
    g.fill();
    g.lineWidth = S(6);
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = INK;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, px + pw / 2, py + ph / 2 + S(3));
    g.textBaseline = "alphabetic";
  }

  // season / episode pill, top-left of the artwork
  const epTag = String(info.episodeTag || info.episode || scene.episode || "").trim();
  if (epTag) {
    g.font = `bold ${S(44)}px ${mono}`;
    let epText = epTag;
    const epMax = aw - 44 - 54 / k;
    while (epText.length > 3 && g.measureText(epText).width + S(54) > S(epMax)) epText = epText.slice(0, -1);
    if (epText !== epTag) epText += "…";
    const ew = g.measureText(epText).width + S(54);
    const eh = S(78);
    const ex = S(fx + 22);
    const ey = S(fy + 22);
    pillPath(g, ex, ey, ew, eh, eh / 2);
    g.fillStyle = INK;
    g.fill();
    g.lineWidth = S(5);
    g.strokeStyle = PAPER;
    g.stroke();
    g.fillStyle = "#ffffff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(epText, ex + ew / 2, ey + eh / 2 + S(3));
    g.textBaseline = "alphabetic";
  }

  // show title
  g.font = `${S(fs + 8)}px ${display}`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const lineH = S(lineUnits);
  let ty = S(textTop) + S(fs + 8);
  for (const line of wrapped.lines) {
    g.fillStyle = INK;
    g.fillText(line, W / 2 + S(6), ty + S(6));
    g.fillStyle = "#ffffff";
    g.fillText(line, W / 2, ty);
    ty += lineH;
  }

  // mood chip
  if (info.mood) {
    const text = `${info.mood.icon} ${info.mood.label}`;
    g.font = `bold ${S(44)}px ${mono}`;
    const mw = g.measureText(text).width + S(72);
    const mh = S(92);
    const mx = (W - mw) / 2;
    const my = ty - lineH + S(70);
    pillPath(g, mx, my, mw, mh, mh / 2);
    const tint = info.mood.color || null;
    g.fillStyle = tint || "rgba(255,255,255,0.12)";
    g.fill();
    g.lineWidth = S(3);
    g.strokeStyle = tint ? INK : "rgba(255,255,255,0.4)";
    g.stroke();
    g.fillStyle = tint ? INK : "#ffffff";
    g.textBaseline = "middle";
    g.fillText(text, W / 2, my + mh / 2 + S(3));
    g.textBaseline = "alphabetic";
  }

  // footer: logo + app name + "by Libz"
  g.fillStyle = YELLOW;
  g.fillRect(W / 2 - S(60), S(1768), S(120), S(8));
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `${S(66)}px ${display}`;
  if ("letterSpacing" in g) g.letterSpacing = `${S(4)}px`;
  const nameW = g.measureText(APP_NAME.toUpperCase()).width;
  const logoSize = logo ? S(104) : 0;
  const gap = logo ? S(22) : 0;
  const x0 = (W - (logoSize + gap + nameW)) / 2;
  drawBrandLogo(g, logo, x0, S(1790), logoSize);
  g.fillStyle = "#ffffff";
  g.fillText(APP_NAME.toUpperCase(), x0 + logoSize + gap, S(1848));
  if ("letterSpacing" in g) g.letterSpacing = "0px";
  g.fillStyle = "rgba(255,255,255,0.7)";
  g.font = `bold ${S(34)}px ${mono}`;
  g.fillText(APP_BY, x0 + logoSize + gap + S(4), S(1890));

  return c;
}
