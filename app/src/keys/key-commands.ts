// The commands of the key map, built from what the program already has (nothing here is a list of its own that could drift from the program):
//   - every built tool of the body tab, read from the toolbar register (a planned tool, shown disabled in the toolbar, has no key);
//   - every sketch tool, read from the sketch tool register;
//   - the selection keys of the navigation bar and the command search;
//   - the keys of the animation workspace.
// The fixed keys (Space, digits, Ctrl shortcuts, Esc …) are no commands of the list; they are shown with a lock (FIXED_KEYS).
//
// Built on first use, not when this file loads: the toolbar register loads the step kinds, whose modules import code that imports this file again.
import type { Translate } from "../i18n/core.ts";
import type { MessageKey } from "../i18n/types.ts";
import { drawTools } from "../screens/sketch/draw-registry.ts";
import { toolbarTools } from "../screens/main/toolbar-registry.ts";
import type { GlyphName } from "../ui/glyph-data.ts";
import type { KeyCommandScope, KeyScope } from "./keymap.ts";
import type { ReservedKey } from "./keymap-schema.ts";

/** The groups of the list on the settings page, in their order. */
export const KEY_GROUPS = ["bodyCreate", "bodyModify", "bodyConstruct", "bodyInspect", "bodyInsert", "sketchCreate", "sketchModify", "sketchDimension", "sketchConstraints", "animation", "select", "search"] as const;
export type KeyGroupId = (typeof KEY_GROUPS)[number];

export interface KeyCommand extends KeyCommandScope {
  group: KeyGroupId;
  glyph: GlyphName;
  label: (t: Translate) => string;
}

const BODY_GROUP: Record<string, KeyGroupId> = { create: "bodyCreate", modify: "bodyModify", construct: "bodyConstruct", inspect: "bodyInspect", insert: "bodyInsert" };
const SKETCH_GROUP: Record<string, KeyGroupId> = { create: "sketchCreate", modify: "sketchModify", dimension: "sketchDimension", constraints: "sketchConstraints" };

/** The command id of a tool of the body tab and of a sketch tool. */
export const bodyCommandId = (toolId: string): string => `body:${toolId}`;
export const sketchCommandId = (toolId: string): string => `sketch:${toolId}`;

/** The id of the Extrude command; its key works in an open sketch too (it ends the sketch and extrudes it), so its scope is "global". */
export const EXTRUDE_COMMAND = "body:extrude";
export const SEARCH_COMMAND = "search:open";
/** Plays or pauses the animation; only in the animation workspace. */
export const PLAY_COMMAND = "animation:play";

/** The selection keys (navigation bar): W switches the selection kind, Shift + F opens the filters, Shift + X "Durch auswählen", [ and ] the brush. */
export const SELECT_COMMANDS = {
  nextTool: "select:nextTool",
  openFilters: "select:filters",
  toggleThrough: "select:through",
  brushSmaller: "select:brushSmaller",
  brushBigger: "select:brushBigger",
} as const;

const fixedLabel = (key: MessageKey) => (t: Translate) => t(key);

const OTHER: readonly KeyCommand[] = [
  { id: PLAY_COMMAND, scope: "animation", group: "animation", glyph: "playerPlay", label: fixedLabel("main.workspace.keyPlay") },
  { id: SELECT_COMMANDS.nextTool, scope: "body", group: "select", glyph: "selWindow", label: fixedLabel("main.keys.commands.nextTool") },
  { id: SELECT_COMMANDS.openFilters, scope: "body", group: "select", glyph: "selFilter", label: fixedLabel("main.keys.commands.filters") },
  { id: SELECT_COMMANDS.toggleThrough, scope: "body", group: "select", glyph: "selThrough", label: fixedLabel("main.keys.commands.through") },
  { id: SELECT_COMMANDS.brushSmaller, scope: "body", group: "select", glyph: "minus", label: fixedLabel("main.keys.commands.brushSmaller") },
  { id: SELECT_COMMANDS.brushBigger, scope: "body", group: "select", glyph: "plus", label: fixedLabel("main.keys.commands.brushBigger") },
  { id: SEARCH_COMMAND, scope: "global", group: "search", glyph: "search", label: fixedLabel("main.keys.commands.search") },
];

let list: readonly KeyCommand[] | undefined;

/** Every command of the key map, in the order of the list on the settings page (group order, then toolbar order). */
export function keyCommands(): readonly KeyCommand[] {
  if (list) return list;
  const body: KeyCommand[] = toolbarTools()
    .filter((tool) => (tool.tab ?? "body") === "body" && tool.state !== undefined && BODY_GROUP[tool.group] !== undefined)
    .map((tool) => {
      const id = bodyCommandId(tool.id);
      const scope: KeyScope = id === EXTRUDE_COMMAND ? "global" : "body";
      return { id, scope, group: BODY_GROUP[tool.group]!, glyph: tool.glyph, label: (t: Translate) => tool.label(t) };
    });
  const sketch: KeyCommand[] = drawTools
    .filter((module) => SKETCH_GROUP[module.toolbar.group] !== undefined)
    .map((module) => ({ id: sketchCommandId(module.id), scope: "sketch" as const, group: SKETCH_GROUP[module.toolbar.group]!, glyph: module.glyph, label: (t: Translate) => t(`sketch.tools.${module.id}`) }));
  const all = [...body, ...sketch, ...OTHER];
  const order = (c: KeyCommand) => KEY_GROUPS.indexOf(c.group);
  list = all.map((c, i) => ({ c, i })).sort((a, b) => order(a.c) - order(b.c) || a.i - b.i).map(({ c }) => c);
  return list;
}

/** One fixed key of the list's last section (shown with a lock): what it does, its chord(s) to show and why it cannot be changed. */
export interface FixedKey {
  id: string;
  /** The keys as shown ("Strg+Z"); a range ("0–9") is a text of its own (main.keys.fixed.*Keys). */
  chords?: readonly string[];
  keysText?: MessageKey;
  label: MessageKey;
  reason: ReservedKey;
}

/** The fixed keys (confirmed 2026-12-12): never commands of the list, shown with a lock and their reason. */
export const FIXED_KEYS: readonly FixedKey[] = [
  { id: "repeat", chords: ["Space"], label: "main.keys.fixed.repeat", reason: "space" },
  { id: "views", keysText: "main.keys.fixed.viewsKeys", label: "main.keys.fixed.views", reason: "digits" },
  { id: "saveView", keysText: "main.keys.fixed.saveViewKeys", label: "main.keys.fixed.saveView", reason: "ctrlDigits" },
  { id: "previousView", keysText: "main.mouse.previousKeys", label: "main.mouse.previousFixed", reason: "alt" },
  { id: "nextView", keysText: "main.mouse.nextKeys", label: "main.mouse.nextFixed", reason: "alt" },
  { id: "new", chords: ["Ctrl+N"], label: "files.menu.new", reason: "ctrl" },
  { id: "open", chords: ["Ctrl+O"], label: "files.menu.open", reason: "ctrl" },
  { id: "save", chords: ["Ctrl+S"], label: "files.menu.save", reason: "ctrl" },
  { id: "saveAs", chords: ["Ctrl+Shift+S"], label: "files.menu.saveAs", reason: "ctrl" },
  { id: "undo", chords: ["Ctrl+Z"], label: "main.title.undo", reason: "ctrl" },
  { id: "redo", chords: ["Ctrl+Y", "Ctrl+Shift+Z"], label: "main.title.redo", reason: "ctrl" },
  { id: "copy", chords: ["Ctrl+C"], label: "main.keys.fixed.copy", reason: "ctrl" },
  { id: "paste", chords: ["Ctrl+V"], label: "main.keys.fixed.paste", reason: "ctrl" },
  { id: "group", chords: ["Ctrl+G"], label: "main.keys.fixed.group", reason: "ctrl" },
  { id: "escape", chords: ["Escape"], label: "main.keys.fixed.escape", reason: "escape" },
  { id: "enter", chords: ["Enter"], label: "main.keys.fixed.enter", reason: "enter" },
  { id: "tab", chords: ["Tab"], label: "main.keys.fixed.tab", reason: "tab" },
  { id: "delete", chords: ["Delete", "Backspace"], label: "main.keys.fixed.delete", reason: "delete" },
  { id: "rename", chords: ["F2"], label: "main.keys.fixed.rename", reason: "rename" },
  { id: "seeThrough", keysText: "main.keys.fixed.seeThroughKeys", label: "main.keys.fixed.seeThrough", reason: "alt" },
];
