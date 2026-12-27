import { APP_NAME, drawBrandLogo } from "./brand";

// One card layout shared by the story IMAGE and the framed story VIDEO, so they always match.
// Everything is laid out in a fixed 720 x 1280 space; callers scale the context for bigger canvases
// (the video is exported at 1080 x 1920 when the phone's encoder allows it).
//
//   blurred scene backdrop
//   cream comic-panel mat (92% of the width, thick ink border, flat offset shadow)
//     1. artwork / video window, with a duration badge
//     2. yellow show-title bar
//     3. mood + episode bar: [emoji stamp] prompt text ...... [S1 · E11]
//     4. dark footer bar: clapperboard + TOONVAULT ...... speaker icon (clips only)
//   Every block sits on the same left and right inner edges, with equal padding and gaps.

export const CARD_W = 720;
export const CARD_H = 1280;

export const INK = "#000000";
export const DARK = "#141418";
export const PAPER = "#FAF9F5";
export const MAT = "#FAF8F5";
export const YELLOW = "#FFD400";
const COMMENT_RED = "#E63B2E";
const DISPLAY = "Bangers, Impact, sans-serif";
const MONO = "'Space Mono', monospace";

const PAD = 16; // padding inside the mat, and the gap between stacked blocks
const BORDER = 3; // border on every inner block
const SHADOW = 10; // flat offset shadow
const CARD_FILL = 0.92; // card width as a share of the canvas width
const LIFT = 36; // keeps the card clear of the Reels buttons that sit low on the right

export const MAX_COMMENT = 120;
const FOOTER_H = 80;

// "scene" = the cream comic-page card. The others only change the mat colours; the blocks stay the same.
export const CARD_THEMES = {
  scene: { paper: MAT, edge: INK, edgeW: 4, shadow: INK, dots: false, holes: false },
  comic: { paper: PAPER, edge: INK, edgeW: 6, shadow: INK, dots: true, holes: false },
  film: { paper: "#0b0b0e", edge: "#050505", edgeW: 6, shadow: "rgba(0,0,0,0.5)", dots: true, holes: true },
  polaroid: { paper: "#fbfaf6", edge: "#e4e1d8", edgeW: 3, shadow: "rgba(0,0,0,0.38)", dots: false, holes: false },
  minimal: { paper: "#15151a", edge: "rgba(255,255,255,0.2)", edgeW: 3, shadow: "rgba(0,0,0,0)", dots: false, holes: false },
  neon: { paper: "#06020f", edge: "#ff2bd6", edgeW: 6, shadow: "rgba(0,229,255,0.4)", dots: false, holes: false, glow: "#00e5ff", rim: "#05010f" },
  tv: { paper: "#5b4330", edge: "#1a120b", edgeW: 9, shadow: "rgba(0,0,0,0.5)", dots: false, holes: false, rim: "#0b0b0b" },
  vhs: { paper: "#050505", edge: "#e8e8e8", edgeW: 3, shadow: "rgba(0,0,0,0)", dots: false, holes: false, scan: true },
  manga: { paper: "#ffffff", edge: INK, edgeW: 10, shadow: INK, dots: false, holes: false },
  sticker: { paper: "#ffffff", edge: "rgba(0,0,0,0.16)", edgeW: 3, shadow: "rgba(0,0,0,0.45)", dots: false, holes: false },
  glass: { paper: "rgba(255,255,255,0.16)", edge: "rgba(255,255,255,0.6)", edgeW: 4, shadow: "rgba(0,0,0,0.35)", dots: false, holes: false },
};

export const fmtClock = (sec) => {
  if (!sec || !isFinite(sec)) return "";
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
};

function themeOf(d) {
  return CARD_THEMES[d.theme] || CARD_THEMES.scene;
}

function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
}

// A border drawn fully INSIDE its box, so neighbouring blocks line up on exactly the same edges.
function insetStroke(g, x, y, w, h, lw, color) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
}

export function fitText(g, text, font, maxW, startPx, minPx) {
  let px = startPx;
  let out = text;
  do {
    g.font = font(px);
    px -= 2;
  } while (g.measureText(out).width > maxW && px >= minPx);
  if (g.measureText(out).width > maxW) {
    while (out.length > 3 && g.measureText(out + "…").width > maxW) out = out.slice(0, -1);
    out += "…";
  }
  return out;
}

// Wraps text into at most maxLines lines; breaks very long words; adds … if it had to cut.
function wrapText(g, text, maxW, maxLines) {
  const lines = [];
  let cur = "";
  const push = () => { if (cur) lines.push(cur); cur = ""; };
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let w = word;
    while (g.measureText(w).width > maxW && w.length > 1) {
      let cut = w.length - 1;
      while (cut > 1 && g.measureText(w.slice(0, cut)).width > maxW) cut--;
      if (cur) push();
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    const test = cur ? `${cur} ${w}` : w;
    if (g.measureText(test).width <= maxW) cur = test;
    else { push(); cur = w; }
  }
  push();
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && g.measureText(last + "…").width > maxW) last = last.slice(0, -1);
    kept[maxLines - 1] = last + "…";
    return kept;
  }
  return lines;
}

/**
 * Works out where everything goes. `g` must already be scaled to the 720x1280 space.
 * d: { title, comment, mood, episodeTag, isVideo, duration, theme, placeholder }
 */
export function layoutCard(g, aspect, d) {
  const cardW = Math.round(CARD_W * CARD_FILL);
  const cardX = Math.round((CARD_W - cardW) / 2);
  const mediaW = cardW - PAD * 2;
  const mediaH = Math.round(Math.min(760, Math.max(300, mediaW / (aspect || 16 / 9))));

  // show title: one big line if it fits, otherwise two lines
  const titleText = String(d.title || APP_NAME).toUpperCase();
  const titleMaxW = mediaW - 32;
  let titlePx = 40;
  let titleLines = [titleText];
  g.font = `${titlePx}px ${DISPLAY}`;
  while (g.measureText(titleText).width > titleMaxW && titlePx > 32) {
    titlePx -= 2;
    g.font = `${titlePx}px ${DISPLAY}`;
  }
  if (g.measureText(titleText).width > titleMaxW) {
    titlePx = 32;
    g.font = `${titlePx}px ${DISPLAY}`;
    titleLines = wrapText(g, titleText, titleMaxW, 2);
  }
  const titleLineH = titlePx + 6;
  const titleH = titleLines.length === 1 ? 64 : titleLines.length * titleLineH + 22;

  // mood + episode bar
  const note = String(d.comment || "").trim();
  const ep = String(d.episodeTag || "").trim();
  const mood = d.mood || null;
  let epText = "";
  let epW = 0;
  if (ep) {
    epText = fitText(g, ep, (px) => `bold ${px}px ${MONO}`, 200, 26, 18);
    epW = g.measureText(epText).width + 30;
  }
  const stamp = 54;
  const leftPad = mood ? 10 + stamp + 14 : 18;
  const textMaxW = mediaW - leftPad - (epW ? epW + 10 + 14 : 18);
  const emojiOnly = !!d.emojiOnly && !!note;
  const barText = note || (mood ? mood.label : "") || (d.placeholder ? "Your comment shows here" : "");
  const placeholder = !note && !mood && !!d.placeholder;
  const barFont = emojiOnly ? `44px sans-serif` : `bold 26px ${MONO}`;
  g.font = barFont;
  const lines = barText ? wrapText(g, barText, textMaxW, emojiOnly ? 2 : 4) : [];
  const lineH = emojiOnly ? 52 : 33;
  const hasBar = !!(barText || ep || mood);
  const barH = hasBar ? Math.max(78, lines.length * lineH + 30) : 0;

  const footerH = FOOTER_H;

  // vertical stack: PAD, media, GAP, title, GAP, bar, GAP, footer, PAD
  const cardH = PAD + mediaH + PAD + titleH + (hasBar ? PAD + barH : 0) + PAD + footerH + PAD;
  const cardY = Math.max(20, Math.round((CARD_H - cardH) / 2) - LIFT);
  const mediaX = cardX + PAD;
  const mediaY = cardY + PAD;
  const titleY = mediaY + mediaH + PAD;
  const barY = titleY + titleH + PAD;
  const footerY = (hasBar ? barY + barH : titleY + titleH) + PAD;
  return {
    cardX, cardY, cardW, cardH, mediaX, mediaY, mediaW, mediaH,
    titleY, titleH, titleLines, titlePx, titleLineH,
    barY, barH, hasBar, lines, lineH, leftPad, stamp, epText, epW, note, mood, placeholder, emojiOnly,
    footerY, footerH, duration: d.isVideo ? d.duration : 0,
  };
}

/**
 * One fixed card for several clips. Each clip keeps its own title, comment/mood and episode tag,
 * but every block gets the room the largest clip needs, so the frame and picture window never jump
 * when the combined video switches clips.
 *
 * entries: [{ aspect, d }] in play order (d as for layoutCard).
 * Returns one layout per entry, all sharing the same geometry; pass each with its own d to drawCardStatic.
 */
export function layoutCardShared(g, entries) {
  const list = Array.isArray(entries) ? entries : [];
  const lays = list.map((e) => layoutCard(g, e.aspect, e.d));
  if (!lays.length) return [];
  const base = lays[0];
  const mediaH = Math.max(...lays.map((L) => L.mediaH));
  const titleH = Math.max(...lays.map((L) => L.titleH));
  const hasBar = lays.some((L) => L.hasBar);
  const barH = Math.max(0, ...lays.map((L) => (L.hasBar ? L.barH : 0)));

  const cardH = PAD + mediaH + PAD + titleH + (hasBar ? PAD + barH : 0) + PAD + FOOTER_H + PAD;
  const cardY = Math.max(20, Math.round((CARD_H - cardH) / 2) - LIFT);
  const mediaX = base.cardX + PAD;
  const mediaY = cardY + PAD;
  const titleY = mediaY + mediaH + PAD;
  const barY = titleY + titleH + PAD;
  const footerY = (hasBar ? barY + barH : titleY + titleH) + PAD;

  const master = {
    cardX: base.cardX, cardY, cardW: base.cardW, cardH,
    mediaX, mediaY, mediaW: base.mediaW, mediaH,
    titleY, titleH, barY, barH, hasBar,
    footerY, footerH: FOOTER_H,
  };
  return lays.map((L) => ({
    ...master,
    titleLines: L.titleLines, titlePx: L.titlePx, titleLineH: L.titleLineH,
    lines: L.lines, lineH: L.lineH, leftPad: L.leftPad, stamp: L.stamp,
    epText: L.epText, epW: L.epW, note: L.note, mood: L.mood,
    placeholder: L.placeholder, emojiOnly: L.emojiOnly, duration: L.duration,
  }));
}

/** Draws the backdrop, mat, title bar, mood bar and footer. The artwork window is left black. */
export function drawCardStatic(g, L, d) {
  const th = themeOf(d);
  const dom = d.dom || [255, 217, 59];

  // blurred backdrop
  g.fillStyle = `rgb(${dom.map((v) => Math.round(v * 0.5)).join(",")})`;
  g.fillRect(0, 0, CARD_W, CARD_H);
  if (d.img) {
    const tiny = document.createElement("canvas");
    tiny.width = 18;
    tiny.height = 32;
    const tg = tiny.getContext("2d");
    const iw = d.img.naturalWidth || d.img.width;
    const ih = d.img.naturalHeight || d.img.height;
    const s = Math.max(18 / iw, 32 / ih);
    tg.drawImage(d.img, (iw - 18 / s) / 2, (ih - 32 / s) / 2, 18 / s, 32 / s, 0, 0, 18, 32);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.globalAlpha = 0.55;
    g.drawImage(tiny, 0, 0, CARD_W, CARD_H);
    g.globalAlpha = 1;
  }
  const wash = g.createRadialGradient(CARD_W / 2, CARD_H / 2, 0, CARD_W / 2, CARD_H / 2, 900);
  wash.addColorStop(0, `rgba(${dom[0]},${dom[1]},${dom[2]},0.4)`);
  wash.addColorStop(1, "rgba(10,10,12,0.62)");
  g.fillStyle = wash;
  g.fillRect(0, 0, CARD_W, CARD_H);
  if (th.dots) {
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let y = 12; y < CARD_H; y += 24) {
      for (let x = 12; x < CARD_W; x += 24) {
        g.beginPath();
        g.arc(x, y, 2, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // mat: flat offset shadow (no blur), cream panel, ink border drawn inside the edge
  g.fillStyle = th.shadow;
  g.fillRect(L.cardX + SHADOW, L.cardY + SHADOW, L.cardW, L.cardH);
  g.fillStyle = th.paper;
  g.fillRect(L.cardX, L.cardY, L.cardW, L.cardH);
  insetStroke(g, L.cardX, L.cardY, L.cardW, L.cardH, th.edgeW, th.edge);
  if (th.holes) {
    g.fillStyle = "#e9e6dc";
    for (let hy = L.cardY + 8; hy + 12 < L.cardY + L.cardH - 4; hy += 28) {
      g.fillRect(L.cardX + 3, hy, 8, 12);
      g.fillRect(L.cardX + L.cardW - 11, hy, 8, 12);
    }
  }
  if (th.glow) {
    g.save();
    g.shadowColor = th.glow;
    g.shadowBlur = 26;
    g.strokeStyle = th.glow;
    g.lineWidth = 4;
    g.strokeRect(L.cardX - 12, L.cardY - 12, L.cardW + 24, L.cardH + 24);
    g.restore();
  }
  if (th.scan) {
    g.fillStyle = "rgba(255,255,255,0.045)";
    for (let sy = L.cardY; sy < L.cardY + L.cardH; sy += 5) g.fillRect(L.cardX, sy, L.cardW, 2);
  }
  if (th.rim) {
    g.fillStyle = th.rim;
    g.fillRect(L.mediaX - 6, L.mediaY - 6, L.mediaW + 12, L.mediaH + 12);
  }

  // 1. artwork window (black underlay; the picture or video and its border are drawn on top)
  g.fillStyle = "#000000";
  g.fillRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);

  // 2. show-title bar
  g.fillStyle = YELLOW;
  g.fillRect(L.mediaX, L.titleY, L.mediaW, L.titleH);
  insetStroke(g, L.mediaX, L.titleY, L.mediaW, L.titleH, BORDER, INK);
  g.fillStyle = "#111111";
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.font = `${L.titlePx}px ${DISPLAY}`;
  if ("letterSpacing" in g) g.letterSpacing = "0.5px";
  const titleBlock = L.titleLines.length * L.titleLineH;
  let ty = L.titleY + L.titleH / 2 - titleBlock / 2 + L.titleLineH / 2;
  for (const line of L.titleLines) {
    g.fillText(line, L.mediaX + 16, ty + 2);
    ty += L.titleLineH;
  }
  if ("letterSpacing" in g) g.letterSpacing = "0px";

  // 3. mood + episode bar
  if (L.hasBar) {
    const hasText = L.lines.length > 0;
    const fill = L.placeholder ? "#3b3b44" : hasText ? (L.mood && L.mood.color) || COMMENT_RED : "#111111";
    g.fillStyle = fill;
    g.fillRect(L.mediaX, L.barY, L.mediaW, L.barH);
    insetStroke(g, L.mediaX, L.barY, L.mediaW, L.barH, BORDER, INK);
    const midY = L.barY + L.barH / 2;

    if (L.mood) {
      const sx = L.mediaX + 10;
      const sy = midY - L.stamp / 2;
      g.fillStyle = DARK;
      g.fillRect(sx, sy, L.stamp, L.stamp);
      insetStroke(g, sx, sy, L.stamp, L.stamp, 2, INK);
      g.font = "32px sans-serif";
      g.textAlign = "center";
      g.fillStyle = "#ffffff";
      g.fillText(L.mood.icon || "", sx + L.stamp / 2, midY + 2);
    }
    if (hasText) {
      g.textAlign = "left";
      g.font = L.emojiOnly ? `44px sans-serif` : `bold 26px ${MONO}`;
      g.fillStyle = L.placeholder ? "#b9b9c4" : luminance(fill) > 0.6 ? "#111111" : "#ffffff";
      const total = L.lines.length * L.lineH;
      let y = midY - total / 2 + L.lineH / 2;
      for (const line of L.lines) {
        g.fillText(line, L.mediaX + L.leftPad, y + 1);
        y += L.lineH;
      }
    }
    if (L.epText) {
      const eh = 48;
      const ex = hasText ? L.mediaX + L.mediaW - 10 - L.epW : L.mediaX + (L.mediaW - L.epW) / 2;
      g.fillStyle = "#111111";
      g.fillRect(ex, midY - eh / 2, L.epW, eh);
      insetStroke(g, ex, midY - eh / 2, L.epW, eh, 2, INK);
      g.font = `bold 26px ${MONO}`;
      g.textAlign = "center";
      g.fillStyle = YELLOW;
      g.fillText(L.epText, ex + L.epW / 2, midY + 2);
    }
  }

  // 4. footer bar
  g.fillStyle = DARK;
  g.fillRect(L.mediaX, L.footerY, L.mediaW, L.footerH);
  insetStroke(g, L.mediaX, L.footerY, L.mediaW, L.footerH, BORDER, INK);
  const fy = L.footerY + L.footerH / 2;
  let nameX = L.mediaX + 16;
  if (d.logo) {
    drawBrandLogo(g, d.logo, L.mediaX + 14, fy - 25, 50);
    nameX = L.mediaX + 14 + 50 + 14;
  }
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = "#ffffff";
  g.font = `italic 46px ${DISPLAY}`;
  if ("letterSpacing" in g) g.letterSpacing = "1px";
  g.fillText(APP_NAME.toUpperCase(), nameX, fy + 3);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
  if (d.isVideo) drawSpeaker(g, L.mediaX + L.mediaW - 38, fy, "#ffffff");
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
}

function drawSpeaker(g, cx, cy, color) {
  g.save();
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = 3.5;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(cx - 16, cy - 7);
  g.lineTo(cx - 8, cy - 7);
  g.lineTo(cx + 2, cy - 16);
  g.lineTo(cx + 2, cy + 16);
  g.lineTo(cx - 8, cy + 7);
  g.lineTo(cx - 16, cy + 7);
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(cx + 2, cy, 9, -0.9, 0.9);
  g.stroke();
  g.beginPath();
  g.arc(cx + 2, cy, 17, -0.9, 0.9);
  g.stroke();
  g.restore();
}

/** Draws a still picture into the artwork window (cover fit). */
export function drawCardImage(g, L, img, d, crop) {
  if (img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const c = crop || { sx: 0, sy: 0, sw: iw, sh: ih }; // the part of the picture to show (black bars already cut off)
    const s = Math.max(L.mediaW / c.sw, L.mediaH / c.sh);
    const sw = L.mediaW / s;
    const sh = L.mediaH / s;
    g.drawImage(img, c.sx + (c.sw - sw) / 2, c.sy + (c.sh - sh) / 2, sw, sh, L.mediaX, L.mediaY, L.mediaW, L.mediaH);
  } else {
    g.fillStyle = YELLOW;
    g.fillRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);
    g.fillStyle = "#111111";
    g.font = `80px ${DISPLAY}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(d && d.isVideo ? "VIDEO CLIP" : "SCENE", L.mediaX + L.mediaW / 2, L.mediaY + L.mediaH / 2);
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
  }
}

/** Sits on top of the artwork / video: its border and the duration badge. Call after the picture or frame. */
export function drawMediaOverlay(g, L) {
  insetStroke(g, L.mediaX, L.mediaY, L.mediaW, L.mediaH, BORDER, INK);
  const label = fmtClock(L.duration);
  if (!label) return;
  g.font = `bold 24px ${MONO}`;
  const w = g.measureText(label).width + 30;
  const h = 40;
  const x = L.mediaX + L.mediaW - 12 - w;
  const y = L.mediaY + L.mediaH - 12 - h;
  g.fillStyle = "#111111";
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, h / 2);
  else g.rect(x, y, w, h);
  g.fill();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, x + w / 2, y + h / 2 + 1);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
}
