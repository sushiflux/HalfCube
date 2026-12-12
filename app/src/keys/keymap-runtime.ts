// The running app's key map: the store on the app's preferences, the lookups every key handler uses, and the React hook of the settings page and of
// everything that shows a key (toolbar tooltips, the ring menu, the command search, the selection bar). Every single-key command starter asks here
// which command a key press is; nothing else in the program decides a command key.
import { useSyncExternalStore } from "react";
import { i18n } from "../i18n/runtime.ts";
import type { Language } from "../i18n/types.ts";
import { preferences } from "../prefs/preferences.ts";
import { chordOf, type KeyInput } from "./chord.ts";
import { chordLabel } from "./chord-label.ts";
import { keyCommands } from "./key-commands.ts";
import { bindingsOf, type ActiveScope, type KeymapState } from "./keymap.ts";
import { createKeymapStore, type KeymapStore } from "./keymap-store.ts";

export const keymapStore: KeymapStore = createKeymapStore(preferences);

/** Looks up commands and keys in one key map state (the running app's, or one a test passes). */
export interface KeyResolver {
  /** The command a key press starts where it is pressed, or null. */
  commandOf(input: KeyInput, where: ActiveScope): string | null;
  /** The chord a command has now ("" for none). */
  chordOf(id: string): string;
}

export function resolverOf(state: () => KeymapState): KeyResolver {
  // The chords of every command, worked out once per state (a state is replaced, never changed, so its identity says when to work them out again).
  let seen: KeymapState | null = null;
  let chords = new Map<string, string>();
  const current = (): Map<string, string> => {
    const now = state();
    if (now !== seen) {
      seen = now;
      chords = bindingsOf(now, keyCommands());
    }
    return chords;
  };
  return {
    commandOf(input, where) {
      const chord = chordOf(input);
      if (chord === null) return null;
      const map = current();
      // In list order, so the result is the same as commandAt's.
      for (const command of keyCommands()) {
        if ((command.scope === "global" || command.scope === where) && map.get(command.id) === chord) return command.id;
      }
      return null;
    },
    chordOf: (id) => current().get(id) ?? "",
  };
}

/** The running app's key map. */
export const keymap: KeyResolver = resolverOf(() => keymapStore.getState());

/** The key of a command as the interface shows it ("Umschalt+F"), or "" when it has none. */
export const keyLabelOf = (id: string, language: Language = i18n.getState().language): string => chordLabel(keymap.chordOf(id), language);

const subscribeKeymap = (listener: () => void) => keymapStore.subscribe(listener);
const keymapState = () => keymapStore.getState();

/** The key map state; re-renders when it changes. */
export function useKeymap(): KeymapState {
  return useSyncExternalStore(subscribeKeymap, keymapState, keymapState);
}
