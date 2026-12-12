// The rule of the stored "recently used" list of the command search: a short text of at most MAX_RECENTS ids, newest first, separated by
// commas. Kept free of imports, because the preload bundle and the main process include it through prefs/setting-keys.ts (the main process
// checks every stored value again). The list is local to this program: it holds ids only, never a count, a time or anything about the
// document, and it is never sent anywhere.

/** The key of the list in the settings file (prefs/setting-keys.ts). */
export const COMMAND_RECENTS_KEY = "search.recents";

/** How many commands the list remembers. */
export const MAX_RECENTS = 10;

/** One id: letters, digits and a few separators, starting with a letter ("tool:extrude", "menu:saveAs", "setting:wheelZoom"). */
const ID = /^[a-z][A-Za-z0-9:._-]{0,47}$/;

/** The longest stored text: MAX_RECENTS ids of the longest length with their separators. */
export const MAX_RECENTS_LENGTH = MAX_RECENTS * 48 + (MAX_RECENTS - 1);

export const isRecentId = (id: unknown): id is string => typeof id === "string" && ID.test(id);

/** The ids of a stored text, newest first. Anything that is not a valid list gives the empty list (a damaged value is ignored, never repaired). */
export function parseRecents(text: string | undefined): string[] {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_RECENTS_LENGTH) return [];
  const ids = text.split(",");
  if (ids.length > MAX_RECENTS || !ids.every(isRecentId) || new Set(ids).size !== ids.length) return [];
  return ids;
}

/** Whether the text is a valid stored list (the rule the settings file applies to the key). */
export const isRecentsText = (text: string): boolean => text.length <= MAX_RECENTS_LENGTH && text.split(",").length <= MAX_RECENTS && parseRecents(text).length > 0;

export const formatRecents = (ids: readonly string[]): string => ids.join(",");

/** The list after the command with this id was used: it stands first, an earlier place is dropped, the list stays within MAX_RECENTS. */
export function noteRecent(list: readonly string[], id: string): string[] {
  return [id, ...list.filter((other) => other !== id)].slice(0, MAX_RECENTS);
}
