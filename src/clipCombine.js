// Planning logic for combining several saved clips into one video.
// Pure functions: no DOM, no React, so the rules can be tested on their own.

export const COMBINE_MIN = 2;
export const COMBINE_MAX = 8;
export const COMBINE_MAX_SECONDS = 180; // 3 minutes
export const STILL_SECONDS = 3; // how long a screenshot stays on screen
export const MIN_CLIP_SECONDS = 0.5; // shortest trim a clip can have
export const FADE_SECONDS = 0.4; // how long a fade takes at each cut (when fades are on)

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The part of one item that plays. items: { kind, duration, trim: { start, end } | undefined }
// trim is in seconds of the source clip. Screenshots always play their full still length.
// Returns { start, end, duration, trimmed }.
export function trimWindow(item, stillSeconds = STILL_SECONDS) {
  const kind = item && item.kind === "image" ? "image" : "video";
  if (kind === "image") return { start: 0, end: stillSeconds, duration: stillSeconds, trimmed: false };
  const full = item && typeof item.duration === "number" && isFinite(item.duration) && item.duration > 0 ? item.duration : 0;
  if (!full) return { start: 0, end: 0, duration: 0, trimmed: false };
  const tr = (item && item.trim) || {};
  const start = clamp(typeof tr.start === "number" && isFinite(tr.start) ? tr.start : 0, 0, full);
  const end = clamp(typeof tr.end === "number" && isFinite(tr.end) ? tr.end : full, 0, full);
  return { start, end, duration: Math.max(0, end - start), trimmed: start > 0.001 || end < full - 0.001 };
}

export function fmtTotal(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// True for a note that is only 1-3 emojis (no letters or digits). Such notes draw big, like the
// "emoji only" caption on the share card.
export function isEmojiOnlyNote(text) {
  const s = String(text || "").trim();
  if (!s) return false;
  if (/[a-z0-9]/i.test(s)) return false;
  let n;
  try {
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      n = Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)).length;
    } else {
      n = Array.from(s).length;
    }
  } catch (e) {
    n = Array.from(s).length;
  }
  return n > 0 && n <= 3;
}

// items, in play order: [{ id, kind: "video" | "image", duration: seconds | null | "missing", trim?: { start, end } }]
// Returns { ok, errors, segments, total, videoCount, imageCount }.
// Each segment has { id, index, kind, duration, start, end, trimStart } in seconds on the combined timeline.
// duration is the trimmed length. trimStart is where the clip starts inside its own file.
export function planCombine(items, opts = {}) {
  const min = opts.min ?? COMBINE_MIN;
  const max = opts.max ?? COMBINE_MAX;
  const maxSeconds = opts.maxSeconds ?? COMBINE_MAX_SECONDS;
  const stillSeconds = opts.stillSeconds ?? STILL_SECONDS;
  const list = Array.isArray(items) ? items : [];
  const errors = [];
  if (list.length < min) errors.push(`Pick at least ${min} clips to combine.`);
  if (list.length > max) errors.push(`You can combine up to ${max} clips at a time.`);

  const segments = [];
  let cursor = 0;
  let waiting = false;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const kind = it.kind === "image" ? "image" : "video";
    let duration;
    let trimStart = 0;
    if (kind === "image") {
      duration = stillSeconds;
    } else if (it.duration === "missing") {
      duration = 0;
      errors.push(`Clip ${i + 1} has no video file on this phone any more.`);
    } else if (typeof it.duration !== "number" || !isFinite(it.duration) || it.duration <= 0) {
      duration = 0;
      waiting = true;
    } else {
      const w = trimWindow(it, stillSeconds);
      trimStart = w.start;
      if (w.duration < MIN_CLIP_SECONDS - 0.001) {
        duration = 0;
        errors.push(`Clip ${i + 1} is too short after trimming. Keep at least ${MIN_CLIP_SECONDS} seconds.`);
      } else {
        duration = w.duration;
      }
    }
    if (duration > 0) {
      const start = cursor;
      cursor += duration;
      segments.push({ id: it.id, index: i, kind, duration, start, end: cursor, trimStart });
    }
  }
  if (waiting) errors.push("Reading clip lengths…");
  const total = cursor;
  if (!waiting && segments.length === list.length && total > maxSeconds + 0.01) {
    errors.push(`The combined video is ${fmtTotal(total)}. The limit is ${fmtTotal(maxSeconds)}. Remove a clip or pick shorter ones.`);
  }
  return {
    ok: errors.length === 0,
    errors,
    segments,
    total,
    videoCount: list.filter((x) => x.kind !== "image").length,
    imageCount: list.filter((x) => x.kind === "image").length,
  };
}

// Which segment plays at time t (seconds from the start of the combined video).
// Returns { segment, local } or { segment: null, local: 0 } when t is outside the plan.
export function segmentAt(segments, t) {
  const list = Array.isArray(segments) ? segments : [];
  if (!list.length) return { segment: null, local: 0 };
  const time = clamp(Number(t) || 0, 0, list[list.length - 1].end);
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (time < s.end || i === list.length - 1) {
      return { segment: s, local: clamp(time - s.start, 0, s.duration) };
    }
  }
  return { segment: null, local: 0 };
}

// Reorder helper used by the arrange list: move the item at `from` to `to`, keeping the rest in order.
export function moveItem(list, from, to) {
  const arr = Array.isArray(list) ? list.slice() : [];
  if (from < 0 || to < 0 || from >= arr.length || to >= arr.length || from === to) return arr;
  const [item] = arr.splice(from, 1);
  arr.splice(to, 0, item);
  return arr;
}
