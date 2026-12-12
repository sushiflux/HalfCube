// The command search (roadmap 1.3, decision E139, mockup 43 variants 1 and 3): what it finds, in which order, how the typed text is matched and
// marked, where the list opens and which key event opens it. Pure functions (no React, no DOM), tested in Node; the window part is in
// use-command-search.tsx and CommandSearch.tsx.
//
// One query only (the design-around of E139, research E.3): the list is the result of the one text the user typed. Whether a command can be used
// now only greys its row and gives the reason; it never leaves a row out, never moves it, and no second query is made from the state of the
// program and merged into the list. The order depends on the text and on the user's own recent use (a short local list, no counts, no model).
import type { GlyphName } from "../../../ui/glyph-data.ts";
import { SEARCH_COMMAND } from "../../../keys/key-commands.ts";
import { keymap, type KeyResolver } from "../../../keys/keymap-runtime.ts";

export interface Point {
  x: number;
  y: number;
}

/** Where an entry belongs: a tool of the toolbar (a command), an entry of a menu, a setting of the settings dialog. */
export type SearchKind = "tool" | "menu" | "setting";

/** The order of the groups in the list. */
export const KIND_ORDER: readonly SearchKind[] = ["tool", "menu", "setting"];

/** One thing the search can find, as it is shown. Built from the window's state by search-catalog.ts. */
export interface SearchEntry {
  /** Stable between runs (the recent list stores it): "tool:extrude", "menu:saveAs", "setting:wheelZoom". */
  id: string;
  kind: SearchKind;
  glyph: GlyphName;
  /** The name in the interface language: the words the text is matched against. */
  name: string;
  /**
   * More words the entry is found by when its name does not match (the line types of the settings page "Linien": "Körperkanten" is found by "Kante").
   * Matched like the name; a hit by these words marks nothing in the name and stands after the hits by name.
   */
  alias?: string | undefined;
  /** Where it is: "Körper › Ändern", "Datei", "Einstellungen › Navigation". */
  where: string;
  /** The key that does the same (shown at the right), absent when there is none. */
  keys?: string | undefined;
  /** Why it cannot be used now (the interface's sentence for the registry's reason); null: it can. */
  unavailable: string | null;
  /** Does it. `at` is where the search stood (a command that opens a menu opens it there). Never called for an entry that is unavailable. */
  run: (at: Point) => boolean | void;
}

// ---------------------------------------------------------------------------------------------------------------------
// Matching

/** One letter folded for comparing: lower case, without an accent. Always one character, so a position in the folded text is a position in the original. */
function fold(ch: string): string {
  return ch.normalize("NFD").charAt(0).toLowerCase().charAt(0);
}

const foldText = (text: string): string => Array.from(text, fold).join("");

const WORD = /[\p{L}\p{N}]+/gu;

interface Word {
  start: number;
  folded: string;
}

function wordsOf(name: string): Word[] {
  const out: Word[] = [];
  for (const m of name.matchAll(WORD)) out.push({ start: m.index, folded: foldText(m[0]) });
  return out;
}

/** The typed text as the words it is made of, folded; empty for a text with no letter or digit. */
export function queryWords(query: string): string[] {
  return [...query.matchAll(WORD)].map((m) => foldText(m[0]));
}

export interface Match {
  /** The marked parts of the name, as [from, to) in the name, in order and without overlap. */
  spans: readonly [number, number][];
  /** The place of the first matched word in the name (0: the name starts with the text). Smaller is a closer match. */
  first: number;
}

/**
 * Whether the name matches the typed text. Every word of the text has to be the start of a word of the name, each of a different word, in any
 * order ("ma ver" finds "Materialien verwalten…"); capitals and accents do not matter. No text matches everything with nothing marked. Returns
 * null for no match.
 */
export function matchName(name: string, query: string): Match | null {
  const tokens = queryWords(query);
  if (tokens.length === 0) return query.trim() === "" ? { spans: [], first: 0 } : null;
  const words = wordsOf(name);
  const taken: number[] = new Array<number>(tokens.length).fill(-1);
  // Backtracking: a word of the text may be the start of several words of the name, and the first choice can leave a later word without one.
  const assign = (i: number, used: ReadonlySet<number>): boolean => {
    if (i === tokens.length) return true;
    for (let w = 0; w < words.length; w++) {
      if (used.has(w) || !words[w]!.folded.startsWith(tokens[i]!)) continue;
      taken[i] = w;
      if (assign(i + 1, new Set(used).add(w))) return true;
    }
    return false;
  };
  if (!assign(0, new Set())) return null;
  const pieces = tokens.map((token, i): [number, number] => [words[taken[i]!]!.start, words[taken[i]!]!.start + token.length]).sort((a, b) => a[0] - b[0]);
  const spans: [number, number][] = [];
  for (const piece of pieces) {
    const last = spans[spans.length - 1];
    if (last && piece[0] <= last[1]) last[1] = Math.max(last[1], piece[1]);
    else spans.push([piece[0], piece[1]]);
  }
  return { spans, first: Math.min(...taken) };
}

/** A hit by an entry's alias words: nothing marked, after every hit by name (see SearchEntry.alias). */
const ALIAS_FIRST = 1000;
function aliasMatch(alias: string | undefined, query: string): Match | null {
  if (alias === undefined || queryWords(query).length === 0) return null;
  return matchName(alias, query) ? { spans: [], first: ALIAS_FIRST } : null;
}

/** The name cut into parts, each marked or not (the marked ones are drawn bold and underlined). */
export function markParts(name: string, spans: readonly [number, number][]): { text: string; marked: boolean }[] {
  const parts: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const [from, to] of spans) {
    if (from > at) parts.push({ text: name.slice(at, from), marked: false });
    parts.push({ text: name.slice(from, to), marked: true });
    at = to;
  }
  if (at < name.length) parts.push({ text: name.slice(at), marked: false });
  return parts;
}

// ---------------------------------------------------------------------------------------------------------------------
// The list

export interface SearchHit {
  entry: SearchEntry;
  spans: readonly [number, number][];
  /** The entry is among the recently used commands. */
  recent: boolean;
}

export interface SearchGroup {
  /** "recent" for the list of an empty text, else the kind of the entries. */
  id: "recent" | SearchKind;
  hits: readonly SearchHit[];
}

/**
 * The list for a typed text: the entries that match it (all of them, usable or not), in groups (commands, menu, settings). In a group the recently
 * used entries stand first, newest first; then the closer matches (the text at the start of the name before the text at a later word), then the
 * order of the catalogue. An empty text shows the recently used entries only, as one group, newest first; ids that are no longer in the catalogue
 * are left out.
 */
export function searchList(entries: readonly SearchEntry[], query: string, recents: readonly string[]): SearchGroup[] {
  const recency = (id: string): number => {
    const k = recents.indexOf(id);
    return k < 0 ? Number.POSITIVE_INFINITY : k;
  };
  if (query.trim() === "") {
    const hits = recents.flatMap((id): SearchHit[] => {
      const entry = entries.find((candidate) => candidate.id === id);
      return entry ? [{ entry, spans: [], recent: true }] : [];
    });
    return hits.length > 0 ? [{ id: "recent", hits }] : [];
  }
  const found: { hit: SearchHit; first: number; rank: number; order: number }[] = [];
  entries.forEach((entry, order) => {
    const match = matchName(entry.name, query) ?? aliasMatch(entry.alias, query);
    if (match) found.push({ hit: { entry, spans: match.spans, recent: recents.includes(entry.id) }, first: match.first, rank: recency(entry.id), order });
  });
  const groups: SearchGroup[] = [];
  for (const kind of KIND_ORDER) {
    const hits = found
      .filter((f) => f.hit.entry.kind === kind)
      .sort((a, b) => a.rank - b.rank || a.first - b.first || a.order - b.order)
      .map((f) => f.hit);
    if (hits.length > 0) groups.push({ id: kind, hits });
  }
  return groups;
}

/** The hits of the groups in the order they are shown (the order the arrow keys walk). */
export const flatHits = (groups: readonly SearchGroup[]): SearchHit[] => groups.flatMap((group) => group.hits);

/** The place after an arrow key: it wraps round at both ends; -1 (nothing chosen) goes to the first or the last. */
export function stepSelection(current: number, count: number, key: "ArrowDown" | "ArrowUp"): number {
  if (count === 0) return -1;
  if (current < 0 || current >= count) return key === "ArrowDown" ? 0 : count - 1;
  return (current + (key === "ArrowDown" ? 1 : count - 1)) % count;
}

// ---------------------------------------------------------------------------------------------------------------------
// The key that opens it

export interface SearchKeyEvent {
  /** The character the key types and its place (keys/chord.ts decides which counts). */
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing?: boolean;
  defaultPrevented: boolean;
}

export interface SearchKeyContext {
  /** The key belongs to a text field, a select, an editable element, a dialog or an open menu (ui/typing-target.ts): typing has priority. */
  keysBelongToTarget: boolean;
  /** A modal dialog covers the window (the page behind is inert). */
  inert: boolean;
  /** A menu or a list of choices is open (its keys are its own). */
  menuOpen: boolean;
  /** The key map to read (the running app's when absent; tests pass their own). */
  keys?: KeyResolver;
}

/**
 * True when the key event opens the search: the key the key map gives "Befehl suchen" (S in both presets; it works in the 3D view and in a sketch).
 * The same rules as the digit keys and the key E: the chord must match exactly, so Ctrl, Alt (AltGr), Meta and Shift make it another shortcut; a key
 * that a text field, a dialog, an open menu or an earlier handler took, a key held down and a key while a modal dialog covers the window are never
 * ours. While the search is open its input has the focus, so the letter is typed there and never reaches this rule.
 */
export function isSearchKey(event: SearchKeyEvent, context: SearchKeyContext): boolean {
  if ((context.keys ?? keymap).commandOf(event, "body") !== SEARCH_COMMAND) return false;
  if (event.defaultPrevented || event.repeat || event.isComposing === true) return false;
  return !(context.inert || context.keysBelongToTarget || context.menuOpen);
}

// ---------------------------------------------------------------------------------------------------------------------
// Where the list opens

/** The widest the list is, the room it keeps from the window edge, the heights of its fixed parts and the most the rows may take. */
export const SEARCH_WIDTH_PX = 440;
export const SEARCH_FIELD_WIDTH_PX = 520;
export const SEARCH_MARGIN_PX = 8;
export const SEARCH_INPUT_PX = 44;
export const SEARCH_FOOTER_PX = 36;
export const SEARCH_ROWS_MAX_PX = 340;

export interface SearchPlace {
  left: number;
  top: number;
  width: number;
  /** The most the rows (the scrolling part between the input and the footer) may take here. */
  rowsMax: number;
}

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * The list opened at the pointer (variant 1): the input line lies under the pointer, the list hangs below it. Near the window edge it moves until it
 * lies whole in the window (a list that would run over the bottom moves up, so the input is then above the pointer); in a low window the rows are
 * limited and scroll.
 */
export function placeAtPointer(at: Point, win: { width: number; height: number }): SearchPlace {
  const width = Math.min(SEARCH_WIDTH_PX, win.width - 2 * SEARCH_MARGIN_PX);
  const rowsMax = Math.max(0, Math.min(SEARCH_ROWS_MAX_PX, win.height - 2 * SEARCH_MARGIN_PX - SEARCH_INPUT_PX - SEARCH_FOOTER_PX));
  const height = SEARCH_INPUT_PX + rowsMax + SEARCH_FOOTER_PX;
  return {
    left: clamp(at.x - width / 2, SEARCH_MARGIN_PX, win.width - width - SEARCH_MARGIN_PX),
    top: clamp(at.y - SEARCH_INPUT_PX / 2, SEARCH_MARGIN_PX, win.height - height - SEARCH_MARGIN_PX),
    width,
    rowsMax,
  };
}

/** The list opened at the search field of the title bar (variant 3): directly under the field, its right edge in line with the field's. */
export function placeAtField(field: { left: number; right: number; bottom: number }, win: { width: number; height: number }): SearchPlace {
  const width = Math.min(SEARCH_FIELD_WIDTH_PX, win.width - 2 * SEARCH_MARGIN_PX);
  const room = win.height - field.bottom - SEARCH_MARGIN_PX - SEARCH_FOOTER_PX;
  return {
    left: clamp(field.right - width, SEARCH_MARGIN_PX, win.width - width - SEARCH_MARGIN_PX),
    top: field.bottom - 1,
    width,
    rowsMax: Math.max(0, Math.min(SEARCH_ROWS_MAX_PX, room)),
  };
}
