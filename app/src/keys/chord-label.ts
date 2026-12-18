// How a chord is shown: in the words of the keyboard of the language ("Strg+Umschalt+S", "Ctrl+Shift+S"), as one text for tooltips and lists and as
// parts for the key caps of the settings page.
import { makeState, type Translate } from "../i18n/core.ts";
import type { Language } from "../i18n/types.ts";
import { parseChord } from "./chord.ts";

/** The keys that carry a word (main.keyNames.*, the words printed on the keyboard of the language); an arrow key shows its arrow everywhere. */
const NAMED = ["Ctrl", "Shift", "Alt", "Space", "Escape", "Enter", "Tab", "Delete", "Backspace", "Insert", "Home", "End", "PageUp", "PageDown"] as const;
type NamedKey = (typeof NAMED)[number];
const ARROWS: Readonly<Record<string, string>> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };

const isNamed = (key: string): key is NamedKey => (NAMED as readonly string[]).includes(key);

/** One key as it is printed: "Umschalt", "↑", "S". */
export const keyWord = (key: string, language: Language): string => (isNamed(key) ? makeState(language).t(`main.keyNames.${key}`) : (ARROWS[key] ?? key));

/** The parts of a chord as they are printed on the keys: ["Strg", "Umschalt", "S"]. An unknown text is shown as it is. */
export function chordParts(chord: string, language: Language): string[] {
  const parts = parseChord(chord);
  if (!parts) return chord === "" ? [] : [chord];
  return [...parts.modifiers, parts.key].map((part) => keyWord(part, language));
}

/** The chord as one text: "Strg+Umschalt+S"; "" for no key. */
export const chordLabel = (chord: string, language: Language): string => chordParts(chord, language).join("+");

/** A tooltip with a key at its end ("Bohrung: … · Taste H"); unchanged when there is no key. */
export const tipWithKey = (t: Translate, tip: string, key: string): string => (key === "" ? tip : `${tip} · ${t("main.keys.tipKey", { key })}`);
