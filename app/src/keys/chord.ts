// Key chords: the one way the program names a key press ("E", "Shift+F", "Ctrl+Shift+S", "["), reads it from a key event and checks a stored one.
// Kept free of imports, because the settings rule of the key map (keymap-schema.ts) is part of the preload bundle and the main process.
//
// Which key a press is (decided 2026-12-11 for the key map, roadmap 1.3):
// - Letters count by the character the key types, not by its place on the keyboard (event.key, not event.code). The key map shows a key the way it
//   is printed on the key cap, and on a German keyboard Z and Y are swapped against the US one: "Ctrl+Z" has to be the key with Z on it, and so has a
//   command letter. Only when the layout types no Latin letter (Cyrillic, Greek) does the place of the key decide (KeyE is E), so the commands still
//   work there.
// - Digits count by their place (Digit1, Numpad1): a French keyboard types & on the unshifted digit row, and the saved views have always used the place.
// - Space, Esc, Enter, the arrows and the other named keys by their name; punctuation by the character it types, also one typed with AltGr
//   (German [ and ] are AltGr + 8 and AltGr + 9; Chromium reports AltGr as Ctrl + Alt, which then does not count as a modifier).
// - Meta (Command on a Mac) counts as Ctrl. Alt is reported as a modifier of its own so a recording can refuse it (left Alt + drag orbits, the right
//   Alt key is the see-through key); no command has a chord with Alt.
//
// A chord text is the modifiers in a fixed order (Ctrl, Shift, Alt), then the key, joined with "+": "Ctrl+Shift+S". The key itself may be "+".

export type ChordModifier = "Ctrl" | "Shift" | "Alt";
const MODIFIER_ORDER: readonly ChordModifier[] = ["Ctrl", "Shift", "Alt"];

/** Keys with a name of their own (the name is the chord's key part). */
export const NAMED_KEYS = [
  "Space",
  "Escape",
  "Enter",
  "Tab",
  "Delete",
  "Backspace",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
] as const;
const NAMED = new Set<string>(NAMED_KEYS);

/** Punctuation keys a chord may name by their character (the keys of a German and a US keyboard that type one without a dead key). */
const PUNCTUATION = new Set(["[", "]", "\\", ";", "'", ",", ".", "/", "`", "=", "-", "#", "+", "<", ">", "*", "ß"]);

const FUNCTION_KEY = /^F(?:[1-9]|1[0-2])$/;
const LETTER = /^[A-ZÄÖÜ]$/;
const DIGIT = /^[0-9]$/;

/** Whether a text is the key part of a chord. */
export function isChordKey(key: string): boolean {
  return LETTER.test(key) || DIGIT.test(key) || FUNCTION_KEY.test(key) || NAMED.has(key) || PUNCTUATION.has(key);
}

export interface ChordParts {
  modifiers: ChordModifier[];
  key: string;
}

/** The parts of a chord text, or null when it is none (unknown key, modifiers out of order or twice). */
export function parseChord(text: string): ChordParts | null {
  if (typeof text !== "string" || text.length === 0 || text.length > 24) return null;
  const modifiers: ChordModifier[] = [];
  let rest = text;
  for (const modifier of MODIFIER_ORDER) {
    // "Ctrl++" is Ctrl with the key "+": a modifier needs something after its "+".
    if (rest.startsWith(`${modifier}+`) && rest.length > modifier.length + 1) {
      modifiers.push(modifier);
      rest = rest.slice(modifier.length + 1);
    }
  }
  return isChordKey(rest) ? { modifiers, key: rest } : null;
}

export const isChordText = (text: unknown): text is string => typeof text === "string" && parseChord(text) !== null;

export function formatChord(parts: ChordParts): string {
  return [...MODIFIER_ORDER.filter((m) => parts.modifiers.includes(m)), parts.key].join("+");
}

/** The part of a keyboard event a chord is read from (a DOM KeyboardEvent fits; tests pass plain objects). */
export interface KeyInput {
  key: string;
  code?: string | undefined;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** What a key press is: a chord, a modifier alone (Shift, Ctrl, Alt, AltGr, Meta, Caps Lock), or a key no chord can name (a dead key, a character of a layout we do not name). */
export type ChordRead = { kind: "chord"; chord: string; parts: ChordParts } | { kind: "modifier" } | { kind: "unsupported" };

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "OS", "Super", "Hyper", "Fn", "FnLock", "CapsLock", "NumLock", "ScrollLock"]);
const DIGIT_CODE = /^(?:Digit|Numpad)([0-9])$/;
const LETTER_CODE = /^Key([A-Z])$/;

/** The key part of a key press before the modifiers are looked at, or null when no chord can name it. */
function keyOf(input: KeyInput, altGrTyped: boolean): string | null {
  const key = input.key;
  const code = input.code ?? "";
  if (altGrTyped) return key;
  const digit = DIGIT_CODE.exec(code);
  if (digit) return digit[1]!;
  if (key === " " || code === "Space") return "Space";
  if (key === "Esc") return "Escape";
  if (NAMED.has(key)) return key;
  if (FUNCTION_KEY.test(key)) return key;
  if (key.length !== 1) return null;
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  if (/^[äöü]$/i.test(key)) return key.toLocaleUpperCase("de");
  if (PUNCTUATION.has(key)) return key;
  // A letter of another script (a Cyrillic or Greek layout): the place of the key names it.
  const place = LETTER_CODE.exec(code);
  if (place && /\p{L}/u.test(key)) return place[1]!;
  return null;
}

/** Reads a key press as a chord (see the rules at the top of this file). */
export function readChord(input: KeyInput): ChordRead {
  if (MODIFIER_KEYS.has(input.key)) return { kind: "modifier" };
  // A punctuation character typed with AltGr (Chromium reports Ctrl and Alt together): the character is the key, without modifiers.
  const altGrTyped = input.ctrlKey && input.altKey && input.key.length === 1 && PUNCTUATION.has(input.key);
  const key = keyOf(input, altGrTyped);
  if (key === null) return { kind: "unsupported" };
  const modifiers: ChordModifier[] = [];
  if (!altGrTyped) {
    if (input.ctrlKey || input.metaKey) modifiers.push("Ctrl");
    if (input.shiftKey) modifiers.push("Shift");
    if (input.altKey) modifiers.push("Alt");
  }
  const parts = { modifiers, key };
  return { kind: "chord", chord: formatChord(parts), parts };
}

/** The chord of a key press, or null for a modifier alone or a key no chord names. */
export function chordOf(input: KeyInput): string | null {
  const read = readChord(input);
  return read.kind === "chord" ? read.chord : null;
}
