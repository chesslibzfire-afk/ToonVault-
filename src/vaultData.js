// Shared access to the Scene Vault's saved data (shows + scenes),
// used by Mood Hub, Bracket Battle, Episode Wheel, Recap and Profile.
import { useEffect, useState } from "react";
import { storage } from "./storage";

export const BASE_MOODS = [
  { id: "adrenaline", label: "Adrenaline Rush", icon: "⚡", color: "#FF5A36" },
  { id: "cozy", label: "Cozy Comfort", icon: "☕", color: "#FFD93B" },
  { id: "nostalgic", label: "Nostalgic Melancholy", icon: "🌇", color: "#FF7EB6" },
  { id: "goofy", label: "Goofy Chaos", icon: "🤪", color: "#00D2FF" },
  { id: "heartwarming", label: "Heartwarming", icon: "💛", color: "#FFE66D" },
  { id: "feels", label: "Right in the Feels", icon: "😭", color: "#7B8CDE" },
  { id: "peakfight", label: "Peak Fight Scene", icon: "🔥", color: "#FF3B30" },
  { id: "jawdrop", label: "Jaw Drop Twist", icon: "😱", color: "#B86BFF" },
  { id: "bigbrain", label: "Big Brain Moment", icon: "🧠", color: "#2EE59D" },
];

// The live mood list. It starts as the built-in moods; custom moods the user adds are
// appended in place, so every screen that imports SCENE_MOODS sees them.
export const SCENE_MOODS = [...BASE_MOODS];
const CUSTOM_MOODS_KEY = "sv:moods:custom";

export function applyCustomMoods(list) {
  const clean = (Array.isArray(list) ? list : []).filter((m) => m && m.id && m.icon);
  SCENE_MOODS.length = 0;
  SCENE_MOODS.push(...BASE_MOODS, ...clean.map((m) => ({ ...m, label: m.label || "", custom: true })));
}

// One-off moods live on the scene itself (moodIcon, moodLabel, moodColor), so the user can tag a
// scene with an emoji without saving a new mood to the reusable list.
export function isOneOffMood(id) {
  return typeof id === "string" && id.startsWith("oneoff:");
}

// The mood for a scene: a built-in or saved mood when it matches, else the one-off data on the scene.
export function moodOnScene(scene) {
  if (!scene || !scene.mood) return null;
  const known = SCENE_MOODS.find((m) => m.id === scene.mood);
  if (known) return known;
  if (scene.moodIcon) {
    return {
      id: scene.mood,
      icon: scene.moodIcon,
      label: scene.moodLabel || "",
      color: scene.moodColor || "#FFD400",
      custom: true,
      oneOff: true,
    };
  }
  return null;
}

export async function loadCustomMoods() {
  const raw = await read(CUSTOM_MOODS_KEY);
  applyCustomMoods(parse(raw) || []);
}

export async function saveCustomMoods(list) {
  applyCustomMoods(list);
  const saved = SCENE_MOODS.filter((m) => m.custom).map(({ id, label, icon, color }) => ({ id, label, icon, color }));
  try { await storage.set(CUSTOM_MOODS_KEY, JSON.stringify(saved), false); } catch (e) { /* storage unavailable */ }
}

const parse = (s) => {
  try { return JSON.parse(s); } catch (e) { return null; }
};

async function read(key) {
  try {
    const r = await storage.get(key, false);
    return r ? r.value : null;
  } catch (e) {
    return null;
  }
}

export async function loadVault() {
  await loadCustomMoods();
  const [s, idx] = await Promise.all([read("sv:shows"), read("sv:index")]);
  const shows = parse(s) || [];
  const ids = parse(idx) || [];
  const raw = await Promise.all(ids.map((id) => read("sv:scene:" + id)));
  const scenes = raw.map(parse).filter(Boolean);
  return { shows, scenes };
}

export function useVaultData() {
  const [state, setState] = useState({ shows: [], scenes: [], ready: false });
  useEffect(() => {
    let alive = true;
    loadVault().then((d) => { if (alive) setState({ ...d, ready: true }); });
    return () => { alive = false; };
  }, []);
  return state;
}
