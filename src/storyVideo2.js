import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import { APP_NAME, APP_BY, loadBrandLogo, drawBrandLogo } from "./brand";

// Renders a clip INSIDE the comic-book 9:16 story card and records it as a playable video.
//
//   canvas 720x1280  <-  soft scene-colour backdrop + comic card + the live <video> frame
//   WebCodecs (VideoEncoder + AudioEncoder + Mp4Muxer) -> real .mp4 with exact moov duration
//   Fallback: canvas.captureStream(30) + MediaRecorder
const INK = "#14140f";
const PAPER = "#FAF9F5";
const YELLOW = "#FFD93B";
const VIDEO_THEMES = {
  comic: { paper: PAPER, edge: INK, edgeW: 6, shadow: INK, text: INK, dots: true, holes: false },
  film: { paper: "#0b0b0e", edge: "#050505", edgeW: 6, shadow: "rgba(0,0,0,0.5)", text: "#FAF9F5", dots: true, holes: true },
  polaroid: { paper: "#fbfaf6", edge: "#e4e1d8", edgeW: 3, shadow: "rgba(0,0,0,0.38)", text: INK, dots: false, holes: false },
  minimal: { paper: "#15151a", edge: "rgba(255,255,255,0.2)", edgeW: 3, shadow: "rgba(0,0,0,0)", text: "#FAF9F5", dots: false, holes: false },
  neon: { paper: "#06020f", edge: "#ff2bd6", edgeW: 6, shadow: "rgba(0,229,255,0.4)", text: "#FAF9F5", dots: false, holes: false, glow: "#00e5ff", rim: "#05010f" },
  tv: { paper: "#5b4330", edge: "#1a120b", edgeW: 9, shadow: "rgba(0,0,0,0.5)", text: "#F3E9D8", dots: false, holes: false, rim: "#0b0b0b" },
  vhs: { paper: "#050505", edge: "#e8e8e8", edgeW: 3, shadow: "rgba(0,0,0,0)", text: "#F5F5F5", dots: false, holes: false, scan: true },
  manga: { paper: "#ffffff", edge: INK, edgeW: 10, shadow: INK, text: INK, dots: false, holes: false },
  sticker: { paper: "#ffffff", edge: "rgba(0,0,0,0.16)", edgeW: 3, shadow: "rgba(0,0,0,0.45)", text: INK, dots: false, holes: false },
  glass: { paper: "rgba(255,255,255,0.16)", edge: "rgba(255,255,255,0.6)", edgeW: 4, shadow: "rgba(0,0,0,0.35)", text: "#FAF9F5", dots: false, holes: false },
};
const W = 720;
const H = 1280;

/* ------------------------------ helpers ------------------------------ */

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

// Vivid, bright pixels count more, so the backdrop picks the scene's colour, not its shadows.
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

function waitForEvent(el, names, timeoutMs, message) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      names.forEach((n) => el.removeEventListener(n, ok));
      el.removeEventListener("error", bad);
    };
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error(message)); };
    const timer = setTimeout(bad, timeoutMs);
    names.forEach((n) => el.addEventListener(n, ok));
    el.addEventListener("error", bad);
    if (el.readyState >= 2) ok();
  });
}

// Prefer MP4 (Instagram/WhatsApp accept it); fall back to WebM when the phone can't record MP4.
function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  const ok = (t) => {
    try {
      return MediaRecorder.isTypeSupported(t);
    } catch (e) {
      return false;
    }
  };
  return candidates.find(ok) || "";
}

/* ------------------------------ card layout ------------------------------ */

function layout(aspect, hasMoodOrEp) {
  const pad = 24;
  const cardX = 48;
  const cardW = 624;
  const mediaW = cardW - pad * 2;
  const mediaH = Math.round(Math.min(800, Math.max(330, mediaW / aspect)));
  const infoH = 56 + (hasMoodOrEp ? 22 + 52 : 0) + 28 + 44 + 26;
  const cardH = pad + mediaH + 22 + infoH;
  const cardY = Math.round((H - cardH) / 2);
  return { cardX, cardY, cardW, cardH, mediaX: cardX + pad, mediaY: cardY + pad, mediaW, mediaH, infoY: cardY + pad + mediaH + 22 };
}

function fitText(g, text, font, maxW, startPx, minPx) {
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

function drawStatic(g, L, d) {
  const display = "Bangers, Impact, sans-serif";
  const mono = "'Space Mono', monospace";
  const th = VIDEO_THEMES[d.theme] || VIDEO_THEMES.comic;

  g.fillStyle = `rgb(${d.dom.map((v) => Math.round(v * 0.5)).join(",")})`;
  g.fillRect(0, 0, W, H);
  if (d.img) {
    const tiny = document.createElement("canvas");
    tiny.width = 18;
    tiny.height = 32;
    coverDraw(tiny.getContext("2d"), d.img, 18, 32);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.globalAlpha = 0.55;
    g.drawImage(tiny, 0, 0, W, H);
    g.globalAlpha = 1;
  }
  const wash = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, 900);
  wash.addColorStop(0, `rgba(${d.dom[0]},${d.dom[1]},${d.dom[2]},0.4)`);
  wash.addColorStop(1, "rgba(10,10,12,0.6)");
  g.fillStyle = wash;
  g.fillRect(0, 0, W, H);
  if (th.dots) {
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let y = 12; y < H; y += 24) {
      for (let x = 12; x < W; x += 24) {
        g.beginPath();
        g.arc(x, y, 2, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // comic card: hard shadow, paper, ink border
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
  if (th.tone) {
    g.fillStyle = "rgba(0,0,0,0.55)";
    for (let ty = 0; ty < 9; ty++) {
      for (let tx = 0; tx < 9; tx++) {
        const r = Math.max(0, 5 - (tx + ty) * 0.42);
        if (r < 0.6) continue;
        g.beginPath();
        g.arc(L.cardX + L.cardW - 14 - tx * 14, L.cardY + L.cardH - 14 - ty * 14, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  if (th.rim) {
    g.fillStyle = th.rim;
    g.fillRect(L.mediaX - 8, L.mediaY - 8, L.mediaW + 16, L.mediaH + 16);
  }
  g.fillStyle = "#000";
  g.fillRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);

  g.textBaseline = "middle";
  g.textAlign = "left";

  // show badge (yellow) + capture date
  const dateW = 220;
  const badgeText = fitText(g, d.title, (px) => `${px}px ${display}`, L.mediaW - dateW - 30, 40, 24);
  const bw = g.measureText(badgeText).width + 36;
  g.fillStyle = YELLOW;
  g.fillRect(L.mediaX, L.infoY, bw, 56);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(L.mediaX, L.infoY, bw, 56);
  g.fillStyle = INK;
  g.fillText(badgeText, L.mediaX + 18, L.infoY + 30);
  g.fillStyle = th.text;
  g.textAlign = "right";
  g.font = `bold 21px ${mono}`;
  g.fillText(d.dateText, L.mediaX + L.mediaW, L.infoY + 30);

  // second row: mood badge (left, tinted) + episode tag pill (right, dark ink)
  let y = L.infoY + 56;
  const epClean = (d.episodeTag || "").trim();
  if (d.mood || epClean) {
    y += 22;
    let moodRightEdge = L.mediaX;
    if (d.mood) {
      const label = `${d.mood.icon} ${d.mood.label}`;
      g.textAlign = "left";
      g.font = `bold 24px ${mono}`;
      const maxMoodW = epClean ? L.mediaW - 190 : L.mediaW;
      const fittedMood = fitText(g, label, (px) => `bold ${px}px ${mono}`, maxMoodW - 36, 24, 18);
      const mw = g.measureText(fittedMood).width + 36;
      g.fillStyle = d.mood.color || "#ffffff";
      g.fillRect(L.mediaX, y, mw, 52);
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.strokeRect(L.mediaX, y, mw, 52);
      g.fillStyle = INK;
      g.fillText(fittedMood, L.mediaX + 18, y + 27);
      moodRightEdge = L.mediaX + mw + 12;
    }
    if (epClean) {
      g.font = `bold 23px ${mono}`;
      const availEpW = Math.max(120, L.mediaX + L.mediaW - moodRightEdge);
      const fittedEp = fitText(g, epClean, (px) => `bold ${px}px ${mono}`, availEpW - 28, 23, 17);
      const ew = g.measureText(fittedEp).width + 28;
      const ex = d.mood ? L.mediaX + L.mediaW - ew : L.mediaX;
      g.fillStyle = INK;
      g.fillRect(ex, y, ew, 52);
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.strokeRect(ex, y, ew, 52);
      g.fillStyle = YELLOW;
      g.textAlign = "center";
      g.fillText(fittedEp, ex + ew / 2, y + 27);
      g.textAlign = "left";
    }
    y += 52;
  }

  // stamp: logo + app name on the left, "by Libz" on the right
  const stampY = L.cardY + L.cardH - 26;
  g.fillStyle = th.text;
  g.fillRect(L.mediaX, stampY - 50, L.mediaW, 3);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  let nameX = L.mediaX;
  if (d.logo) {
    drawBrandLogo(g, d.logo, L.mediaX, stampY - 44, 40);
    nameX = L.mediaX + 40 + 12;
  }
  g.font = `34px ${display}`;
  if ("letterSpacing" in g) g.letterSpacing = "2px";
  g.fillStyle = th.text;
  g.fillText(APP_NAME.toUpperCase(), nameX, stampY - 12);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
  g.font = "bold 20px 'Space Mono', monospace";
  g.textAlign = "right";
  g.fillText(APP_BY, L.mediaX + L.mediaW, stampY - 12);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
}

function drawFrame(g, staticCanvas, L, video) {
  g.drawImage(staticCanvas, 0, 0);
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const s = Math.max(L.mediaW / vw, L.mediaH / vh);
  const sw = L.mediaW / s;
  const sh = L.mediaH / s;
  g.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, L.mediaX, L.mediaY, L.mediaW, L.mediaH);
  g.strokeStyle = INK;
  g.lineWidth = 4;
  g.strokeRect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);
}

/* ------------------------------ WebCodecs + Mp4Muxer ------------------------------ */

async function renderWithWebCodecs(videoBlob, video, canvas, staticCanvas, L, limit, safeOffset, onProgress, throwIfAborted) {
  if (typeof VideoEncoder === "undefined") return null;
  const cfg = { codec: "avc1.42001f", width: W, height: H, bitrate: 2500000, framerate: 30 };
  const sup = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
  if (!sup.supported) return null;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: W, height: H },
    audio: { codec: "aac", numberOfChannels: 2, sampleRate: 44100 },
    fastStart: "in-memory",
  });
  const g = canvas.getContext("2d");
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { throw e; },
  });
  encoder.configure(cfg);

  const fps = 30;
  const totalFrames = Math.max(1, Math.round(limit * fps));
  for (let i = 0; i < totalFrames; i++) {
    throwIfAborted();
    const t = Math.min(limit, i / fps);
    video.currentTime = safeOffset + t;
    await new Promise((res) => {
      const tm = setTimeout(res, 400);
      video.onseeked = () => { clearTimeout(tm); res(); };
    });
    drawFrame(g, staticCanvas, L, video);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1_000_000), duration: Math.round(1_000_000 / fps) });
    encoder.encode(frame, { keyFrame: i % 30 === 0 });
    frame.close();
    if (i % 5 === 0) onProgress(Math.min(99, Math.floor((i / totalFrames) * 100)), t, limit);
  }

  let hasAudio = false;
  try {
    if (typeof AudioEncoder !== "undefined") {
      const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
      const audioBuf = await ac.decodeAudioData(await videoBlob.arrayBuffer());
      await ac.close();
      const ch = Math.min(2, audioBuf.numberOfChannels);
      const aEnc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: () => {} });
      aEnc.configure({ codec: "mp4a.40.2", numberOfChannels: 2, sampleRate: 44100, bitrate: 128000 });
      const startSample = Math.floor(safeOffset * 44100);
      const totalSamples = Math.max(0, Math.min(audioBuf.length - startSample, Math.floor(limit * 44100)));
      const step = 1024;
      for (let off = 0; off < totalSamples; off += step) {
        const len = Math.min(step, totalSamples - off);
        const planar = new Float32Array(len * 2);
        planar.set(audioBuf.getChannelData(0).subarray(startSample + off, startSample + off + len), 0);
        planar.set(audioBuf.getChannelData(ch > 1 ? 1 : 0).subarray(startSample + off, startSample + off + len), len);
        const ad = new AudioData({
          format: "f32-planar",
          sampleRate: 44100,
          numberOfFrames: len,
          numberOfChannels: 2,
          timestamp: Math.round((off / 44100) * 1_000_000),
          data: planar,
        });
        aEnc.encode(ad);
        ad.close();
      }
      await aEnc.flush();
      aEnc.close();
      hasAudio = totalSamples > 0;
    }
  } catch (e) {
    hasAudio = false;
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), hasAudio };
}

/* ------------------------------ main ------------------------------ */

// opts: { title, mood: {icon,label,color}|null, episodeTag, onProgress(pct, seconds, totalSeconds), startOffset = 0, maxSeconds = 600, signal }
export async function renderFramedStoryVideo(scene, videoBlob, opts = {}) {
  const { title = "ToonVault", mood = null, episodeTag = "", theme = "comic", onProgress = () => {}, startOffset = 0, maxSeconds = 600, signal } = opts;
  const throwIfAborted = () => {
    if (signal && signal.aborted) throw new DOMException("Rendering cancelled", "AbortError");
  };
  throwIfAborted();

  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  video.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;";
  document.body.appendChild(video);

  let raf = 0;
  let wakeLock = null;
  let onVisibility = null;
  let recorder = null;
  let audioCtx = null;
  const liveTracks = [];

  try {
    video.src = url;
    await waitForEvent(video, ["loadeddata"], 10000, "This phone couldn't open that video to frame it.");
    throwIfAborted();
    if (!video.videoWidth) throw new Error("This phone can't decode this video format, so it can't be framed.");

    const duration = isFinite(video.duration) && video.duration > 0 ? video.duration : maxSeconds;
    const safeOffset = Math.min(Math.max(0, startOffset), Math.max(0, duration - 0.5));
    if (safeOffset > 0) {
      video.currentTime = safeOffset;
      await new Promise((res) => {
        const t = setTimeout(res, 2000);
        video.onseeked = () => { clearTimeout(t); res(); };
      });
    }
    const remaining = Math.max(0.5, duration - safeOffset);
    const limit = Math.min(remaining, maxSeconds);
    const trimmed = remaining > maxSeconds + 0.25;
    const videoBps = 2500000;

    try {
      await Promise.all([document.fonts.load("40px Bangers"), document.fonts.load("bold 22px 'Space Mono'")]);
    } catch (e) { /* fonts unavailable */ }
    const thumbImg = scene.thumb ? await loadImage(scene.thumb) : null;
    const brandLogo = await loadBrandLogo();
    const dom = thumbImg ? dominantColor(thumbImg) : [255, 217, 59];
    const dateText = new Date(scene.ts || Date.now()).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
    const epFinal = (episodeTag || scene.episodeTag || "").trim();

    const L = layout(video.videoWidth / video.videoHeight, !!(mood || epFinal));
    const staticCanvas = document.createElement("canvas");
    staticCanvas.width = W;
    staticCanvas.height = H;
    drawStatic(staticCanvas.getContext("2d"), L, { dom, img: thumbImg, title, dateText, mood, episodeTag: epFinal, logo: brandLogo, theme });

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext("2d");

    const wc = await renderWithWebCodecs(videoBlob, video, canvas, staticCanvas, L, limit, safeOffset, onProgress, throwIfAborted).catch(() => null);
    if (wc && wc.blob && wc.blob.size > 1000) {
      onProgress(100, limit, limit);
      return { blob: wc.blob, mimeType: "video/mp4", ext: ".mp4", seconds: Math.round(limit), trimmed, hasAudio: wc.hasAudio };
    }

    if (typeof MediaRecorder === "undefined") throw new Error("This phone can't record video from inside the app.");

    // Sound: route the clip's audio through Web Audio into a stream track, so we don't blast the speaker while rendering.
    let audioTracks = [];
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        const node = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        node.connect(dest);
        audioTracks = dest.stream.getAudioTracks();
        if (audioTracks.length) video.muted = false;
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      }
    } catch (e) {
      audioTracks = [];
    }
    if (!audioTracks.length) {
      try {
        audioTracks = video.captureStream ? video.captureStream().getAudioTracks() : [];
      } catch (e) {
        audioTracks = [];
      }
    }

    drawFrame(g, staticCanvas, L, video);
    const canvasStream = canvas.captureStream(30);
    liveTracks.push(...canvasStream.getVideoTracks(), ...audioTracks);
    const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);

    const mimeType = pickMimeType();
    const recOptions = { videoBitsPerSecond: videoBps, audioBitsPerSecond: 128000 };
    if (mimeType) recOptions.mimeType = mimeType;
    recorder = new MediaRecorder(combined, recOptions);
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = (e) => reject((e && e.error) || new Error("Recording failed."));
    });
    recorder.start(1000);

    const takeWakeLock = async () => {
      try {
        if (navigator.wakeLock && navigator.wakeLock.request) wakeLock = await navigator.wakeLock.request("screen");
      } catch (e) {
        wakeLock = null;
      }
    };
    await takeWakeLock();
    const t0 = performance.now();
    let hiddenAt = 0;
    let hiddenMs = 0;
    let lastT = -1;
    let lastAdvance = t0;
    onVisibility = async () => {
      if (document.hidden) {
        hiddenAt = performance.now();
        try { video.pause(); } catch (e) { /* ignore */ }
        try { if (recorder && recorder.state === "recording") recorder.pause(); } catch (e) { /* ignore */ }
      } else {
        if (hiddenAt) hiddenMs += performance.now() - hiddenAt;
        hiddenAt = 0;
        lastAdvance = performance.now();
        try { if (recorder && recorder.state === "paused") recorder.resume(); } catch (e) { /* ignore */ }
        try { await video.play(); } catch (e) { /* ignore */ }
        takeWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    try {
      await video.play();
    } catch (e) {
      video.muted = true;
      await video.play();
    }

    await new Promise((resolve, reject) => {
      let lastPct = -1;
      const tick = () => {
        try {
          throwIfAborted();
          drawFrame(g, staticCanvas, L, video);
          const t = Math.max(0, video.currentTime - safeOffset);
          const now = performance.now();
          if (t > lastT + 0.01) {
            lastT = t;
            lastAdvance = now;
          }
          const pct = Math.min(99, Math.floor((t / limit) * 100));
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress(pct, Math.min(t, limit), limit);
          }
          if (t >= limit - 0.04 || video.ended) return resolve();
          if (!document.hidden) {
            if (now - lastAdvance > 10000) throw new Error("Rendering stalled. Keep the app open while the video renders.");
            if (now - t0 - hiddenMs > limit * 1000 + 20000) throw new Error("Rendering took too long.");
          }
          raf = requestAnimationFrame(tick);
        } catch (e) {
          reject(e);
        }
      };
      raf = requestAnimationFrame(tick);
    });

    video.pause();
    drawFrame(g, staticCanvas, L, video);
    try {
      if (recorder.requestData) recorder.requestData();
    } catch (e) { /* ignore */ }
    recorder.stop();
    await stopped;
    onProgress(100, limit, limit);

    const type = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (!blob.size) throw new Error("The recording came out empty. Try again.");
    return { blob, mimeType: type, ext: type.includes("mp4") ? ".mp4" : ".webm", seconds: Math.round(limit), trimmed, hasAudio: audioTracks.length > 0 };
  } finally {
    cancelAnimationFrame(raf);
    if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
    try {
      if (wakeLock) wakeLock.release();
    } catch (e) { /* ignore */ }
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch (e) { /* ignore */ }
    liveTracks.forEach((t) => {
      try {
        t.stop();
      } catch (e) { /* ignore */ }
    });
    try {
      if (audioCtx) audioCtx.close();
    } catch (e) { /* ignore */ }
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch (e) { /* ignore */ }
    video.remove();
    URL.revokeObjectURL(url);
  }
}
