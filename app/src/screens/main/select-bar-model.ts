// What the three selection buttons of the navigation bar offer and what the keyboard does for them, as plain data and pure functions
// (tested in Node): the three ways to select a region, the five filters, the brush size and the keys. The bar draws; use-selection.ts acts.
import type { MessageKey } from "../../i18n/types.ts";
import { SELECT_COMMANDS } from "../../keys/key-commands.ts";
import { keymap, type KeyResolver } from "../../keys/keymap-runtime.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { SelectFilterKey } from "../../viewport/select-model.ts";
import type { MenuEntry } from "./nav-menu-model.ts";

/** The ways to select a region: a frame, a freehand loop, a brush. */
export type SelectTool = "window" | "freehand" | "paint";
export const selectTools: readonly SelectTool[] = ["window", "freehand", "paint"];

const toolLabels: Record<SelectTool, { label: MessageKey; hint: MessageKey; glyph: GlyphName }> = {
  window: { label: "main.select.toolWindow", hint: "main.select.toolWindowHint", glyph: "selWindow" },
  freehand: { label: "main.select.toolFreehand", hint: "main.select.toolFreehandHint", glyph: "selFreehand" },
  paint: { label: "main.select.toolPaint", hint: "main.select.toolPaintHint", glyph: "selPaint" },
};

/** The menu of the split button, in this order: frame, freehand, paint. */
export const selectToolEntries: readonly MenuEntry<SelectTool>[] = selectTools.map((value) => ({ value, ...toolLabels[value] }));

/** The tool after this one (the key W and a click on the button): window, freehand, paint, window ... */
export function nextSelectTool(tool: SelectTool): SelectTool {
  return selectTools[(selectTools.indexOf(tool) + 1) % selectTools.length]!;
}

export interface FilterEntry {
  key: SelectFilterKey;
  glyph: GlyphName;
  label: MessageKey;
}

/** The six filters in the order of the menu. The corner filter uses the existing point icon until the symbol of the mockup round exists. */
export const filterEntries: readonly FilterEntry[] = [
  { key: "component", glyph: "fComponent", label: "main.select.filterComponent" },
  { key: "body", glyph: "fBody", label: "main.select.filterBody" },
  { key: "face", glyph: "fFace", label: "main.select.filterFace" },
  { key: "edge", glyph: "fEdge", label: "main.select.filterEdge" },
  { key: "vertex", glyph: "point", label: "main.select.filterVertex" },
  { key: "sketch", glyph: "fSketch", label: "main.select.filterSketch" },
];

// --- the brush ---------------------------------------------------------------------------------------------------------------

export const BRUSH_MIN = 4;
export const BRUSH_MAX = 40;
export const BRUSH_DEFAULT = 10;
const BRUSH_STEP = 2;

export function clampBrush(radius: number): number {
  return Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Math.round(radius)));
}

/** `[` makes the brush smaller, `]` bigger. */
export function stepBrush(radius: number, direction: 1 | -1): number {
  return clampBrush(radius + direction * BRUSH_STEP);
}

// --- keys --------------------------------------------------------------------------------------------------------------------

export type SelectKeyAction = "nextTool" | "openFilters" | "toggleThrough" | "brushSmaller" | "brushBigger";

export interface SelectKeyEvent {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
}

export interface SelectKeyContext {
  /** The key belongs to a text field, a select or a dialog (ui/typing-target.ts). */
  keysBelongToTarget: boolean;
  /** A modal dialog covers the window. */
  inert: boolean;
  /** The key map to read (the running app's when absent; tests pass their own). */
  keys?: KeyResolver;
}

const ACTION_OF: Readonly<Record<string, SelectKeyAction>> = Object.fromEntries(Object.entries(SELECT_COMMANDS).map(([action, id]) => [id, action as SelectKeyAction]));

/**
 * What a key event means for the selection: the keys the key map gives the selection commands (in both presets W switches the selection mode,
 * Shift + F opens the filters, Shift + X switches "Durch auswählen", [ and ] size the brush; a layout that types [ and ] with AltGr counts as the
 * plain key, keys/chord.ts). They work in the 3D view (no sketch is open while the selection is enabled). Keys that belong to a text field or a
 * dialog, held keys and keys another handler took are never ours.
 */
export function selectKeyAction(event: SelectKeyEvent, context: SelectKeyContext): SelectKeyAction | null {
  if (event.defaultPrevented || event.repeat || context.inert || context.keysBelongToTarget) return null;
  const id = (context.keys ?? keymap).commandOf(event, "body");
  return id === null ? null : (ACTION_OF[id] ?? null);
}
