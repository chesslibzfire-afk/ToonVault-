import { APP_NAME, drawBrandLogo } from "./brand";

// One card layout shared by the story IMAGE and the framed story VIDEO, so they always match.
// Everything is drawn in a fixed 720 x 1280 space; callers scale the context for bigger canvases.
//
//   blurred scene backdrop
//   framed card
//     artwork / video (with a duration chip)
//     yellow show-title bar
//     comment bar: [mood emoji] your comment ........ [S1 · E11]
//     footer: logo + TOONVAULT ........ speaker icon (clips only)

export const CARD_W = 720;
export const CARD_H = 1280;

export const INK = "#14140f";
export const PAPER = "#FAF9F5";
export const YELLOW = "#FFD93B";
const COMMENT_RED = "#E63B2E";
const DISPLAY = "Bangers, Impact, sans-serif";
const MONO = "'Space Mono', monospace";

export const MAX_COMMENT = 120;

// "scene" = the look from the reference photo: the frame takes a dark shade of the scene's own colour.
export const CARD_THEMES = {
  scene: { paper: null, edge: INK, edgeW: 5, shadow: "rgba(8,6,4,0.85)", text: "#F3E9D8", dots: false, holes: false },
  comic: { paper: PAPER, edge: INK, edgeW: 6, shadow: INK, text: INK, dots: true, holes: false },
  film: { paper: "#0b0b0e", edge: "#050505", edgeW: 6, shadow: "rgba(0,0,0,0.5)", text: PAPER, dots: true, holes: true },
  polaroid: { paper: "#fbfaf6", edge: "#e4e1d8", edgeW: 3, shadow: "rgba(0,0,0,0.38)", text: INK, dots: false, holes: false },
  minimal: { paper: "#15151a", edge: "rgba(255,255,255,0.2)", edgeW: 3, shadow: "rgba(0,0,0,0)", text: PAPER, dots: false, holes: false },
  neon: { paper: "#06020f", edge: "#ff2bd6", edgeW: 6, shadow: "rgba(0,229,255,0.4)", text: PAPER, dots: false, holes: false, glow: "#00e5ff", rim: "#05010f" },
  tv: { paper: "#5b4330", edge: "#1a120b", edgeW: 9, shadow: "rgba(0,0,0,0.5)", text: "#F3E9D8", dots: false, holes: false, rim: "#0b0b0b" },
  vhs: { paper: "#050505", edge: "#e8e8e8", edgeW: 3, shadow: "rgba(0,0,0,0)", text: "#F5F5F5", dots: false, holes: false, scan: true },
  manga: { paper: "#ffffff", edge: INK, edgeW: 10, shadow: INK, text: INK, dots: false, holes: false },
  sticker: { paper: "#ffffff", edge: "rgba(0,0,0,0.16)", edgeW: 3, shadow: "rgba(0,0,0,0.45)", text: INK, dots: false, holes: false },
  glass: { paper: "rgba(255,255,255,0.16)", edge: "rgba(255,255,255,0.6)", edgeW: 4, shadow: "rgba(0,0,0,0.35)", text: PAPER, dots: false, holes: false },
};

export const fmtClock = (sec) => {
  if (!sec || !isFinite(sec)) return "";
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
};

function themeOf(d) {
  const base = CARD_THEMES[d.theme] || CARD_THEMES.scene;
  if (base.paper) return base;
  const dom = d.dom || [255, 217, 59];
  // dark, slightly muted version of the scene colour (the brown frame in the reference)
  const mix = (v) => Math.round(v * 0.42 + 24);
  return { ...base, paper: `rgb(${mix(dom[0])},${mix(dom[1])},${mix(dom[2])})` };
}

function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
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
function wrapComment(g, text, maxW, maxLines) {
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
 * d: { title, comment, mood, episodeTag, isVideo, duration, theme }
 */
export function layoutCard(g, aspect, d) {
  const pad = 24;
  const cardX = 48;
  const cardW = 624;
  const mediaW = cardW - pad * 2;
  const mediaH = Math.round(Math.min(780, Math.max(330, mediaW / (aspect || 1.5))));
  const titleH = 56;
  const note = String(d.comment || "").trim();
  const ep = String(d.episodeTag || "").trim();
  const mood = d.mood || null;

  // comment bar
  let epText = "";
  let epW = 0;
  if (ep) {
    epText = fitText(g, ep, (px) => `bold ${px}px ${MONO}`, 190, 22, 16);
    epW = g.measureText(epText).width + 28;
  }
  const leftPad = mood ? 70 : 18;
  const textMaxW = mediaW - leftPad - (epW ? epW + 22 : 18);
  const barText = note || (mood ? mood.label : "") || (d.placeholder ? "Your comment shows here" : "");
  const placeholder = !note && !mood && !!d.placeholder;
  let lines = [];
  g.font = `22px ${MONO}`;
  if (barText) lines = wrapComment(g, barText, textMaxW, 3);
  const lineH = 30;
  const hasBar = !!(barText || ep);
  const barH = hasBar ? Math.max(64, lines.length * lineH + 26) : 0;

  const footerH = 74;
  const cardH = pad + mediaH + 16 + titleH + (hasBar ? 12 + barH : 0) + 14 + footerH;
  const cardY = Math.round((CARD_H - cardH) / 2);
  const mediaX = cardX + pad;
  const mediaY = cardY + pad;
  const titleY = mediaY + mediaH + 16;
  const barY = titleY + titleH + 12;
  const dividerY = (hasBar ? barY + barH : titleY + titleH) + 14;
  return {
    cardX, cardY, cardW, cardH, mediaX, mediaY, mediaW, mediaH,
    titleY, titleH, barY, barH, hasBar, lines, lineH, leftPad, epText, epW, note, mood, placeholder,
    dividerY, footerH, duration: d.isVideo ? d.duration : 0,
  };
}

/** Draws the backdrop, frame, title bar, comment bar and footer. The artwork area is left black. */
export function drawCardStatic(g, L, d) {
  const th = themeOf(d);
  const dom = d.dom || [255, 217, 59];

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
  wash.addColorStop(1, "rgba(10,10,12,0.6)");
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

  // card: hard shadow, body, border
  g.fillStyle = th.shadow;
  g.fillRect(L.cardX + 12, L.cardY + 12, L.cardW, L.cardH);
  g.fillStyle = th.paper;
  g.fillRect(L.cardX, L.cardY, L.cardW, L.cardH);
  g.strokeStyle = th.edge;
  g.lineWidth = th.edgeW;
  g.strokeRect(L.cardX, L.cardY, L.cardW, L.cardH);
  if (th.holes) {
    g.fillStyle = "#e9e6dc";
    for (let hy = L.cardY + 14; hy + 14 < L.cardY + L.cardH - 6; hy += 30) {
      g.fillRect(L.cardX + 7, hy, 10, 14);
      g.fillRect(L.cardX + L.cardW - 17, hy, 10, 14);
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
    g.fillRect(L.mediaX - 8, L.mediaY - 8, L.mediaW + 16, L.mediaH + 16);
  }
  // artwork well (dark border around the picture, like the reference)
  g.fillStyle = "#050505";
  g.fillRect(L.mediaX - 5, L.mediaY - 5, L.mediaW + 10, L.mediaH + 10);
  g.fillStyle = "#000";
  g.fillRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);

  // show title bar (full width, yellow)
  g.textBaseline = "middle";
  g.textAlign = "left";
  const titleText = fitText(g, d.title || APP_NAME, (px) => `${px}px ${DISPLAY}`, L.mediaW - 36, 40, 22);
  g.fillStyle = YELLOW;
  g.fillRect(L.mediaX, L.titleY, L.mediaW, L.titleH);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(L.mediaX, L.titleY, L.mediaW, L.titleH);
  g.fillStyle = INK;
  g.fillText(titleText.toUpperCase(), L.mediaX + 18, L.titleY + L.titleH / 2 + 2);

  // comment bar
  if (L.hasBar) {
    const hasText = L.lines.length > 0;
    const fill = L.placeholder ? "#3b3b44" : hasText ? (L.mood && L.mood.color) || COMMENT_RED : INK;
    g.fillStyle = fill;
    g.fillRect(L.mediaX, L.barY, L.mediaW, L.barH);
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.strokeRect(L.mediaX, L.barY, L.mediaW, L.barH);
    const midY = L.barY + L.barH / 2;

    if (L.mood) {
      const s = 46;
      const sx = L.mediaX + 12;
      const sy = midY - s / 2;
      g.fillStyle = INK;
      g.fillRect(sx, sy, s, s);
      g.strokeStyle = "rgba(255,255,255,0.28)";
      g.lineWidth = 2;
      g.strokeRect(sx + 1, sy + 1, s - 2, s - 2);
      g.font = "28px sans-serif";
      g.textAlign = "center";
      g.fillStyle = "#fff";
      g.fillText(L.mood.icon || "", sx + s / 2, midY + 2);
    }
    if (hasText) {
      g.textAlign = "left";
      g.font = `22px ${MONO}`;
      g.fillStyle = L.placeholder ? "#b9b9c4" : luminance(fill) > 0.62 ? INK : "#ffffff";
      const total = L.lines.length * L.lineH;
      let ty = midY - total / 2 + L.lineH / 2;
      for (const line of L.lines) {
        g.fillText(line, L.mediaX + L.leftPad, ty + 1);
        ty += L.lineH;
      }
    }
    if (L.epText) {
      const eh = 44;
      const ex = hasText ? L.mediaX + L.mediaW - 10 - L.epW : L.mediaX + (L.mediaW - L.epW) / 2;
      g.fillStyle = INK;
      g.fillRect(ex, midY - eh / 2, L.epW, eh);
      g.strokeStyle = "rgba(255,255,255,0.28)";
      g.lineWidth = 2;
      g.strokeRect(ex + 1, midY - eh / 2 + 1, L.epW - 2, eh - 2);
      g.font = `bold 22px ${MONO}`;
      g.textAlign = "center";
      g.fillStyle = YELLOW;
      g.fillText(L.epText, ex + L.epW / 2, midY + 2);
    }
  }

  // footer: divider, logo + app name, speaker icon (clips)
  g.fillStyle = th.text;
  g.globalAlpha = 0.9;
  g.fillRect(L.mediaX, L.dividerY, L.mediaW, 3);
  g.globalAlpha = 1;
  const fy = L.dividerY + 3 + (L.footerH - 3) / 2;
  let nameX = L.mediaX;
  if (d.logo) {
    drawBrandLogo(g, d.logo, L.mediaX, fy - 22, 44);
    nameX = L.mediaX + 44 + 14;
  }
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.font = `38px ${DISPLAY}`;
  if ("letterSpacing" in g) g.letterSpacing = "1px";
  g.fillStyle = th.text;
  g.fillText(APP_NAME.toUpperCase(), nameX, fy + 3);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
  if (d.isVideo) drawSpeaker(g, L.mediaX + L.mediaW - 30, fy, th.text);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
}

function drawSpeaker(g, cx, cy, color) {
  g.save();
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(cx - 14, cy - 6);
  g.lineTo(cx - 7, cy - 6);
  g.lineTo(cx + 1, cy - 14);
  g.lineTo(cx + 1, cy + 14);
  g.lineTo(cx - 7, cy + 6);
  g.lineTo(cx - 14, cy + 6);
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(cx + 1, cy, 8, -0.9, 0.9);
  g.stroke();
  g.beginPath();
  g.arc(cx + 1, cy, 15, -0.9, 0.9);
  g.stroke();
  g.restore();
}

/** Draws a still picture into the artwork well (cover fit). */
export function drawCardImage(g, L, img, d) {
  if (img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const s = Math.max(L.mediaW / iw, L.mediaH / ih);
    const sw = L.mediaW / s;
    const sh = L.mediaH / s;
    g.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, L.mediaX, L.mediaY, L.mediaW, L.mediaH);
  } else {
    g.fillStyle = YELLOW;
    g.fillRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);
    g.fillStyle = INK;
    g.font = `80px ${DISPLAY}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(d && d.isVideo ? "VIDEO CLIP" : "SCENE", L.mediaX + L.mediaW / 2, L.mediaY + L.mediaH / 2);
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
  }
}

/** Things that sit on top of the artwork / video: the duration chip. Call after the picture or frame. */
export function drawMediaOverlay(g, L) {
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);
  const label = fmtClock(L.duration);
  if (!label) return;
  g.font = `bold 21px ${MONO}`;
  const w = g.measureText(label).width + 28;
  const h = 38;
  const x = L.mediaX + L.mediaW - 14 - w;
  const y = L.mediaY + L.mediaH - 14 - h;
  g.fillStyle = "rgba(10,10,12,0.72)";
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, 10);
  else g.rect(x, y, w, h);
  g.fill();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, x + w / 2, y + h / 2 + 1);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
}
