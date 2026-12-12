// The store of the panel arrangement: read once from the preferences (the settings file of the desktop program), changed by the work area
// (dragging, the divider, the menu "Andocken an …") and reset only by the settings dialog. A change can be shown first and stored later
// (`persist: false` while a divider or a resize handle moves; `commit` on release), so the settings file is not written on every pointer move.
// A stored text that is not a valid arrangement of this version is ignored: the window starts with the default arrangement.
import { useSyncExternalStore } from "react";
import { PANEL_LAYOUT_KEY } from "../../../prefs/setting-keys.ts";
import type { Preferences } from "../../../prefs/preferences.ts";
import { defaultPanelLayout, formatPanelLayout, parsePanelLayout, type PanelLayout } from "./panel-layout.ts";

/** The preferences key of the arrangement (prefs/setting-keys.ts). */
export const panelLayoutPreferenceKey = PANEL_LAYOUT_KEY;

export interface PanelLayoutStore {
  getState: () => PanelLayout;
  subscribe: (listener: () => void) => () => void;
  /** Applies a change; `persist: false` shows it without storing it yet (call commit when the gesture ends). */
  update: (change: (layout: PanelLayout) => PanelLayout, options?: { persist?: boolean }) => void;
  /** Stores the shown arrangement (after a gesture that changed it with `persist: false`). */
  commit: () => void;
  /** Back to the default arrangement; the stored value is removed. */
  reset: () => void;
}

export function createPanelLayoutStore(preferences: Pick<Preferences, "get" | "set" | "remove">): PanelLayoutStore {
  let state: PanelLayout = parsePanelLayout(preferences.get(panelLayoutPreferenceKey)) ?? defaultPanelLayout();
  let stored = formatPanelLayout(state);
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  const persist = () => {
    const text = formatPanelLayout(state);
    if (text === stored) return;
    stored = text;
    preferences.set(panelLayoutPreferenceKey, text);
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(change, options) {
      const next = change(state);
      if (next !== state) {
        state = next;
        emit();
      }
      if (options?.persist !== false) persist();
    },
    commit: persist,
    reset() {
      state = defaultPanelLayout();
      stored = formatPanelLayout(state);
      preferences.remove(panelLayoutPreferenceKey);
      emit();
    },
  };
}

export function usePanelLayout(store: PanelLayoutStore): PanelLayout {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
