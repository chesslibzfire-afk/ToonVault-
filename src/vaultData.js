// Shared access to the Scene Vault's saved data (shows + scenes),
// used by Mood Hub, Bracket Battle, Episode Wheel, Recap and Profile.
import { useEffect, useState } from "react";
import { storage } from "./storage";

export const SCENE_MOODS = [
  { id: "adrenaline", label: "Adrenaline Rush", icon: "⚡" },
  { id: "cozy", label: "Cozy Comfort", icon: "☕" },
  { id: "nostalgic", label: "Nostalgic Melancholy", icon: "🌇" },
  { id: "goofy", label: "Goofy Chaos", icon: "🤪" },
  { id: "heartwarming", label: "Heartwarming", icon: "💛" },
];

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
