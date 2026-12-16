import { useEffect, useRef } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

// Android back button / back gesture.
//
// Every popup, sheet and full-screen viewer registers a "layer" while it is open. Pressing back
// closes the newest layer. With nothing open, back first returns to the Scene Vault tab, and only
// from there does it leave the app.
//
// Uses the native "App" plugin (package @capacitor/app). If it isn't installed, nothing breaks:
// back simply behaves the way it did before.

const layers = []; // newest last
let rootHandler = null;
let wired = false;

function wire() {
  if (wired) return;
  wired = true;
  try {
    if (!Capacitor.isNativePlatform()) return;
    const App = registerPlugin("App");
    const handle = App.addListener("backButton", () => {
      const top = layers[layers.length - 1];
      if (top) {
        top.close();
        return;
      }
      if (rootHandler && rootHandler()) return;
      App.exitApp().catch(() => {});
    });
    if (handle && handle.catch) handle.catch(() => { wired = false; });
  } catch (e) {
    /* plugin missing: keep the default behaviour */
  }
}

export function pushLayer(close) {
  wire();
  const layer = { close };
  layers.push(layer);
  return () => {
    const i = layers.indexOf(layer);
    if (i !== -1) layers.splice(i, 1);
  };
}

/** What back does when no popup is open. Return true if it handled the press. */
export function setRootBackHandler(fn) {
  wire();
  rootHandler = fn;
}

/** Call inside any popup (or with `open` for a conditional one): back closes it. */
export function useBackLayer(open, onClose) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    return pushLayer(() => ref.current && ref.current());
  }, [open]);
}
