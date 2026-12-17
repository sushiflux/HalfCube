// The store of the key map: the preset and the user's own changes, read from the settings file at the start and written back at once after every
// change (changes come one at a time from the settings page, so there is nothing to wait for). Every listener hears a change at once: the key
// handlers, the toolbar tooltips, the ring menu and the command search show the new key straight away.
import type { Preferences } from "../prefs/preferences.ts";
import type { KeymapState } from "./keymap.ts";
import { DEFAULT_KEY_PRESET, formatKeyOverrides, isKeyPresetId, KEY_OVERRIDES_KEY, KEY_PRESET_KEY, parseKeyOverrides } from "./keymap-schema.ts";

export interface KeymapStore {
  getState(): KeymapState;
  subscribe(listener: () => void): () => void;
  /** Replaces the whole state (the page computes it with the functions of keymap.ts) and stores what changed. */
  set(next: KeymapState): void;
  /** The keys that are held for the mouse view now (mouse-runtime.ts); they start no command while they are. */
  setMouseKeys(keys: readonly string[]): void;
}

export function createKeymapStore(preferences: Pick<Preferences, "get" | "set" | "remove">): KeymapStore {
  // A stored value that is not valid is ignored as a whole: the program starts with the preset's keys and no own changes.
  const storedPreset = preferences.get(KEY_PRESET_KEY);
  let state: KeymapState = {
    preset: isKeyPresetId(storedPreset) ? storedPreset : DEFAULT_KEY_PRESET,
    overrides: parseKeyOverrides(preferences.get(KEY_OVERRIDES_KEY)) ?? {},
  };
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      if (next === state) return;
      const before = state;
      state = { preset: next.preset, overrides: { ...next.overrides }, ...(before.mouse ? { mouse: before.mouse } : {}) };
      if (before.preset !== state.preset) preferences.set(KEY_PRESET_KEY, state.preset);
      const text = formatKeyOverrides(state.overrides);
      if (text !== formatKeyOverrides(before.overrides)) {
        if (text === null) preferences.remove(KEY_OVERRIDES_KEY);
        else preferences.set(KEY_OVERRIDES_KEY, text);
      }
      emit();
    },
    setMouseKeys(keys) {
      if ((state.mouse ?? []).join(" ") === keys.join(" ")) return;
      const { mouse: _old, ...rest } = state;
      state = keys.length > 0 ? { ...rest, mouse: [...keys] } : rest;
      emit();
    },
  };
}
