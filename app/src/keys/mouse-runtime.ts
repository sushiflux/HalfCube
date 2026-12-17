// The user's mouse bindings in the running app: read from the settings store and kept in step with it. The keys that are held for the mouse view go to the
// key map, so every place that shows or looks up a command key knows that they start no command now.
import { useSyncExternalStore } from "react";
import { settingsStore } from "../prefs/settings-runtime.ts";
import type { UiSettings } from "../prefs/settings.ts";
import { keymapStore } from "./keymap-runtime.ts";
import { formatMouseBinding, heldCommandKeys, mouseBindingsOf, type MouseBindings } from "./mouse-binding.ts";
import { getMouseBindings, setMouseBindings, subscribeMouseBindings } from "./mouse-input.ts";

/** The settings that hold these bindings. */
export const mouseSettingsOf = (b: MouseBindings): Pick<UiSettings, "mouseOrbit" | "mousePan" | "mouseRing"> => ({
  mouseOrbit: formatMouseBinding(b.orbit),
  mousePan: formatMouseBinding(b.pan),
  mouseRing: formatMouseBinding(b.ring),
});

let seen = "";
function follow(): void {
  const s = settingsStore.getState();
  const key = `${s.mouseOrbit} ${s.mousePan} ${s.mouseRing}`;
  if (key === seen) return;
  seen = key;
  const bindings = mouseBindingsOf({ orbit: s.mouseOrbit, pan: s.mousePan, ring: s.mouseRing });
  setMouseBindings(bindings);
  keymapStore.setMouseKeys(heldCommandKeys(bindings));
}
follow();
settingsStore.subscribe(follow);

/** Stores the bindings; everything follows at once. */
export const saveMouseBindings = (bindings: MouseBindings): void => settingsStore.setMany(mouseSettingsOf(bindings));

export const useMouseBindings = (): MouseBindings => useSyncExternalStore(subscribeMouseBindings, getMouseBindings, getMouseBindings);
