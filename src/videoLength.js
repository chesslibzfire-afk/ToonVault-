// Reads the real length of a video.
//
// Some recordings (often screen recorders and MediaRecorder files) report their duration as Infinity or
// zero until the end is reached. The app used to treat those as "length unknown", which is how a 40 second
// clip could end up exported as 15 seconds. Seeking far past the end makes the phone work out the real length.

export async function readDuration(video, timeoutMs = 4000) {
  if (isFinite(video.duration) && video.duration > 0) return video.duration;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ["durationchange", "timeupdate", "seeked"].forEach((n) => video.removeEventListener(n, check));
      const d = isFinite(video.duration) && video.duration > 0 ? video.duration : null;
      try { video.currentTime = 0; } catch (e) { /* ignore */ }
      resolve(d);
    };
    const check = () => { if (isFinite(video.duration) && video.duration > 0) finish(); };
    const timer = setTimeout(finish, timeoutMs);
    ["durationchange", "timeupdate", "seeked"].forEach((n) => video.addEventListener(n, check));
    try {
      video.currentTime = 1e101;
    } catch (e) {
      finish();
    }
  });
}

/** Length in seconds of a video file or blob, or null if the phone can't tell. */
export function measureBlobDuration(blob, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let url;
    try {
      url = URL.createObjectURL(blob);
    } catch (e) {
      resolve(null);
      return;
    }
    const v = document.createElement("video");
    let done = false;
    const end = (d) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { v.removeAttribute("src"); v.load(); } catch (e) { /* ignore */ }
      URL.revokeObjectURL(url);
      resolve(d);
    };
    const timer = setTimeout(() => end(null), timeoutMs);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => { readDuration(v, 4000).then(end); };
    v.onerror = () => end(null);
    v.src = url;
  });
}
