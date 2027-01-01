import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import { Input, MP4, WEBM, BlobSource, CanvasSink } from "mediabunny";
import { loadBrandLogo } from "./brand";
import { layoutCard, layoutCardShared, drawCardStatic, drawCardImage, drawMediaOverlay } from "./cardLayout";
import { detectVideoBars, detectBars, cropRect } from "./autoCrop";
import { readDuration } from "./videoLength";
import { STILL_SECONDS, MIN_CLIP_SECONDS } from "./clipCombine";

// Renders a clip INSIDE the comic-book 9:16 story card and records it as a playable video.
//
//   canvas 720x1280  <-  soft scene-colour backdrop + comic card + the live <video> frame
//   WebCodecs (VideoEncoder + AudioEncoder + Mp4Muxer) -> real .mp4 with exact moov duration
//   Fallback: canvas.captureStream(30) + MediaRecorder
// The card is laid out in a 720 x 1280 space (see cardLayout.js) and drawn scaled onto the output canvas.
// First choice is a crisp 1080 x 1920 export; phones whose encoder can't do that fall back to 720 x 1280.
const SIZE_720 = { w: 720, h: 1280, codec: "avc1.42001f", bps: 2500000 };
const SIZE_1080 = { w: 1080, h: 1920, codec: "avc1.640028", bps: 6000000 };

// Reels export variation: play 1.035x faster and slowly zoom the video window (1.03x -> 1.10x(.
const REEL_RATE = 1.035;
const REEL_ZOOM_START = 1.03;
const REEL_ZOOM_END = 1.10;
const reelZoom = (p) => REEL_ZOOM_START + (REEL_ZOOM_END - REEL_ZOOM_START) * Math.min(1, Math.max(0, p || 0));

async function pickSizes() {
  if (typeof VideoEncoder === "undefined") return [SIZE_720];
  const ok = await VideoEncoder.isConfigSupported({ codec: SIZE_1080.codec, width: SIZE_1080.w, height: SIZE_1080.h, bitrate: SIZE_1080.bps, framerate: 30 }).catch(() => ({ supported: false }));
  return ok && ok.supported ? [SIZE_1080, SIZE_720] : [SIZE_720];
}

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

/* ------------------------------ card layout lives in cardLayout.js ------------------------------ */

function drawFrame(g, staticCanvas, L, video, zoom = 1) {
  drawFrameSrc(g, staticCanvas, L, video, video.videoWidth, video.videoHeight, zoom);
}

// Draws one picture of the clip (a <video> element or a decoded frame canvas) inside the card frame.
// zoom > 1 scales the picture around the centre of the artwork window and clips it to that window,
// so the outer edges are slightly cropped.
function drawFrameSrc(g, staticCanvas, L, src, vw, vh, zoom = 1) {
  const k = L.scale || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(staticCanvas, 0, 0);
  g.setTransform(k, 0, 0, k, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  if (!vw || !vh) return;
  const c = L.crop || { sx: 0, sy: 0, sw: vw, sh: vh }; // the part of the video to show (black bars already cut off)
  const s = Math.max(L.mediaW / c.sw, L.mediaH / c.sh);
  const sw = L.mediaW / s;
  const sh = L.mediaH / s;
  if (zoom !== 1) {
    g.save();
    g.beginPath();
    g.rect(L.mediaX, L.mediaY, L.mediaW, L.mediaH);
    g.clip();
    const dw = L.mediaW * zoom;
    const dh = L.mediaH * zoom;
    g.drawImage(src, c.sx + (c.sw - sw) / 2, c.sy + (c.sh - sh) / 2, sw, sh, L.mediaX + (L.mediaW - dw) / 2, L.mediaY + (L.mediaH - dh) / 2, dw, dh);
    g.restore();
  } else {
    g.drawImage(src, c.sx + (c.sw - sw) / 2, c.sy + (c.sh - sh) / 2, sw, sh, L.mediaX, L.mediaY, L.mediaW, L.mediaH);
  }
  drawMediaOverlay(g, L);
}

// Fast frame source: decodes the clip in order with WebCodecs (through mediabunny) instead of seeking
// the <video> element for every frame. Seeking is what made a 3 minute clip take about 3 minutes to
// render. Returns null when this phone or this file can't use the fast path (the seek path is used then).
async function openFastDecoder(blob) {
  try {
    if (typeof VideoDecoder === "undefined" || !blob) return null;
    const input = new Input({ source: new BlobSource(blob), formats: [MP4, WEBM] });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) {
      input.dispose();
      return null;
    }
    const w = await track.getDisplayWidth();
    const h = await track.getDisplayHeight();
    if (!w || !h) {
      input.dispose();
      return null;
    }
    const sink = new CanvasSink(track, { pool: 3 });
    const scratch = document.createElement("canvas");
    scratch.width = Math.round(w);
    scratch.height = Math.round(h);
    return { input, sink, w, h, scratch, sg: scratch.getContext("2d") };
  } catch (e) {
    return null;
  }
}

// Waits a moment when the encoder already has enough frames queued, so memory stays small on long clips.
function waitEncoderRoom(encoder) {
  if (typeof encoder.encodeQueueSize !== "number" || encoder.encodeQueueSize <= 6 || !("ondequeue" in encoder)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { encoder.removeEventListener("dequeue", done); resolve(); };
    encoder.addEventListener("dequeue", done);
  });
}

/* ------------------------------ WebCodecs + Mp4Muxer ------------------------------ */

async function renderWithWebCodecs(videoBlob, video, canvas, staticCanvas, L, limit, safeOffset, onProgress, throwIfAborted, size, rate = 1) {
  if (typeof VideoEncoder === "undefined") return null;
  const cfg = { codec: size.codec, width: size.w, height: size.h, bitrate: size.bps, framerate: 30 };
  const sup = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
  if (!sup.supported) return null;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: size.w, height: size.h },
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
  const outLimit = limit / rate; // exported length after the playback speed-up
  const totalFrames = Math.max(1, Math.round(outLimit * fps));
  const zoomAt = (t) => reelZoom(outLimit > 0 ? t / outLimit : 0);
  let frameIndex = 0;
  const pushFrame = async (t, drawIt, key) => {
    drawIt();
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1_000_000), duration: Math.round(1_000_000 / fps) });
    encoder.encode(frame, { keyFrame: key || frameIndex % 30 === 0 });
    frame.close();
    frameIndex++;
    if (frameIndex % 5 === 0) onProgress(Math.min(99, Math.floor((t / outLimit) * 100)), t, outLimit);
    await waitEncoderRoom(encoder);
  };
  const drawSrc = (src, fw, fh, zoom) => drawFrameSrc(g, staticCanvas, L, src, fw, fh, zoom);

  // fast path: decode the clip in order, no seeking for every frame
  let fastDone = false;
  const fast = await openFastDecoder(videoBlob);
  if (fast) {
    try {
      let cur = null;
      for await (const wc of fast.sink.canvases(safeOffset, safeOffset + limit)) {
        throwIfAborted();
        if (frameIndex >= totalFrames) break;
        if (!cur) {
          fast.sg.drawImage(wc.canvas, 0, 0);
          cur = fast.scratch;
          continue;
        }
        const ts = Math.max(0, wc.timestamp - safeOffset);
        while (frameIndex < totalFrames && (frameIndex / fps) * rate < ts - 1e-4) {
          const t = Math.min(outLimit, frameIndex / fps);
          await pushFrame(t, () => drawSrc(cur, fast.w, fast.h, zoomAt(t)), frameIndex === 0);
        }
        fast.sg.drawImage(wc.canvas, 0, 0);
        cur = fast.scratch;
      }
      while (cur && frameIndex < totalFrames) {
        throwIfAborted();
        const t = Math.min(outLimit, frameIndex / fps);
        await pushFrame(t, () => drawSrc(cur, fast.w, fast.h, zoomAt(t)), frameIndex === 0);
      }
      fastDone = frameIndex >= totalFrames;
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      if (frameIndex > 0) throw e; // frames are already in the encoder, so this try has to fail over
      fastDone = false;
    } finally {
      try { fast.input.dispose(); } catch (e) { /* ignore */ }
    }
  }

  if (!fastDone) {
    // slow but safe: seek the <video> to every frame
    frameIndex = 0;
    for (let i = 0; i < totalFrames; i++) {
      throwIfAborted();
      const t = Math.min(outLimit, i / fps);
      video.currentTime = safeOffset + t * rate;
      await new Promise((res) => {
        const tm = setTimeout(res, 400);
        video.onseeked = () => { clearTimeout(tm); res(); };
      });
      throwIfAborted();
      await pushFrame(t, () => drawFrame(g, staticCanvas, L, video, zoomAt(t)), i === 0);
    }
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
      const totalSamples = Math.max(0, Math.min(Math.floor((audioBuf.length - startSample) / rate), Math.floor(outLimit * 44100)));
      const a = audioBuf.getChannelData(0);
      const b = audioBuf.getChannelData(ch > 1 ? 1 : 0);
      const step = 1024;
      for (let off = 0; off < totalSamples; off += step) {
        const len = Math.min(step, totalSamples - off);
        const planar = new Float32Array(len * 2);
        for (let i = 0; i < len; i++) {
          const pos = startSample + (off + i) * rate; // resample so the sound speeds up with the picture
          const i0 = Math.floor(pos);
          if (i0 >= audioBuf.length) break;
          const i1 = Math.min(audioBuf.length - 1, i0 + 1);
          const f = pos - i0;
          planar[i] = a[i0] + (a[i1] - a[i0]) * f;
          planar[len + i] = b[i0] + (b[i1] - b[i0]) * f;
        }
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
  const { title = "ToonVault", comment = "", emojiOnly = false, mood = null, episodeTag = "", theme = "scene", crop: cropMode = "auto", onProgress = () => {}, startOffset = 0, maxSeconds = 600, signal } = opts;
  const throwIfAborted = () => {
    if (signal && signal.aborted) throw new DOMException("Rendering cancelled", "AbortError");
  };
  throwIfAborted();

  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.playbackRate = REEL_RATE;
  try { video.preservesPitch = false; } catch (e) { /* ignore */ }
  try { video.webkitPreservesPitch = false; } catch (e) { /* ignore */ }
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

    // the true length, even for recordings that report an unknown one (they used to fall back to the cap, 15s in 15s mode)
    const measured = await readDuration(video);
    throwIfAborted();
    const duration = measured || maxSeconds;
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
    const outLimit = limit / REEL_RATE; // exported length: the clip plays REEL_RATE times faster
    const trimmed = remaining > maxSeconds + 0.25;

    try {
      await Promise.all([document.fonts.load("40px Bangers"), document.fonts.load("22px 'Space Mono'"), document.fonts.load("bold 22px 'Space Mono'")]);
    } catch (e) { /* fonts unavailable */ }
    const thumbImg = scene.thumb ? await loadImage(scene.thumb) : null;
    const brandLogo = await loadBrandLogo();
    const dom = thumbImg ? dominantColor(thumbImg) : [255, 217, 59];
    const epFinal = (episodeTag || scene.episodeTag || "").trim();

    // look at a few frames of the exported part and cut off any black bars (and, if asked, trim a little more)
    let crop = { sx: 0, sy: 0, sw: video.videoWidth, sh: video.videoHeight };
    if (cropMode !== "off") {
      try {
        crop = cropRect(video.videoWidth, video.videoHeight, await detectVideoBars(video, safeOffset, limit), cropMode);
      } catch (e) { /* keep the full picture */ }
      throwIfAborted();
    }
    const d = { title, comment, emojiOnly, mood, episodeTag: epFinal, logo: brandLogo, theme, dom, img: thumbImg, isVideo: true, duration: Math.round(limit) };
    const build = (size) => {
      const k = size.w / 720;
      const staticCanvas = document.createElement("canvas");
      staticCanvas.width = size.w;
      staticCanvas.height = size.h;
      const sg = staticCanvas.getContext("2d");
      sg.setTransform(k, 0, 0, k, 0, 0);
      const L = layoutCard(sg, crop.sw / crop.sh, d);
      L.scale = k;
      L.crop = crop;
      drawCardStatic(sg, L, d);
      const canvas = document.createElement("canvas");
      canvas.width = size.w;
      canvas.height = size.h;
      const g = canvas.getContext("2d");
      g.setTransform(k, 0, 0, k, 0, 0);
      return { size, staticCanvas, L, canvas, g };
    };

    const sizes = await pickSizes();
    let ctx = build(sizes[0]);
    let wc = await renderWithWebCodecs(videoBlob, video, ctx.canvas, ctx.staticCanvas, ctx.L, limit, safeOffset, onProgress, throwIfAborted, ctx.size, REEL_RATE).catch((e) => {
      if (e && e.name === "AbortError") throw e;
      return null;
    });
    if (!(wc && wc.blob && wc.blob.size > 1000) && sizes.length > 1) {
      // the sharp 1080 export didn't work on this phone: try the lighter 720 one
      throwIfAborted();
      ctx = build(SIZE_720);
      wc = await renderWithWebCodecs(videoBlob, video, ctx.canvas, ctx.staticCanvas, ctx.L, limit, safeOffset, onProgress, throwIfAborted, ctx.size, REEL_RATE).catch((e) => {
        if (e && e.name === "AbortError") throw e;
        return null;
      });
    }
    if (wc && wc.blob && wc.blob.size > 1000) {
      onProgress(100, outLimit, outLimit);
      return { blob: wc.blob, mimeType: "video/mp4", ext: ".mp4", seconds: Math.round(outLimit), trimmed, hasAudio: wc.hasAudio };
    }
    if (ctx.size.w !== SIZE_720.w) ctx = build(SIZE_720); // the live-recording fallback stays at 720 to keep it light
    const { canvas, staticCanvas, L, g } = ctx;
    const videoBps = ctx.size.bps;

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

    const reelZoomNow = () => reelZoom(Math.max(0, video.currentTime - safeOffset) / limit);
    drawFrame(g, staticCanvas, L, video, reelZoom(0));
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
          const t = Math.max(0, video.currentTime - safeOffset);
          const p = Math.min(1, t / limit);
          drawFrame(g, staticCanvas, L, video, reelZoom(p));
          const now = performance.now();
          if (t > lastT + 0.01) {
            lastT = t;
            lastAdvance = now;
          }
          const pct = Math.min(99, Math.floor(p * 100));
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress(pct, Math.min(t / REEL_RATE, outLimit), outLimit);
          }
          if (t >= limit - 0.04 || video.ended) return resolve();
          if (!document.hidden) {
            if (now - lastAdvance > 10000) throw new Error("Rendering stalled. Keep the app open while the video renders.");
            if (now - t0 - hiddenMs > outLimit * 1000 + 20000) throw new Error("Rendering took too long.");
          }
          raf = requestAnimationFrame(tick);
        } catch (e) {
          reject(e);
        }
      };
      raf = requestAnimationFrame(tick);
    });

    video.pause();
    drawFrame(g, staticCanvas, L, video, reelZoomNow());
    try {
      if (recorder.requestData) recorder.requestData();
    } catch (e) { /* ignore */ }
    recorder.stop();
    await stopped;
    onProgress(100, outLimit, outLimit);

    const type = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (!blob.size) throw new Error("The recording came out empty. Try again.");
    return { blob, mimeType: type, ext: type.includes("mp4") ? ".mp4" : ".webm", seconds: Math.round(outLimit), trimmed, hasAudio: audioTracks.length > 0 };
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

/* ------------------------------ combined clips (several clips, one video, hard cuts) ------------------------------ */

// Draws one still picture (a screenshot clip) inside the card frame.
function drawStillFrame(g, staticCanvas, L, img, d, crop) {
  const k = L.scale || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(staticCanvas, 0, 0);
  g.setTransform(k, 0, 0, k, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  drawCardImage(g, L, img, d, crop);
  drawMediaOverlay(g, L);
}

// Plain export: the (cropped) picture fills the whole canvas. No card, no text, no badge.
function drawPlainSrc(g, w, h, src, crop) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  const c = crop;
  if (!c || !c.sw || !c.sh) return;
  const s = Math.max(w / c.sw, h / c.sh);
  const sw = w / s;
  const sh = h / s;
  g.drawImage(src, c.sx + (c.sw - sw) / 2, c.sy + (c.sh - sh) / 2, sw, sh, 0, 0, w, h);
}

// Black overlay for the fade at a cut: 0 = clear picture, 1 = full black.
function fadeAlpha(clip, local) {
  let a = 0;
  if (clip.fadeIn > 0 && local < clip.fadeIn) a = Math.max(a, 1 - Math.max(0, local) / clip.fadeIn);
  if (clip.fadeOut > 0 && local > clip.window - clip.fadeOut) a = Math.max(a, (local - (clip.window - clip.fadeOut)) / clip.fadeOut);
  return Math.min(1, Math.max(0, a));
}

function drawFade(g, w, h, a) {
  if (a <= 0.002) return;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = a;
  g.fillStyle = "#000000";
  g.fillRect(0, 0, w, h);
  g.restore();
}

function writeSilence(aEnc, startSample, samples, rate, step) {
  for (let off = 0; off < samples; off += step) {
    const len = Math.min(step, samples - off);
    const planar = new Float32Array(len * 2); // zeros = silence
    const ad = new AudioData({
      format: "f32-planar",
      sampleRate: rate,
      numberOfFrames: len,
      numberOfChannels: 2,
      timestamp: Math.round(((startSample + off) / rate) * 1_000_000),
      data: planar,
    });
    aEnc.encode(ad);
    ad.close();
  }
}

// WebCodecs path for the combined video: every clip is drawn with its own card still, and the audio
// of every clip is joined in order on one timeline (silence where a screenshot is shown).
async function renderClipsWithWebCodecs(ctx, total, onProgress, throwIfAborted) {
  const { size, built, canvas, g } = ctx;
  if (typeof VideoEncoder === "undefined") return null;
  const cfg = { codec: size.codec, width: size.w, height: size.h, bitrate: size.bps, framerate: 30 };
  const sup = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
  if (!sup.supported) return null;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: size.w, height: size.h },
    audio: { codec: "aac", numberOfChannels: 2, sampleRate: 44100 },
    fastStart: "in-memory",
  });
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { throw e; },
  });
  encoder.configure(cfg);

  const fps = 30;
  const totalFrames = Math.max(1, Math.round(total * fps));
  let frameIndex = 0;
  const pushFrame = async (t, drawIt, key) => {
    drawIt();
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1_000_000), duration: Math.round(1_000_000 / fps) });
    encoder.encode(frame, { keyFrame: key || frameIndex % 30 === 0 });
    frame.close();
    frameIndex++;
    if (frameIndex % 5 === 0) onProgress(Math.min(99, Math.floor((t / total) * 100)), t, total);
    await waitEncoderRoom(encoder);
  };

  const plain = !!ctx.plain;
  const W = canvas.width;
  const H = canvas.height;
  // Draws the base picture for this clip, then the black fade overlay for its local time.
  const paint = (clip, local, drawBase) => {
    drawBase();
    drawFade(g, W, H, fadeAlpha(clip, local));
  };

  // Clip by clip. Video clips are decoded in order when the phone can (fast); otherwise the <video>
  // element seeks to every frame (slow, but works everywhere).
  for (let ci = 0; ci < built.length; ci++) {
    throwIfAborted();
    const clip = built[ci];
    const nClip = Math.max(1, Math.round(clip.window * fps));
    const timeAt = (k) => Math.min(total, clip.start + k / fps);
    const drawStill = () => (plain ? drawPlainSrc(g, W, H, clip.img, clip.crop) : drawStillFrame(g, clip.staticCanvas, clip.L, clip.img, clip.d, clip.crop));
    if (clip.kind !== "video") {
      for (let k = 0; k < nClip; k++) {
        throwIfAborted();
        const local = k / fps;
        await pushFrame(timeAt(k), () => paint(clip, local, drawStill), k === 0);
      }
      continue;
    }

    const offset = clip.offset || 0;
    let fastDone = false;
    let k = 0;
    const fast = await openFastDecoder(clip.blob);
    if (fast) {
      const startIdx = frameIndex;
      let cur = null;
      const drawSrc = (src) => (plain ? drawPlainSrc(g, W, H, src, clip.crop) : drawFrameSrc(g, clip.staticCanvas, clip.L, src, fast.w, fast.h));
      try {
        for await (const wc of fast.sink.canvases(offset, offset + clip.window)) {
          throwIfAborted();
          if (k >= nClip) break;
          if (!cur) {
            fast.sg.drawImage(wc.canvas, 0, 0);
            cur = fast.scratch;
            continue;
          }
          const ts = Math.max(0, wc.timestamp - offset);
          while (k < nClip && k / fps < ts - 1e-4) {
            const local = k / fps;
            await pushFrame(timeAt(k), () => paint(clip, local, () => drawSrc(cur)), k === 0);
            k++;
          }
          fast.sg.drawImage(wc.canvas, 0, 0);
          cur = fast.scratch;
        }
        while (cur && k < nClip) {
          throwIfAborted();
          const local = k / fps;
          await pushFrame(timeAt(k), () => paint(clip, local, () => drawSrc(cur)), k === 0);
          k++;
        }
        fastDone = k >= nClip;
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        if (frameIndex > startIdx) throw e; // frames are already in the encoder, so this try has to fail over
        fastDone = false;
      } finally {
        try { fast.input.dispose(); } catch (e) { /* ignore */ }
      }
    }

    if (!fastDone) {
      for (let j = 0; j < nClip; j++) {
        throwIfAborted();
        const local = j / fps;
        const t = timeAt(j);
        clip.video.currentTime = offset + Math.max(0, Math.min(clip.window, local));
        await new Promise((res) => {
          const tm = setTimeout(res, 400);
          clip.video.onseeked = () => { clearTimeout(tm); res(); };
        });
        throwIfAborted();
        const drawSrcEl = () => (plain ? drawPlainSrc(g, W, H, clip.video, clip.crop) : drawFrame(g, clip.staticCanvas, clip.L, clip.video));
        await pushFrame(t, () => paint(clip, local, drawSrcEl), j === 0);
      }
    }
  }

  let hasAudio = false;
  try {
    if (typeof AudioEncoder !== "undefined") {
      const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
      const aEnc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: () => {} });
      aEnc.configure({ codec: "mp4a.40.2", numberOfChannels: 2, sampleRate: 44100, bitrate: 128000 });
      const step = 1024;
      const RATE = 44100;
      let timelineSample = 0;
      for (const clip of built) {
        throwIfAborted();
        const segSamples = Math.round(clip.window * RATE);
        let wrote = false;
        if (clip.kind === "video" && clip.blob) {
          try {
            const audioBuf = await ac.decodeAudioData(await clip.blob.arrayBuffer());
            const ch = Math.min(2, audioBuf.numberOfChannels);
            const srcStart = Math.min(audioBuf.length, Math.round((clip.offset || 0) * RATE));
            const have = Math.max(0, Math.min(segSamples, audioBuf.length - srcStart));
            const a = audioBuf.getChannelData(0);
            const b = audioBuf.getChannelData(ch > 1 ? 1 : 0);
            const fiS = Math.round((clip.fadeIn || 0) * RATE); // fade-in (samples) at the start of this clip
            const foS = Math.round((clip.fadeOut || 0) * RATE); // fade-out (samples) at the end of this clip
            for (let off = 0; off < have; off += step) {
              const len = Math.min(step, have - off);
              const planar = new Float32Array(len * 2);
              if (fiS > 0 || foS > 0) {
                for (let i = 0; i < len; i++) {
                  const idx = off + i;
                  let gn = 1;
                  if (fiS > 0 && idx < fiS) gn = idx / fiS;
                  if (foS > 0 && idx > segSamples - foS) gn = Math.min(gn, Math.max(0, (segSamples - idx) / foS));
                  planar[i] = a[srcStart + idx] * gn;
                  planar[len + i] = b[srcStart + idx] * gn;
                }
              } else {
                planar.set(a.subarray(srcStart + off, srcStart + off + len), 0);
                planar.set(b.subarray(srcStart + off, srcStart + off + len), len);
              }
              const ad = new AudioData({
                format: "f32-planar",
                sampleRate: RATE,
                numberOfFrames: len,
                numberOfChannels: 2,
                timestamp: Math.round(((timelineSample + off) / RATE) * 1_000_000),
                data: planar,
              });
              aEnc.encode(ad);
              ad.close();
            }
            if (have > 0) { wrote = true; hasAudio = true; }
            if (segSamples > have) writeSilence(aEnc, timelineSample + have, segSamples - have, RATE, step);
          } catch (e) {
            wrote = false;
          }
        }
        if (!wrote) writeSilence(aEnc, timelineSample, segSamples, RATE, step);
        timelineSample += segSamples;
      }
      await aEnc.flush();
      aEnc.close();
      await ac.close();
    }
  } catch (e) {
    hasAudio = false;
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), hasAudio };
}

// Fallback for phones without WebCodecs: play the clips one by one (stills held in real time) and
// record the canvas with MediaRecorder, at 720 x 1280 like a single clip.
async function recordCombinedLive(ctx, total, trimmed, onProgress, throwIfAborted, setWakeLock) {
  const { built, canvas, g, plain } = ctx;
  if (typeof MediaRecorder === "undefined") throw new Error("This phone can't record video from inside the app.");

  const video = document.createElement("video");
  video.playsInline = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  video.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;";
  document.body.appendChild(video);

  let raf = 0;
  let wakeLock = null;
  let recorder = null;
  let audioCtx = null;
  let fadeGain = null;
  let onVisibility = null;
  const liveTracks = [];

  try {
    let audioTracks = [];
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        const node = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        fadeGain = audioCtx.createGain(); // fades the sound with the picture at each cut
        node.connect(fadeGain);
        fadeGain.connect(dest);
        audioTracks = dest.stream.getAudioTracks();
        if (audioTracks.length) video.muted = false;
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      }
    } catch (e) {
      audioTracks = [];
    }

    const canvasStream = canvas.captureStream(30);
    liveTracks.push(...canvasStream.getVideoTracks(), ...audioTracks);
    const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
    const mimeType = pickMimeType();
    const recOptions = { videoBitsPerSecond: ctx.size.bps, audioBitsPerSecond: 128000 };
    if (mimeType) recOptions.mimeType = mimeType;
    recorder = new MediaRecorder(combined, recOptions);
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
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
    setWakeLock(wakeLock);

    onVisibility = async () => {
      if (document.hidden) {
        try { video.pause(); } catch (e) { /* ignore */ }
        try { if (recorder && recorder.state === "recording") recorder.pause(); } catch (e) { /* ignore */ }
      } else {
        try { if (recorder && recorder.state === "paused") recorder.resume(); } catch (e) { /* ignore */ }
        try { await video.play(); } catch (e) { /* ignore */ }
        takeWakeLock().then(() => setWakeLock(wakeLock));
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    for (let i = 0; i < built.length; i++) {
      throwIfAborted();
      const clip = built[i];
      if (clip.kind === "video") {
        const offset = clip.offset || 0;
        video.src = clip.url;
        await waitForEvent(video, ["loadeddata"], 10000, "This phone couldn't play a clip for the combined video.");
        throwIfAborted();
        if (offset > 0.01) {
          video.currentTime = offset;
          await new Promise((res) => {
            const tm = setTimeout(res, 1500);
            video.onseeked = () => { clearTimeout(tm); res(); };
          });
          throwIfAborted();
        } else {
          try { video.currentTime = 0; } catch (e) { /* ignore */ }
        }
        try {
          await video.play();
        } catch (e) {
          video.muted = true;
          await video.play().catch(() => {});
        }
        await new Promise((resolve, reject) => {
          let lastT = -1;
          let lastAdvance = performance.now();
          const tick = () => {
            try {
              throwIfAborted();
              const local = Math.max(0, video.currentTime - offset);
              if (plain) drawPlainSrc(g, canvas.width, canvas.height, video, clip.crop);
              else drawFrame(g, clip.staticCanvas, clip.L, video);
              const a = fadeAlpha(clip, local);
              drawFade(g, canvas.width, canvas.height, a);
              if (fadeGain) fadeGain.gain.value = 1 - a;
              const now = performance.now();
              if (local > lastT + 0.01) { lastT = local; lastAdvance = now; }
              const t = clip.start + Math.min(local, clip.window);
              onProgress(Math.min(99, Math.floor((t / total) * 100)), Math.min(t, total), total);
              if (local >= clip.window - 0.04 || video.ended) return resolve();
              if (!document.hidden && now - lastAdvance > 10000) throw new Error("Rendering stalled. Keep the app open while the video renders.");
              raf = requestAnimationFrame(tick);
            } catch (e) {
              reject(e);
            }
          };
          raf = requestAnimationFrame(tick);
        });
        video.pause();
        if (fadeGain) fadeGain.gain.value = 1;
      } else {
        const base = () => (plain ? drawPlainSrc(g, canvas.width, canvas.height, clip.img, clip.crop) : drawStillFrame(g, clip.staticCanvas, clip.L, clip.img, clip.d, clip.crop));
        base();
        await new Promise((resolve, reject) => {
          const start = performance.now();
          const tick = () => {
            try {
              throwIfAborted();
              const elapsed = (performance.now() - start) / 1000;
              const local = Math.min(clip.window, elapsed);
              base();
              drawFade(g, canvas.width, canvas.height, fadeAlpha(clip, local));
              const t = clip.start + local;
              onProgress(Math.min(99, Math.floor((t / total) * 100)), Math.min(t, total), total);
              if (elapsed >= clip.window) return resolve();
              raf = requestAnimationFrame(tick);
            } catch (e) {
              reject(e);
            }
          };
          raf = requestAnimationFrame(tick);
        });
      }
    }

    try { if (recorder.requestData) recorder.requestData(); } catch (e) { /* ignore */ }
    recorder.stop();
    await stopped;
    onProgress(100, total, total);

    const type = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (!blob.size) throw new Error("The recording came out empty. Try again.");
    return { blob, mimeType: type, ext: type.includes("mp4") ? ".mp4" : ".webm", seconds: Math.round(total), trimmed, hasAudio: audioTracks.length > 0 };
  } finally {
    cancelAnimationFrame(raf);
    if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
    try { if (wakeLock) wakeLock.release(); } catch (e) { /* ignore */ }
    setWakeLock(null);
    try { if (recorder && recorder.state !== "inactive") recorder.stop(); } catch (e) { /* ignore */ }
    liveTracks.forEach((t) => { try { t.stop(); } catch (e) { /* ignore */ } });
    try { if (audioCtx) audioCtx.close(); } catch (e) { /* ignore */ }
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) { /* ignore */ }
    video.remove();
  }
}

// items, in play order: [{ scene, kind: "video"|"image", blob (video only), imageSrc (still only),
//   title, comment, emojiOnly, mood, episodeTag, trimStart, trimEnd }]
// opts: { theme = "scene", crop: "auto", maxSeconds = 180, fade = 0 (seconds), plain = false,
//   onProgress(pct, seconds, totalSeconds), signal }
// Each clip gets its own card text (title, episode, comment and mood) and its own bar crop. The card
// frame and picture window stay in one place for the whole video. Clips play in order with hard cuts,
// or with a short fade through black at each cut when fade > 0. With plain = true the picture fills
// the whole frame: no card, no text, no badge. trimStart and trimEnd cut each clip (seconds in its file).
export async function renderCombinedStoryVideo(items, opts = {}) {
  const { theme = "scene", crop: cropMode = "auto", maxSeconds = 180, fade = 0, plain = false, onProgress = () => {}, signal } = opts;
  const fadeSec = Math.max(0, Number(fade) || 0);
  const throwIfAborted = () => { if (signal && signal.aborted) throw new DOMException("Rendering cancelled", "AbortError"); };
  const list = Array.isArray(items) ? items : [];
  if (list.length < 2) throw new Error("Pick at least 2 clips to combine.");
  throwIfAborted();

  try {
    await Promise.all([document.fonts.load("40px Bangers"), document.fonts.load("22px 'Space Mono'"), document.fonts.load("bold 22px 'Space Mono'")]);
  } catch (e) { /* fonts unavailable */ }
  const brandLogo = await loadBrandLogo().catch(() => null);

  const live = []; // clips' hidden <video> elements + object URLs, removed at the end
  let wakeLockRef = null;

  try {
    // ---- read every clip: length, crop, colours and card data ----
    const prepared = [];
    for (let i = 0; i < list.length; i++) {
      throwIfAborted();
      const it = list[i];
      const sc = it.scene || {};
      const kind = it.kind === "image" || !it.blob ? "image" : "video";
      const title = it.title || "ToonVault";
      const comment = it.comment || "";
      const episodeTag = String(it.episodeTag || "").trim();
      const mood = it.mood || null;
      const emojiOnly = !!it.emojiOnly;
      const thumbImg = sc.thumb ? await loadImage(sc.thumb) : null;
      const dom = thumbImg ? dominantColor(thumbImg) : [255, 217, 59];
      const base = { scene: sc, kind, blob: it.blob || null, title, comment, mood, episodeTag, emojiOnly, thumbImg, dom };

      if (kind === "video") {
        const url = URL.createObjectURL(it.blob);
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.setAttribute("playsinline", "");
        video.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;";
        document.body.appendChild(video);
        live.push({ video, url });
        video.src = url;
        await waitForEvent(video, ["loadeddata"], 10000, "This phone couldn't open a clip to frame it.");
        throwIfAborted();
        if (!video.videoWidth) throw new Error("This phone can't decode one of these video formats, so it can't frame it.");
        const measured = await readDuration(video);
        throwIfAborted();
        const limit = measured || (typeof it.duration === "number" && it.duration > 0 ? it.duration : 0);
        if (!limit) throw new Error(`Couldn't read the length of clip ${i + 1}.`);
        // trim: start and end are seconds in the clip's own file
        const tStart = Math.min(Math.max(0, typeof it.trimStart === "number" && isFinite(it.trimStart) ? it.trimStart : 0), limit);
        const tEnd = Math.min(limit, Math.max(tStart, typeof it.trimEnd === "number" && isFinite(it.trimEnd) ? it.trimEnd : limit));
        const win = Math.max(0, tEnd - tStart);
        if (win < MIN_CLIP_SECONDS - 0.001) throw new Error(`Clip ${i + 1} is too short after trimming. Keep at least ${MIN_CLIP_SECONDS} seconds.`);
        let crop = { sx: 0, sy: 0, sw: video.videoWidth, sh: video.videoHeight };
        if (cropMode !== "off") {
          try {
            crop = cropRect(video.videoWidth, video.videoHeight, await detectVideoBars(video, tStart, win), cropMode);
          } catch (e) { /* keep the full picture */ }
          throwIfAborted();
        }
        const d = {
          title, comment, emojiOnly, mood, episodeTag, logo: brandLogo, theme, dom,
          img: thumbImg, isVideo: true, duration: Math.round(win),
        };
        prepared.push({ ...base, video, url, crop, rawDuration: win, window: win, offset: tStart, d });
      } else {
        const img = await loadImage(it.imageSrc || sc.thumb);
        if (!img) throw new Error(`Couldn't open the screenshot for item ${i + 1} to show it as a still frame.`);
        let crop = { sx: 0, sy: 0, sw: imgW(img), sh: imgH(img) };
        if (cropMode !== "off") {
          try {
            crop = cropRect(imgW(img), imgH(img), detectBars(img, imgW(img), imgH(img)), cropMode);
          } catch (e) { /* keep the full picture */ }
        }
        const d = {
          title, comment, emojiOnly, mood, episodeTag, logo: brandLogo, theme, dom,
          img, isVideo: false, duration: 0,
        };
        prepared.push({ ...base, img, video: null, url: null, crop, rawDuration: STILL_SECONDS, window: STILL_SECONDS, offset: 0, d });
      }
    }

    // ---- cap the total at maxSeconds (the plan blocks this in the UI; this is the safety net) ----
    let used = 0;
    const clips = [];
    for (const c of prepared) {
      const remain = maxSeconds - used;
      if (remain < 0.5) break;
      const win = Math.min(c.window, remain);
      if (win < 0.5) continue;
      clips.push({ ...c, window: win });
      used += win;
    }
    if (clips.length < 2) throw new Error("The combined video can't be longer than 3 minutes. Pick shorter clips.");
    let cursor = 0;
    for (const c of clips) {
      c.start = cursor;
      cursor += c.window;
      c.end = cursor;
    }
    const total = cursor;
    const trimmed = clips.length !== prepared.length || clips.some((c, i) => c.window < prepared[i].rawDuration - 0.01);
    // fades at the cuts: clip i fades out at its end and clip i+1 fades in at its start (through black).
    // The first clip has no fade-in and the last clip has no fade-out. Short clips fade over half their length.
    clips.forEach((c, i) => {
      c.fadeIn = fadeSec > 0 && i > 0 ? Math.min(fadeSec, c.window / 2) : 0;
      c.fadeOut = fadeSec > 0 && i < clips.length - 1 ? Math.min(fadeSec, c.window / 2) : 0;
    });

    // ---- one shared card layout, one still card per clip (skipped for the plain export) ----
    const scratch = document.createElement("canvas").getContext("2d");
    const shared = plain ? clips.map(() => null) : layoutCardShared(scratch, clips.map((c) => ({ aspect: c.crop.sw / c.crop.sh, d: c.d })));
    clips.forEach((c, i) => { c.baseL = shared[i]; });
    const build = (size) => {
      const k = size.w / 720;
      const built = clips.map((c) => {
        if (plain) return { ...c, staticCanvas: null, L: null };
        const staticCanvas = document.createElement("canvas");
        staticCanvas.width = size.w;
        staticCanvas.height = size.h;
        const sg = staticCanvas.getContext("2d");
        sg.setTransform(k, 0, 0, k, 0, 0);
        const L = { ...c.baseL, scale: k, crop: c.crop };
        drawCardStatic(sg, L, c.d);
        return { ...c, staticCanvas, L };
      });
      const canvas = document.createElement("canvas");
      canvas.width = size.w;
      canvas.height = size.h;
      const g = canvas.getContext("2d");
      g.setTransform(k, 0, 0, k, 0, 0);
      return { size, built, canvas, g, plain };
    };

    const sizes = await pickSizes();
    let ctx = build(sizes[0]);
    let wc = await renderClipsWithWebCodecs(ctx, total, onProgress, throwIfAborted).catch((e) => {
      if (e && e.name === "AbortError") throw e;
      return null;
    });
    if (!(wc && wc.blob && wc.blob.size > 1000) && sizes.length > 1) {
      // the sharp 1080 export didn't work on this phone: try the lighter 720 one
      throwIfAborted();
      ctx = build(SIZE_720);
      wc = await renderClipsWithWebCodecs(ctx, total, onProgress, throwIfAborted).catch((e) => {
        if (e && e.name === "AbortError") throw e;
        return null;
      });
    }
    if (wc && wc.blob && wc.blob.size > 1000) {
      onProgress(100, total, total);
      return { blob: wc.blob, mimeType: "video/mp4", ext: ".mp4", seconds: Math.round(total), trimmed, hasAudio: wc.hasAudio };
    }

    // ---- fallback: play each clip in order and record the canvas (720, same as a single clip) ----
    if (ctx.size.w !== SIZE_720.w) ctx = build(SIZE_720);
    return await recordCombinedLive(ctx, total, trimmed, onProgress, throwIfAborted, (v) => { wakeLockRef = v; });
  } finally {
    try { if (wakeLockRef) wakeLockRef.release(); } catch (e) { /* ignore */ }
    for (const { video, url } of live) {
      try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) { /* ignore */ }
      try { video.remove(); } catch (e) { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }
  }
}
