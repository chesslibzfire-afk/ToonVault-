// Finds the black bars around a screen recording or screenshot (letterbox strips, side strips) so the
// share card can show only the picture. Pure black edges are detected; everything else is left alone.
//
// Safety rules so a dark scene is never mistaken for a bar:
//   - only near-pure black counts, and the strip has to run the full height / width of the frame
//   - for videos several frames are checked and the smallest bar on each side wins
//   - if what is left would be almost black, or tiny, nothing is cropped

const SAMPLE_W = 200; // frames are looked at in a small copy
const DARK_LUMA = 18; // 0-255: only near-pure black
const DARK_SHARE = 0.84; // a strip counts as black when this much of it is black (allows a small timestamp or avatar on it)
const MIN_BAR = 0.012; // thinner than this is ignored
const MAX_BAR = 0.38; // never crop more than this much from one side
const EDGE_PAD = 0.004; // trims the fuzzy edge of a bar as well

export const CROP_MODES = ["off", "auto", "z1", "z2"];
const ZOOM_TRIM = { off: 0, auto: 0, z1: 0.1, z2: 0.2 }; // extra trim, as a share of the picture, on top of the bars

const zero = () => ({ l: 0, t: 0, r: 0, b: 0 });

/** Bars as fractions of the frame, from RGBA pixel data. */
export function barsFromPixels(data, w, h) {
  const luma = (x, y) => {
    const i = (y * w + x) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  const colShare = (x, y0, y1) => {
    let n = 0;
    for (let y = y0; y < y1; y++) if (luma(x, y) < DARK_LUMA) n++;
    return n / Math.max(1, y1 - y0);
  };
  const rowShare = (y, x0, x1) => {
    let n = 0;
    for (let x = x0; x < x1; x++) if (luma(x, y) < DARK_LUMA) n++;
    return n / Math.max(1, x1 - x0);
  };
  const maxX = Math.floor(w * MAX_BAR);
  const maxY = Math.floor(h * MAX_BAR);
  let l = 0;
  while (l < maxX && colShare(l, 0, h) >= DARK_SHARE) l++;
  let r = 0;
  while (r < maxX && colShare(w - 1 - r, 0, h) >= DARK_SHARE) r++;
  let t = 0;
  while (t < maxY && rowShare(t, l, w - r) >= DARK_SHARE) t++;
  let b = 0;
  while (b < maxY && rowShare(h - 1 - b, l, w - r) >= DARK_SHARE) b++;

  // what's left must look like a real picture, not a dark frame
  let sum = 0;
  let n = 0;
  for (let y = t; y < h - b; y += 2) {
    for (let x = l; x < w - r; x += 2) {
      sum += luma(x, y);
      n++;
    }
  }
  if (!n || sum / n < 25) return zero();

  const f = (px, total) => {
    const v = px / total;
    return v >= MIN_BAR ? Math.min(MAX_BAR, v + EDGE_PAD) : 0;
  };
  return { l: f(l, w), r: f(r, w), t: f(t, h), b: f(b, h) };
}

/** Bars for one drawable (image, canvas or video element). */
export function detectBars(source, srcW, srcH) {
  if (!srcW || !srcH) return zero();
  const w = Math.min(SAMPLE_W, srcW);
  const h = Math.max(1, Math.round((w * srcH) / srcW));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  let data;
  try {
    data = g.getImageData(0, 0, w, h).data;
  } catch (e) {
    return zero(); // the browser won't let us read it: leave the picture alone
  }
  return barsFromPixels(data, w, h);
}

/** The smallest bar seen on each side across several frames. */
export function mergeBars(list) {
  if (!list.length) return zero();
  return {
    l: Math.min(...list.map((x) => x.l)),
    t: Math.min(...list.map((x) => x.t)),
    r: Math.min(...list.map((x) => x.r)),
    b: Math.min(...list.map((x) => x.b)),
  };
}

/** The part of the source (in source pixels) to show: { sx, sy, sw, sh }. */
export function cropRect(srcW, srcH, bars, mode) {
  const full = { sx: 0, sy: 0, sw: srcW, sh: srcH };
  if (!srcW || !srcH || mode === "off") return full;
  const b = bars || zero();
  let sx = b.l * srcW;
  let sy = b.t * srcH;
  let sw = srcW - sx - b.r * srcW;
  let sh = srcH - sy - b.b * srcH;
  const trim = ZOOM_TRIM[mode] || 0;
  if (trim) {
    const dx = (sw * trim) / 2;
    const dy = (sh * trim) / 2;
    sx += dx;
    sy += dy;
    sw -= dx * 2;
    sh -= dy * 2;
  }
  if (sw < srcW * 0.4 || sh < srcH * 0.4) return full; // never crop away most of the picture
  return { sx, sy, sw, sh };
}

const seekTo = (video, t) =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", done);
      resolve();
    };
    const timer = setTimeout(done, 1500);
    video.addEventListener("seeked", done);
    try {
      video.currentTime = t;
    } catch (e) {
      done();
    }
  });

/** Looks at a few frames of the part of the clip being exported, then puts the video back at its start. */
export async function detectVideoBars(video, startAt, length) {
  const found = [];
  const points = [0.1, 0.5, 0.9];
  for (const p of points) {
    await seekTo(video, startAt + Math.max(0, length * p - 0.05));
    found.push(detectBars(video, video.videoWidth, video.videoHeight));
  }
  await seekTo(video, startAt);
  return mergeBars(found);
}
