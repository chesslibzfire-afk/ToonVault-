import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { loadVault } from "./vaultData";
import { useBackLayer } from "./backNav";
import { fmtEpisodeTag, epKey, getShowMeta, getSeason, deriveClipMap, loadTracker, saveTracker } from "./tvData";

/* ------------------------------------------------------------------ */
/*  Tracker: watch progress that fills itself in from your Vault clips */
/*  (episode tags) plus TMDb, with manual ticks for everything else.   */
/* ------------------------------------------------------------------ */

const NB = { ink: "#000000", dark: "#141418", yellow: "#FFD400", onYellow: "#111111", paper: "#FAF8F5", red: "#E8452E" };
const FD = "var(--font-display)";
const FM = "var(--font-mono)";
const FB = "var(--font-body)";
const border = `3px solid ${NB.ink}`;
const shadow = (n = 3) => `${n}px ${n}px 0 ${NB.ink}`;
const SEGMENTS = 24;

const dim = "color-mix(in srgb, var(--ink) 62%, transparent)";

function Label({ children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: FM, fontWeight: 700, fontSize: 13, letterSpacing: 0.5, color: dim, margin: "0 0 10px" }}>
      <span style={{ width: 10, height: 10, background: NB.yellow, border: `2px solid ${NB.ink}`, display: "inline-block", flex: "0 0 auto" }} />
      {children}
    </div>
  );
}

function AddShowSheet({ shows, onPick, onClose }) {
  useBackLayer(true, onClose);
  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 930, background: "rgba(0,0,0,0.62)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(480px, 100%)", maxHeight: "72vh", overflowY: "auto", boxSizing: "border-box", background: "var(--paper)", color: "var(--ink)", borderTop: "4px solid var(--ink)", padding: "14px 14px calc(16px + env(safe-area-inset-bottom, 0px))" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontFamily: FD, fontSize: 22, letterSpacing: 0.5 }}>TRACK A SHOW</div>
          <button onClick={onClose} aria-label="Close" style={{ width: 38, height: 38, border, borderRadius: 2, background: NB.yellow, color: NB.onYellow, boxShadow: shadow(2), fontSize: 18, cursor: "pointer", padding: 0 }}>✕</button>
        </div>
        {shows.length === 0 ? (
          <div style={{ fontFamily: FM, fontSize: 13, lineHeight: 1.5 }}>
            Every show in your Vault is already here. To track a new one, add it in the Vault first. Shows appear in the Tracker by themselves as soon as a clip has a season and episode.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {shows.map((sh) => (
              <button key={sh.id} onClick={() => onPick(sh)} style={{ display: "flex", alignItems: "center", gap: 10, textAlign: "left", padding: 8, border, borderRadius: 2, background: NB.dark, color: "#fff", boxShadow: shadow(3), cursor: "pointer" }}>
                <span style={{ width: 40, height: 56, flex: "0 0 auto", border: `2px solid ${NB.ink}`, background: NB.yellow, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FD, color: NB.onYellow }}>
                  {sh.poster ? <img src={sh.poster} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (sh.name || "?").slice(0, 2).toUpperCase()}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontFamily: FD, fontSize: 18, letterSpacing: 0.3 }}>{sh.name}</span>
                  {!sh.tmdbId && <span style={{ display: "block", fontFamily: FM, fontSize: 11, opacity: 0.7 }}>not linked to TMDb: episode titles won't load</span>}
                </span>
                <span style={{ fontFamily: FD, fontSize: 22, color: NB.yellow }}>+</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function Checkbox({ on, locked }) {
  return (
    <span aria-hidden="true" style={{ width: 32, height: 32, flex: "0 0 auto", boxSizing: "border-box", border: `3px solid ${on ? NB.ink : "#9a9aa3"}`, borderRadius: 3, background: on ? NB.yellow : "transparent", color: NB.onYellow, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, fontWeight: 900, lineHeight: 1, opacity: locked ? 0.85 : 1 }}>
      {on ? "✓" : ""}
    </span>
  );
}

export default function Tracker({ tmdbKey }) {
  const [snap, setSnap] = useState({ shows: [], scenes: [], ready: false });
  const [trk, setTrk] = useState({ manual: {}, pinned: [], touched: {} });
  const [trkReady, setTrkReady] = useState(false);
  const [pickedShowId, setPickedShowId] = useState(null);
  const [pickedSeason, setPickedSeason] = useState(null);
  const [metaById, setMetaById] = useState({}); // tmdbId -> meta | null
  const [seasonData, setSeasonData] = useState({}); // "tmdbId:n" -> episodes | null
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef(null);
  const trkRef = useRef(trk);
  trkRef.current = trk;

  const say = (t) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2200);
  };

  // ---- load the vault + the tracker's own state; refresh when the app comes back to the front ----
  const reload = async () => {
    const [v, t] = await Promise.all([loadVault(), loadTracker()]);
    setSnap({ shows: v.shows || [], scenes: v.scenes || [], ready: true });
    setTrk(t);
    setTrkReady(true);
  };
  useEffect(() => {
    reload();
    const onVis = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); clearTimeout(toastTimer.current); };
  }, []);

  const persist = (next) => {
    trkRef.current = next;
    setTrk(next);
    saveTracker(next);
  };

  // ---- which shows are tracked, and how many items each episode has ----
  const clip = useMemo(() => deriveClipMap(snap.scenes), [snap.scenes]);
  const tracked = useMemo(() => {
    const list = snap.shows.filter((sh) => sh.media !== "movie" && (clip.byShow[sh.id] || trk.pinned.includes(sh.id) || (trk.manual[sh.id] || []).length));
    const activity = (sh) => Math.max((clip.last[sh.id] && clip.last[sh.id].ts) || 0, trk.touched[sh.id] || 0);
    return list.sort((a, b) => activity(b) - activity(a));
  }, [snap.shows, clip, trk]);
  const untracked = useMemo(() => snap.shows.filter((sh) => sh.media !== "movie" && !tracked.some((t) => t.id === sh.id)), [snap.shows, tracked]);

  const latestShow = tracked[0] || null; // the most recently clipped / ticked show
  const show = tracked.find((s) => s.id === pickedShowId) || latestShow;
  const continueShow = show; // the top card follows whichever show is picked

  // watched = has clips OR ticked by hand
  const watchedSet = (sh) => {
    const set = new Set(Object.keys(clip.byShow[sh.id] || {}));
    (trk.manual[sh.id] || []).forEach((k) => set.add(k));
    return set;
  };

  // ---- TMDb: show info for the cards / pills, season episodes for the list (cached on the phone) ----
  useEffect(() => {
    let alive = true;
    const want = [continueShow, show].filter(Boolean).filter((sh) => sh.tmdbId && metaById[sh.tmdbId] === undefined);
    want.forEach((sh) => {
      getShowMeta(tmdbKey, sh).then((m) => { if (alive) setMetaById((p) => ({ ...p, [sh.tmdbId]: m || null })); });
    });
    return () => { alive = false; };
  }, [continueShow && continueShow.id, show && show.id, tmdbKey]);

  const meta = show && show.tmdbId ? metaById[show.tmdbId] : null;
  const contMeta = continueShow && continueShow.tmdbId ? metaById[continueShow.tmdbId] : null;

  // seasons to show as pills
  const seasonNums = useMemo(() => {
    if (!show) return [];
    const set = new Set(meta ? meta.seasons.map((s) => s.n) : []);
    watchedSet(show).forEach((k) => set.add(+k.split(":")[0]));
    return [...set].filter((n) => n > 0).sort((a, b) => a - b);
  }, [show && show.id, meta, trk, clip]);

  // default season: the one with the newest activity, else the first
  const lastTag = show && clip.last[show.id] ? clip.last[show.id].episode : null;
  const defaultSeason = useMemo(() => {
    if (!show) return null;
    const m = /S(\d+)/i.exec(lastTag || "");
    if (m && seasonNums.includes(+m[1])) return +m[1];
    const ws = [...watchedSet(show)].map((k) => +k.split(":")[0]).filter((n) => seasonNums.includes(n));
    if (ws.length) return Math.max(...ws);
    return seasonNums[0] || null;
  }, [show && show.id, seasonNums.join(","), lastTag]);
  const season = pickedSeason && seasonNums.includes(pickedSeason) ? pickedSeason : defaultSeason;
  useEffect(() => { setPickedSeason(null); }, [show && show.id]);

  const sdKey = show && show.tmdbId && season ? `${show.tmdbId}:${season}` : null;
  useEffect(() => {
    if (!sdKey || seasonData[sdKey] !== undefined) return undefined;
    let alive = true;
    getSeason(tmdbKey, show.tmdbId, season).then((d) => { if (alive) setSeasonData((p) => ({ ...p, [sdKey]: d || null })); });
    return () => { alive = false; };
  }, [sdKey, tmdbKey]);
  // the continue card prints the newest episode's title too
  const contTag = continueShow && clip.last[continueShow.id] ? clip.last[continueShow.id].episode : null;
  const contParsed = contTag ? /S(\d+)\s*[·.\-_ ]*\s*E(\d+)/i.exec(contTag) : null;
  useEffect(() => {
    if (!continueShow || !continueShow.tmdbId || !contParsed) return undefined;
    const k = `${continueShow.tmdbId}:${+contParsed[1]}`;
    if (seasonData[k] !== undefined) return undefined;
    let alive = true;
    getSeason(tmdbKey, continueShow.tmdbId, +contParsed[1]).then((d) => { if (alive) setSeasonData((p) => ({ ...p, [k]: d || null })); });
    return () => { alive = false; };
  }, [continueShow && continueShow.id, contTag, tmdbKey]);

  /* ------------------------------ derived rows ------------------------------ */

  const counts = show ? clip.byShow[show.id] || {} : {};
  const watched = show ? watchedSet(show) : new Set();
  const seasonEps = sdKey ? seasonData[sdKey] : undefined;
  const rows = useMemo(() => {
    if (!show || !season) return [];
    if (seasonEps && seasonEps.length) return seasonEps.map((e) => ({ n: e.n, name: e.name, overview: e.overview }));
    const metaCount = meta ? (meta.seasons.find((s) => s.n === season) || {}).count || 0 : 0;
    const have = new Set(Object.keys(counts).concat([...watched]).filter((k) => +k.split(":")[0] === season).map((k) => +k.split(":")[1]));
    const max = Math.max(metaCount, ...have, 0);
    const out = [];
    for (let n = 1; n <= max; n++) out.push({ n, name: "", overview: "" });
    return out;
  }, [show && show.id, season, seasonEps, meta, trk, clip]);

  const totalEps = meta ? meta.total : 0;
  const validWatched = (sh, m) => {
    const w = watchedSet(sh);
    if (!m) return w.size;
    let n = 0;
    w.forEach((k) => {
      const [s, e] = k.split(":").map(Number);
      const se = m.seasons.find((x) => x.n === s);
      if (se && e >= 1 && e <= se.count) n++;
    });
    return n;
  };

  /* ------------------------------ actions ------------------------------ */

  const toggleManual = (sh, s, e) => {
    const k = epKey(s, e);
    if ((clip.byShow[sh.id] || {})[k]) { say("It has clips, so it already counts as watched."); return; }
    const cur = new Set(trkRef.current.manual[sh.id] || []);
    if (cur.has(k)) cur.delete(k); else cur.add(k);
    persist({ ...trkRef.current, manual: { ...trkRef.current.manual, [sh.id]: [...cur] }, touched: { ...trkRef.current.touched, [sh.id]: Date.now() } });
  };

  const markEarlier = (sh, s, epList) => {
    const w = watchedSet(sh);
    const done = epList.map((r) => r.n).filter((n) => w.has(epKey(s, n)));
    if (!done.length) return;
    const top = Math.max(...done);
    const cur = new Set(trkRef.current.manual[sh.id] || []);
    let added = 0;
    epList.forEach((r) => {
      const k = epKey(s, r.n);
      if (r.n < top && !w.has(k)) { cur.add(k); added++; }
    });
    if (!added) return;
    persist({ ...trkRef.current, manual: { ...trkRef.current.manual, [sh.id]: [...cur] }, touched: { ...trkRef.current.touched, [sh.id]: Date.now() } });
    say(`Marked ${added} earlier episode${added === 1 ? "" : "s"} watched.`);
  };

  // +1 EP: the episode right after the furthest one watched
  const plusOne = (sh, m) => {
    const w = watchedSet(sh);
    const seasonList = m ? m.seasons : [...new Set([...w].map((k) => +k.split(":")[0]))].sort((a, b) => a - b).map((n) => ({ n, count: Math.max(0, ...[...w].filter((k) => +k.split(":")[0] === n).map((k) => +k.split(":")[1])) }));
    const order = [];
    seasonList.forEach((se) => { for (let e = 1; e <= se.count; e++) order.push([se.n, e]); });
    let furthest = -1;
    order.forEach(([s, e], i) => { if (w.has(epKey(s, e))) furthest = i; });
    const next = order[furthest + 1];
    if (!next) { say(m ? "You're all caught up." : "Link this show to TMDb to count on."); return; }
    const k = epKey(next[0], next[1]);
    const cur = new Set(trkRef.current.manual[sh.id] || []);
    cur.add(k);
    persist({ ...trkRef.current, manual: { ...trkRef.current.manual, [sh.id]: [...cur] }, touched: { ...trkRef.current.touched, [sh.id]: Date.now() } });
    setPickedShowId(sh.id);
    setPickedSeason(next[0]);
    say(`Marked ${fmtEpisodeTag(next[0], next[1])} watched.`);
  };

  const pinShow = (sh) => {
    persist({ ...trkRef.current, pinned: [...new Set([...trkRef.current.pinned, sh.id])], touched: { ...trkRef.current.touched, [sh.id]: Date.now() } });
    setPickedShowId(sh.id);
    setAddOpen(false);
  };

  /* ------------------------------ render ------------------------------ */

  const loading = !snap.ready || !trkReady;
  const noShows = !loading && tracked.length === 0;

  // continue-watching card
  let contBlock = null;
  if (continueShow) {
    const w = watchedSet(continueShow);
    const doneCount = validWatched(continueShow, contMeta);
    const total = contMeta ? contMeta.total : 0;
    const pct = total ? Math.min(100, Math.round((doneCount / total) * 100)) : 0;
    const filled = total && doneCount > 0 ? Math.min(SEGMENTS, Math.max(1, Math.round((doneCount / total) * SEGMENTS))) : 0; // at least one lit segment once anything is watched
    const lastScene = clip.last[continueShow.id];
    let tagText = "";
    if (contParsed) {
      const title = ((seasonData[`${continueShow.tmdbId}:${+contParsed[1]}`] || []).find((x) => x.n === +contParsed[2]) || {}).name;
      tagText = `${fmtEpisodeTag(+contParsed[1], +contParsed[2])}${title ? ` — ${title}` : ""}`;
    } else if (w.size) {
      const last = [...w].map((k) => k.split(":").map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]).pop();
      tagText = fmtEpisodeTag(last[0], last[1]);
    }
    const thumb = (lastScene && lastScene.thumb) || continueShow.poster;
    contBlock = (
      <div style={{ marginBottom: 26 }}>
        <Label>{latestShow && continueShow.id === latestShow.id ? "CONTINUE WATCHING" : "SHOW PROGRESS"}</Label>
        <div style={{ display: "flex", gap: 14, alignItems: "stretch", padding: 12, background: NB.paper, color: NB.onYellow, border, boxShadow: shadow(4) }}>
          <div style={{ width: 92, flex: "0 0 auto", border, background: NB.dark, boxShadow: shadow(3), overflow: "hidden", alignSelf: "flex-start", aspectRatio: "1 / 1" }}>
            {thumb ? <img src={thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : null}
          </div>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6, justifyContent: "center" }}>
            <div style={{ fontFamily: FD, fontSize: 24, letterSpacing: 0.2, lineHeight: 1.05, textTransform: "uppercase", overflowWrap: "anywhere" }}>{continueShow.name}</div>
            {tagText && <div style={{ alignSelf: "flex-start", maxWidth: "100%", background: NB.red, color: "#fff", fontFamily: FM, fontWeight: 700, fontSize: 12, padding: "3px 8px", textTransform: "uppercase", overflowWrap: "anywhere" }}>{tagText}</div>}
            {total > 0 && (
              <div style={{ display: "flex", gap: 2, padding: 3, background: NB.ink, boxShadow: shadow(2) }} aria-label={`${doneCount} of ${total} episodes`}>
                {Array.from({ length: SEGMENTS }, (_, i) => (
                  <span key={i} style={{ flex: 1, height: 12, background: i < filled ? NB.yellow : "#3b3b43" }} />
                ))}
              </div>
            )}
            <div style={{ fontFamily: FM, fontSize: 12, color: "#4d4d55" }}>
              {total > 0 ? `${doneCount} / ${total} EPS • ${pct}% DONE` : `${doneCount} EP${doneCount === 1 ? "" : "S"} WATCHED`}
            </div>
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); plusOne(continueShow, contMeta); }}
            aria-label="Mark the next episode watched"
            style={{ width: 84, flex: "0 0 auto", alignSelf: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, padding: "14px 0", background: NB.yellow, color: NB.onYellow, border, borderRadius: 0, boxShadow: shadow(3), cursor: "pointer", fontFamily: FM, fontWeight: 700, fontSize: 14 }}
          >
            <span style={{ fontFamily: FD, fontSize: 30, lineHeight: 1 }}>+</span>
            +1 EP
          </button>
        </div>
      </div>
    );
  }

  const earlierCount = (() => {
    if (!show || !season || !rows.length) return 0;
    const done = rows.map((r) => r.n).filter((n) => watched.has(epKey(season, n)));
    if (!done.length) return 0;
    const top = Math.max(...done);
    return rows.filter((r) => r.n < top && !watched.has(epKey(season, r.n))).length;
  })();

  return (
    <div style={{ boxSizing: "border-box", maxWidth: "100vw", color: "var(--ink)", fontFamily: FB, paddingBottom: 24 }}>
      <style>{`.sv-btn:active { transform: translate(3px,3px); box-shadow: 1px 1px 0 #000 !important; } .sv-shelf::-webkit-scrollbar { display: none; }`}</style>
      <div className="halftone" style={{ padding: "14px 14px 12px", borderBottom: `4px solid ${NB.ink}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <h1 className="misreg" style={{ fontFamily: FD, fontSize: "clamp(24px, 7vw, 32px)", letterSpacing: 0, margin: 0, lineHeight: 1 }}>TRACKER</h1>
          <div style={{ fontFamily: FM, fontSize: 11, marginTop: 6, opacity: 0.75 }}>TMDb watch progress · auto-synced</div>
        </div>
        <button className="sv-btn" onClick={() => setAddOpen(true)} style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 6, height: 40, padding: "0 12px", border, borderRadius: 2, background: NB.paper, color: NB.onYellow, boxShadow: shadow(3), fontFamily: FM, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
          <span style={{ fontFamily: FD, fontSize: 20, lineHeight: 1 }}>+</span> ADD SHOW
        </button>
      </div>

      <div style={{ padding: 14 }}>
        {!tmdbKey && (
          <div style={{ fontFamily: FM, fontSize: 12, marginBottom: 14, padding: 10, border, background: NB.yellow, color: NB.onYellow }}>
            Add your TMDb key in Profile to load episode titles and totals. Watched episodes from your clips still show.
          </div>
        )}

        {loading ? (
          <div style={{ fontFamily: FM, fontSize: 13 }}>Loading…</div>
        ) : noShows ? (
          <div style={{ padding: 16, background: NB.paper, color: NB.onYellow, border, boxShadow: shadow(4) }}>
            <div style={{ fontFamily: FD, fontSize: 24, letterSpacing: 0.5 }}>NOTHING TO TRACK YET</div>
            <div style={{ fontFamily: FM, fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>
              Save a clip in the Vault and give it a season and episode. The show lands here by itself, with its progress. Or tap ADD SHOW to start one by hand.
            </div>
          </div>
        ) : (
          <>
            {contBlock}

            {tracked.length > 1 && (
              <div className="sv-shelf" style={{ display: "flex", gap: 10, overflowX: "auto", padding: "2px 8px 10px 2px", margin: "-10px 0 14px", scrollbarWidth: "none" }}>
                {tracked.map((sh) => {
                  const on = show && sh.id === show.id;
                  return (
                    <button key={sh.id} onClick={() => setPickedShowId(sh.id)} aria-pressed={on} className="sv-btn" style={{ flex: "0 0 auto", height: 36, padding: "0 12px", border, borderRadius: 2, background: on ? NB.yellow : NB.dark, color: on ? NB.onYellow : "#fff", boxShadow: shadow(2), fontFamily: FD, fontSize: 14, cursor: "pointer", whiteSpace: "nowrap" }}>
                      {sh.name}
                    </button>
                  );
                })}
              </div>
            )}

            {show && (
              <>
                <Label>
                  <span style={{ textTransform: "uppercase" }}>{show.name}{season ? ` — SEASON ${season}` : ""}</span>
                  {show.tmdbId && <span style={{ marginLeft: 6, background: "#3b3b43", color: "#fff", fontSize: 10, padding: "1px 6px", borderRadius: 3 }}>TMDB</span>}
                </Label>

                {seasonNums.length > 0 && (
                  <div className="sv-shelf" style={{ display: "flex", gap: 10, overflowX: "auto", padding: "2px 8px 10px 2px", scrollbarWidth: "none" }}>
                    {seasonNums.map((n) => {
                      const on = n === season;
                      return (
                        <button key={n} onClick={() => setPickedSeason(n)} aria-pressed={on} className="sv-btn" style={{ flex: "0 0 auto", minWidth: 52, height: 44, padding: "0 14px", border, borderRadius: 2, background: on ? NB.yellow : NB.dark, color: on ? NB.onYellow : "#fff", boxShadow: shadow(3), fontFamily: FM, fontWeight: 700, fontSize: 16, cursor: "pointer" }}>
                          S{n}
                        </button>
                      );
                    })}
                  </div>
                )}

                {!show.tmdbId && (
                  <div style={{ fontFamily: FM, fontSize: 12, margin: "0 0 12px", opacity: 0.8 }}>
                    This show isn't linked to TMDb, so only episodes you tagged on clips can show up. Re-add it from the Vault by searching for it to link it.
                  </div>
                )}
                {show.tmdbId && tmdbKey && meta === null && (
                  <div style={{ fontFamily: FM, fontSize: 12, margin: "0 0 12px", opacity: 0.8 }}>Couldn't reach TMDb. Showing what's saved on this phone.</div>
                )}

                {earlierCount > 0 && (
                  <button className="sv-btn" onClick={() => markEarlier(show, season, rows)} style={{ width: "100%", height: 42, marginBottom: 12, border, borderRadius: 2, background: NB.paper, color: NB.onYellow, boxShadow: shadow(3), fontFamily: FM, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
                    ✓ MARK {earlierCount} EARLIER EPISODE{earlierCount === 1 ? "" : "S"} WATCHED
                  </button>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {rows.length === 0 && (
                    <div style={{ fontFamily: FM, fontSize: 13, opacity: 0.8 }}>{season ? "No episodes loaded for this season yet." : "No seasons yet."}</div>
                  )}
                  {rows.map((r) => {
                    const k = epKey(season, r.n);
                    const n = counts[k] || 0;
                    const isWatched = watched.has(k);
                    return (
                      <button key={r.n} onClick={() => toggleManual(show, season, r.n)} aria-pressed={isWatched} style={{ display: "flex", alignItems: "flex-start", gap: 12, textAlign: "left", width: "100%", padding: "12px 12px", border, borderRadius: 0, background: NB.dark, color: "#fff", boxShadow: shadow(3), cursor: "pointer" }}>
                        <Checkbox on={isWatched} locked={n > 0} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontFamily: FB, fontWeight: 800, fontSize: 17, lineHeight: 1.2, overflowWrap: "anywhere" }}>E{r.n}{r.name ? ` · ${r.name}` : ""}</span>
                          {r.overview && <span style={{ display: "block", fontFamily: FB, fontSize: 13, lineHeight: 1.35, color: "#b4b4bd", marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.overview}</span>}
                        </span>
                        <span style={{ flex: "0 0 auto", alignSelf: "center", fontFamily: FM, fontWeight: 700, fontSize: 12, padding: "4px 8px", background: n ? NB.yellow : "#2c2c33", color: n ? NB.onYellow : "#a9a9b3", whiteSpace: "nowrap" }}>
                          {n} CLIP{n === 1 ? "" : "S"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {toast && (
        <div role="status" style={{ position: "fixed", left: 14, right: 14, bottom: "calc(74px + env(safe-area-inset-bottom, 0px))", zIndex: 70, background: NB.ink, color: "#fff", border: "3px solid #fff", padding: "10px 12px", fontFamily: FM, fontWeight: 700, fontSize: 13, textAlign: "center" }}>
          {toast}
        </div>
      )}
      {addOpen && <AddShowSheet shows={untracked} onPick={pinShow} onClose={() => setAddOpen(false)} />}
    </div>
  );
}
