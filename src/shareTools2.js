import { loadBrandLogo } from "./brand";
import { CARD_W, CARD_H, layoutCard, drawCardStatic, drawCardImage, drawMediaOverlay } from "./cardLayout";
import { detectBars, cropRect } from "./autoCrop";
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

// info: { title, comment, mood: {icon,label,color?}|null, isVideo, duration, episodeTag?, theme? }
export async function drawStoryCard(scene, info, scale = 1) {
  const W = Math.round(1080 * scale);
  const H = Math.round(1920 * scale);
  try {
    await Promise.all([document.fonts.load("40px Bangers"), document.fonts.load("22px 'Space Mono'"), document.fonts.load("bold 22px 'Space Mono'")]);
  } catch (e) { /* fonts unavailable: fall back below */ }
  const img = scene.thumb ? await loadImage(scene.thumb) : null;
  const logo = await loadBrandLogo();
  const dom = img ? dominantColor(img) : [255, 217, 59];

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  g.scale(W / CARD_W, H / CARD_H);

  const d = {
    title: info.title || "ToonVault",
    comment: info.comment || "",
    emojiOnly: !!info.emojiOnly,
    mood: info.mood || null,
    episodeTag: String(info.episodeTag || info.episode || scene.episode || "").trim(),
    isVideo: !!info.isVideo,
    duration: info.duration || 0,
    theme: info.theme || "scene",
    placeholder: !!info.placeholder,
    dom,
    img,
    logo,
  };
  // black bars around the picture are cut off (info.crop: off | auto | z1 | z2)
  const mode = info.crop || "auto";
  const crop = img ? cropRect(imgW(img), imgH(img), mode === "off" ? null : detectBars(img, imgW(img), imgH(img)), mode) : null;
  const L = layoutCard(g, crop ? crop.sw / crop.sh : 4 / 3, d);
  drawCardStatic(g, L, d);
  drawCardImage(g, L, img, d, crop);
  drawMediaOverlay(g, L);
  return c;
}
