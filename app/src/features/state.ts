// Whether the feature overview "Was kann HalfCube?" is open and on which area. The state lives in the address (`?features=view`), so a
// reload (F5) keeps the dialog and its area. One store for the whole window: the welcome screen and "About HalfCube" only call `open`,
// and the one dialog in the app shell reads it. The text typed in the search is not remembered.
import { useSyncExternalStore } from "react";
import { patchUrl, readUrlState, type UrlPatch, type UrlState } from "../screens/main/url-state.ts";
import { features, isFeatureAreaId, type FeatureAreaId } from "./data.ts";

export interface FeaturesState {
  area: FeatureAreaId;
}

const firstArea: FeatureAreaId = features.areas[0]?.id ?? "sketch";

/** The state an address stands for; null when the dialog is closed. An unknown area id opens the first area. */
export function featuresFromUrl(state: UrlState): FeaturesState | null {
  if (state.features === undefined) return null;
  return { area: isFeatureAreaId(state.features) ? state.features : firstArea };
}

export function featuresToPatch(state: FeaturesState | null): UrlPatch {
  return { features: state === null ? null : state.area };
}

type Listener = () => void;

export interface FeaturesStore {
  get: () => FeaturesState | null;
  /** The last state that was open: the dialog keeps showing it while it fades out. */
  lastOpen: () => FeaturesState;
  subscribe: (listener: Listener) => () => void;
  open: (area?: FeatureAreaId) => void;
  setArea: (area: FeatureAreaId) => void;
  close: () => void;
}

export function createFeaturesStore(initial: FeaturesState | null, persist: (state: FeaturesState | null) => void = () => undefined): FeaturesStore {
  let state = initial;
  let last: FeaturesState = initial ?? { area: firstArea };
  const listeners = new Set<Listener>();
  const set = (next: FeaturesState | null) => {
    if (next?.area === state?.area) return;
    state = next;
    if (next) last = next;
    persist(next);
    for (const l of [...listeners]) l();
  };
  return {
    get: () => state,
    lastOpen: () => last,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: (area = firstArea) => set({ area }),
    setArea: (area) => {
      if (state !== null) set({ area });
    },
    close: () => set(null),
  };
}

export const featuresStore: FeaturesStore = createFeaturesStore(featuresFromUrl(readUrlState()), (state) => patchUrl(featuresToPatch(state)));

export function useFeatures(): FeaturesState | null {
  return useSyncExternalStore(featuresStore.subscribe, featuresStore.get, featuresStore.get);
}
