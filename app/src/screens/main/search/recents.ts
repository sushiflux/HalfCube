// The list of recently used commands of the command search, kept in the program's settings (the settings file of the desktop program, key
// "search.recents", prefs/setting-keys.ts): at most MAX_RECENTS ids, newest first, local to this installation. Nothing else is remembered: no count, no
// time, no document, and nothing is sent anywhere or learned from the list (the design-around of E139, research E.3).
import type { Preferences } from "../../../prefs/preferences.ts";
import { COMMAND_RECENTS_KEY, formatRecents, noteRecent, parseRecents } from "./recents-schema.ts";

export interface Recents {
  /** The ids, newest first. */
  get: () => readonly string[];
  /** The command with this id was used: it moves to the front and the list is stored. */
  note: (id: string) => void;
}

export function createRecents(preferences: Pick<Preferences, "get" | "set">): Recents {
  // Read once when the program starts: a stored text that is not a valid list is ignored (the search starts without recent commands).
  let list: readonly string[] = parseRecents(preferences.get(COMMAND_RECENTS_KEY));
  return {
    get: () => list,
    note(id) {
      list = noteRecent(list, id);
      preferences.set(COMMAND_RECENTS_KEY, formatRecents(list));
    },
  };
}
