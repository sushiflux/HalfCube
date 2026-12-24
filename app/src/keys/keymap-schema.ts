// The stored form of the key map (settings page "Tastatur") and the keys no command may take. Kept free of imports except chord.ts
// (itself import-free), because the preload bundle and the main process include it through prefs/setting-keys.ts: the main process checks every
// stored value again.
//
// Two settings: "keys.preset" (the preset: "standard" or "fusion") and "keys.overrides" (the user's own changes on top of the preset, a JSON object
// from command id to chord, "" for "no key"). The own changes stay when the preset changes. Everything stays in the local settings file; nothing
// is sent anywhere, and no key table is fetched from a server (a fixed rule of the key map).
import { isChordText, parseChord } from "./chord.ts";

export const KEY_PRESET_KEY = "keys.preset";
export const KEY_OVERRIDES_KEY = "keys.overrides";

export const KEY_PRESETS = ["standard", "fusion"] as const;
export type KeyPresetId = (typeof KEY_PRESETS)[number];
export const DEFAULT_KEY_PRESET: KeyPresetId = "standard";

export const isKeyPresetId = (value: unknown): value is KeyPresetId => typeof value === "string" && (KEY_PRESETS as readonly string[]).includes(value);

/** A command id of the key map: "body:extrude", "sketch:line", "select:nextTool", "search:open". */
const COMMAND_ID = /^(?:body|sketch|select|search|animation):[A-Za-z][A-Za-z0-9]{0,47}$/;
export const isKeyCommandId = (value: unknown): value is string => typeof value === "string" && COMMAND_ID.test(value);

/** Most own changes one stored text may hold (far more commands than the program has). */
export const MAX_KEY_OVERRIDES = 300;
/** The longest stored text: MAX_KEY_OVERRIDES entries of the longest id and chord with their JSON punctuation. */
export const MAX_KEY_OVERRIDES_LENGTH = MAX_KEY_OVERRIDES * (2 + 55 + 3 + 24 + 2 + 1) + 2;

/** Why a key cannot be given to a command ("mouse": it is held for the mouse view, see keymap.ts). Each has its sentence on the settings page (main.keys.reserved.*). */
export type ReservedKey = "space" | "digits" | "ctrlDigits" | "ctrl" | "escape" | "enter" | "tab" | "delete" | "rename" | "alt" | "mouse";

/**
 * The fixed Ctrl shortcuts (Datei menu, undo and redo, copy and paste). They stay fixed (confirmed 2026-12-12: the digits and the Ctrl
 * shortcuts stay fixed), so nobody can move them away by accident; other Ctrl combinations can be given to commands.
 */
export const FIXED_CHORD = {
  new: "Ctrl+N",
  open: "Ctrl+O",
  save: "Ctrl+S",
  saveAs: "Ctrl+Shift+S",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  redoAlt: "Ctrl+Shift+Z",
  copy: "Ctrl+C",
  paste: "Ctrl+V",
  group: "Ctrl+G",
} as const;
export const FIXED_CTRL_CHORDS: readonly string[] = Object.values(FIXED_CHORD);

/**
 * Whether a chord is one of the fixed keys, and which: the Space bar is "Letzte Aktion wiederholen" and nothing else; the digits and Ctrl + digit
 * are the saved views; the fixed Ctrl shortcuts; Esc, Enter, Tab, Delete and Backspace, F2 have their meaning everywhere; any chord with Alt
 * belongs to the mouse view and the see-through key (left Alt + drag orbits, AltGr held is the see-through look). Null: a command may take it.
 */
export function reservedOf(chord: string): ReservedKey | null {
  const parts = parseChord(chord);
  if (!parts) return null;
  const { modifiers, key } = parts;
  if (modifiers.includes("Alt")) return "alt";
  if (key === "Space") return "space";
  if (/^[0-9]$/.test(key)) {
    if (modifiers.length === 0) return "digits";
    if (modifiers.length === 1 && modifiers[0] === "Ctrl") return "ctrlDigits";
  }
  if (FIXED_CTRL_CHORDS.includes(chord)) return "ctrl";
  if (key === "Escape") return "escape";
  if (key === "Enter") return "enter";
  if (key === "Tab") return "tab";
  if (key === "Delete" || key === "Backspace") return "delete";
  if (key === "F2") return "rename";
  return null;
}

export type KeyOverrides = Readonly<Record<string, string>>;

/**
 * The own changes of a stored text, or null when it is not a valid text: a JSON object (no array), at most MAX_KEY_OVERRIDES entries, each id a
 * command id, each value "" or a chord. A damaged text is ignored as a whole, never repaired. The one thing that is not damage: a chord that is a fixed key
 * now (a key that was free when it was stored and has become fixed since, like Ctrl+G): only that entry is left out, the other changes of the user stay.
 * Null when nothing is left.
 */
export function parseKeyOverrides(text: string | undefined): KeyOverrides | null {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_KEY_OVERRIDES_LENGTH) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0 || entries.length > MAX_KEY_OVERRIDES) return null;
  const out: Record<string, string> = {};
  for (const [id, value] of entries) {
    if (!isKeyCommandId(id) || typeof value !== "string") return null;
    if (value !== "" && !isChordText(value)) return null;
    if (value !== "" && reservedOf(value) !== null) continue;
    out[id] = value;
  }
  return Object.keys(out).length === 0 ? null : out;
}

/** Whether the text is a valid stored list of own changes (the rule the settings file applies to the key). */
export const isKeyOverridesText = (text: string): boolean => parseKeyOverrides(text) !== null;

/** The stored text of the own changes, or null when there are none (the key is then removed from the settings file). Sorted, so equal maps give equal texts. */
export function formatKeyOverrides(overrides: KeyOverrides): string | null {
  const ids = Object.keys(overrides).sort();
  if (ids.length === 0) return null;
  return JSON.stringify(Object.fromEntries(ids.map((id) => [id, overrides[id]!])));
}

/** Whether the text is a valid stored preset. */
export const isKeyPresetText = (text: string): boolean => isKeyPresetId(text);
