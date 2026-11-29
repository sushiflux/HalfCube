// The running app's settings store and its React hook.
import { useSyncExternalStore } from "react";
import type { DisplayAccuracySource } from "../model/display-accuracy.ts";
import { preferences } from "./preferences.ts";
import { createSettingsStore, type SettingsStore, type UiSettings } from "./settings.ts";

export const settingsStore: SettingsStore = createSettingsStore(preferences);

export function useSettings(): UiSettings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getState, settingsStore.getState);
}

/** The display accuracy of the settings as the model reads it (HalfCubeModelOptions.displayAccuracy). */
export const displayAccuracySource: DisplayAccuracySource = {
  get: () => settingsStore.getState().displayAccuracy,
  subscribe: (listener) => settingsStore.subscribe(listener),
};
