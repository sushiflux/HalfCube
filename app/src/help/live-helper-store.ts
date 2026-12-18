// The state of the live helper of this window: whether the intro is open and at which step, the run of hints that is open and at which hint, what has been seen, and the
// two requests that come from outside (the intro asked for by the welcome screen or the settings, the hints asked for by the question mark). One store for the window:
// the title bar's question mark, the welcome screen and the settings call it, the one host in the main window reads it and carries it out (LiveHelperHost.tsx).
//
// "Seen" is kept in the program's preferences (the settings file; in memory for the running session when the file refuses), as a list of names. The intro and the hints of a
// view count as seen the moment they are shown, so a helper that is closed by the window closing, an error or a reload never comes back by itself.
import { useSyncExternalStore } from "react";
import type { Preferences } from "../prefs/preferences.ts";
import { HELP_SEEN_KEY } from "../prefs/setting-keys.ts";
import { formatSeen, INTRO_STEPS, parseSeen, type HintId, type HintView, type SeenId } from "./live-helper-model.ts";

export interface HintRun {
  view: HintView;
  /** The hint that is shown. */
  current: HintId;
  /** The run started by itself (the first visit of a view), not by the question mark. */
  auto: boolean;
}

export interface HelperState {
  /** The step of the intro that is shown (from 0), or null when the intro is closed. */
  intro: number | null;
  hints: HintRun | null;
  seen: ReadonlySet<SeenId>;
  /** The intro was asked for and has not opened yet. */
  introRequested: boolean;
  /** Counts the requests of the question mark; the host starts the hints of the view when it changes. */
  hintsRequests: number;
}

type Listener = () => void;

export interface HelperStore {
  get: () => HelperState;
  subscribe: (listener: Listener) => () => void;
  /** The intro opens at its first step (when the gate allows). Used by the welcome screen's tour and by the restart. */
  requestIntro: () => void;
  /** The question mark: the hints of the current view are shown again. */
  requestHints: () => void;
  /** The intro opens now, at the first step; it and the main window's hints count as seen. */
  openIntro: () => void;
  introTo: (step: number) => void;
  closeIntro: () => void;
  /** A run of hints starts at its first hint; the view counts as seen. */
  startHints: (view: HintView, first: HintId, auto: boolean) => void;
  setHint: (id: HintId) => void;
  endHints: () => void;
  /** The restart of the settings: nothing is seen any more and the intro is asked for. */
  restartAll: () => void;
}

export function createHelperStore(preferences: Pick<Preferences, "get" | "set" | "remove">): HelperStore {
  let state: HelperState = { intro: null, hints: null, seen: parseSeen(preferences.get(HELP_SEEN_KEY)), introRequested: false, hintsRequests: 0 };
  const listeners = new Set<Listener>();
  const set = (next: HelperState) => {
    state = next;
    for (const l of [...listeners]) l();
  };
  /** Marks items as seen and remembers it. */
  const see = (...ids: SeenId[]): ReadonlySet<SeenId> => {
    const seen = new Set(state.seen);
    for (const id of ids) seen.add(id);
    const text = formatSeen(seen);
    if (text === "") preferences.remove(HELP_SEEN_KEY);
    else preferences.set(HELP_SEEN_KEY, text);
    return seen;
  };
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    requestIntro() {
      if (state.intro === null) set({ ...state, introRequested: true });
    },
    requestHints() {
      set({ ...state, hintsRequests: state.hintsRequests + 1 });
    },
    openIntro() {
      // The hints of the main window are offered at the end of the intro and never start by themselves, so they count as seen with it.
      set({ ...state, intro: 0, introRequested: false, seen: see("intro", "main") });
    },
    introTo(step) {
      if (state.intro === null) return;
      set({ ...state, intro: Math.max(0, Math.min(INTRO_STEPS - 1, step)) });
    },
    closeIntro() {
      if (state.intro === null) return;
      set({ ...state, intro: null });
    },
    startHints(view, first, auto) {
      set({ ...state, hints: { view, current: first, auto }, seen: see(view) });
    },
    setHint(id) {
      if (!state.hints || state.hints.current === id) return;
      set({ ...state, hints: { ...state.hints, current: id } });
    },
    endHints() {
      if (!state.hints) return;
      set({ ...state, hints: null });
    },
    restartAll() {
      preferences.remove(HELP_SEEN_KEY);
      set({ ...state, seen: new Set(), introRequested: true });
    },
  };
}

export function useHelperState(store: HelperStore): HelperState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
