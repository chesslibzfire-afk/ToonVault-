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
async function writeToCache(Filesystem, file) {
  const safe = (file.name || "file").replace(/[^\w.\-]+/g, "_");
  const path = `cartoon-verse-share/${Date.now()}-${safe}`;
  const CHUNK = 3 * 512 * 1024; // multiple of 3 bytes so every chunk is clean base64
  for (let off = 0; off === 0 || off < file.size; off += CHUNK) {
    const data = await blobToBase64(file.slice(off, off + CHUNK));
    if (off === 0) await Filesystem.writeFile({ path, data, directory: "CACHE", recursive: true });
    else await Filesystem.appendFile({ path, data, directory: "CACHE" });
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

// Resolves "shared" | "downloaded" | "cancelled". Never throws.
export async function shareFile(file, { title = "", text = "" } = {}) {
  const cap = typeof window !== "undefined" ? window.Capacitor : null;
  if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) {
    try {
      const Filesystem = getPlugin(cap, "Filesystem");
      const Share = getPlugin(cap, "Share");
      const uri = await writeToCache(Filesystem, file);
      await Share.share({ title, text, files: [uri], dialogTitle: title || "Share" });
      return "shared";
    } catch (e) {
      if (isCancel(e)) return "cancelled";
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
  const maxH = Math.max(520, Math.min(980, textTop - 60 - 340)) - (theme === "polaroid" ? 70 : 0);
  const ar = img ? imgW(img) / imgH(img) : 1.5;
  const aw = Math.min(maxW, maxH * ar);
  const ah = aw / ar;
  const frame = 22;
  const fx = (1080 - aw) / 2;
  const fy = 340 + (maxH - ah) / 2;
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
  } else {
    g.fillStyle = YELLOW;
    g.fillRect(S(fx - frame + 26), S(fy - frame + 26), S(aw + frame * 2), S(ah + frame * 2));
    g.fillStyle = PAPER;
    g.fillRect(S(fx - frame), S(fy - frame), S(aw + frame * 2), S(ah + frame * 2));
    g.strokeStyle = INK;
    g.lineWidth = S(8);
    g.strokeRect(S(fx - frame), S(fy - frame), S(aw + frame * 2), S(ah + frame * 2));
  }
  if (theme === "minimal") {
    g.save();
    pillPath(g, S(fx), S(fy), S(aw), S(ah), S(30));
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
  if (theme === "minimal") g.restore();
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
