// How a chord is shown: the words of a German or an English keyboard ("Strg+Umschalt+S", "Ctrl+Shift+S"), as one text for tooltips and lists and as
// parts for the key caps of the settings page.
import type { Translate } from "../i18n/core.ts";
import type { Language } from "../i18n/types.ts";
import { parseChord } from "./chord.ts";

const WORDS: Readonly<Record<Language, Readonly<Record<string, string>>>> = {
  de: {
    Ctrl: "Strg",
    Shift: "Umschalt",
    Alt: "Alt",
    Space: "Leertaste",
    Escape: "Esc",
    Enter: "Enter",
    Tab: "Tab",
    Delete: "Entf",
    Backspace: "Rücktaste",
    Insert: "Einfg",
    Home: "Pos1",
    End: "Ende",
    PageUp: "Bild auf",
    PageDown: "Bild ab",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
  },
  en: {
    Ctrl: "Ctrl",
    Shift: "Shift",
    Alt: "Alt",
    Space: "Space",
    Escape: "Esc",
    Enter: "Enter",
    Tab: "Tab",
    Delete: "Del",
    Backspace: "Backspace",
    Insert: "Ins",
    Home: "Home",
    End: "End",
    PageUp: "PgUp",
    PageDown: "PgDn",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
  },
};

/** The parts of a chord as they are printed on the keys: ["Strg", "Umschalt", "S"]. An unknown text is shown as it is. */
export function chordParts(chord: string, language: Language): string[] {
  const parts = parseChord(chord);
  if (!parts) return chord === "" ? [] : [chord];
  const words = WORDS[language];
  return [...parts.modifiers, parts.key].map((part) => words[part] ?? part);
}

/** The chord as one text: "Strg+Umschalt+S"; "" for no key. */
export const chordLabel = (chord: string, language: Language): string => chordParts(chord, language).join("+");

/** A tooltip with a key at its end ("Bohrung: … · Taste H"); unchanged when there is no key. */
export const tipWithKey = (t: Translate, tip: string, key: string): string => (key === "" ? tip : `${tip} · ${t("main.keys.tipKey", { key })}`);
