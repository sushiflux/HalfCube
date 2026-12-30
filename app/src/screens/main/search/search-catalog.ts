// What the command search can find, built from what the window already has. Nothing here is a list of its own that could drift from the
// program:
//   - the commands are the tools of the toolbar, read from the same register the toolbar draws (toolViews: name, icon, group, key, the reason a tool cannot be
//     used now and the call that starts it like a click on its button does), and the sketch tools of the sketch toolbar (the sketch tool register: name, icon,
//     group, key); a sketch tool outside a sketch is greyed with the reason, a tool of the body tab inside a sketch the same;
//   - the menu entries are the entries of the Datei menu (files/menu-model.ts) with the file commands of the command registry behind them, plus undo and redo of
//     the title bar;
//   - the settings are the rows of the settings dialog (settings-index.ts).
// No object of the document is in the list (no sketch, body or step). Pure: the window gives plain values and functions, tested in Node.
import type { Translate } from "../../../i18n/core.ts";
import { FILE_MENU, type FileCommandKey } from "../../../files/menu-model.ts";
import { drawTools } from "../../sketch/draw-registry.ts";
import type { ToolId } from "../../sketch/tool.ts";
import { sketchToolKeyLabel } from "../../sketch/tools.ts";
import type { MessageKey } from "../../../i18n/types.ts";
import { lockedReason } from "../../../platform-limits.ts";
import { workspaceAllows } from "../workspace-lock.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";
import { TAB_GROUPS, type ToolbarGroupId, type ToolbarTab, type ToolView } from "../toolbar-types.ts";
import { SETTINGS_GLYPH, SETTINGS_INDEX, SETTINGS_TAB_LABEL, targetOf, type SettingsTarget } from "./settings-index.ts";
import type { Point, SearchEntry } from "./search-model.ts";
import type { ComponentAction, ComponentEntry } from "../ComponentMenus.tsx";

/** The icon of each entry of the Datei menu (the menu itself shows none). */
const MENU_GLYPH: Record<FileCommandKey, GlyphName> = { new: "document", open: "folder", save: "deviceFloppy", saveAs: "deviceFloppy", import: "fileImport", export: "fileExport", print: "printer" };

/** The separator of a place: "Körper › Ändern". */
export const WHERE_SEPARATOR = " › ";

export interface CatalogInput {
  t: Translate;
  /** A sketch is open. */
  inSketch: boolean;
  /** Why what changes the model is locked (the animation workspace), or null or absent: nothing is. */
  outsideDesign?: string | null | undefined;
  /** The tools of the body tab (toolViews("body", ...)). */
  bodyViews: readonly ToolView[];
  /** The tools of the register that belong to the sketch tab (toolViews("sketch", ...)): the entries of its groups that are no sketch tools. */
  sketchViews: readonly ToolView[];
  /** The tools of the animation tab (toolViews("animation", ...)) in that workspace; empty or absent outside it. */
  animationViews?: readonly ToolView[];
  /** The same for the render workspace. */
  renderViews?: readonly ToolView[];
  /** The same for the drawing workspace. */
  drawingViews?: readonly ToolView[];
  /** What is drawn by hand on a sheet and has no button of its own, found by its own name; usable as the button of its menu is. */
  drawingHand?: readonly { id: string; glyph: GlyphName; name: string; run: () => void }[];
  /** The open sketch's tools; null when no sketch is open or it is not ready. */
  session: { setTool: (id: ToolId) => void } | null;
  /** The tools the open sketch has; absent: all. The others are not in the list. */
  offers?: ((id: ToolId) => boolean) | undefined;
  /** Where a tool that opens a menu under its button opens it: a rectangle at the point the search stood. */
  anchorAt: (at: Point) => DOMRect;
  menu: {
    /** The file service exists (the desktop program with a running engine session). */
    files: boolean;
    /** "Speichern" has something to do. */
    canSave: boolean;
    run: (key: FileCommandKey) => void;
    canUndo: boolean;
    canRedo: boolean;
    /** Why undo / redo are not possible although something could be there (a sketch or a running function holds the history); null: no special reason. */
    undoReason: string | null;
    redoReason: string | null;
    undo: () => void;
    redo: () => void;
  };
  /** The manual beside the view: the entry opens it at the section of what the reader is doing (or closes it, like the book of the title bar). */
  help: { open: () => void };
  /** What can be done with the part chosen in the browser tree (part-rows.ts), and the call that does it. */
  parts: readonly ComponentEntry[];
  runPart: (action: ComponentAction) => void;
  /** The hints of the live helper: the entry shows them again; `waiting` is the reason they cannot show now (a dialog or a running command), or null. */
  hints: { show: () => void; waiting: string | null };
  /** Going back and forward through the views of the 3D view. */
  views: { previous: () => void; next: () => void };
  /** Opens the settings dialog on the row's tab and brings the row into view. */
  openSettings: (target: SettingsTarget) => void;
}

const groupLabel = (tab: ToolbarTab, group: ToolbarGroupId): MessageKey | undefined => TAB_GROUPS[tab].find((g) => g.id === group)?.labelKey;

const place = (t: Translate, tab: ToolbarTab, group: ToolbarGroupId): string => {
  const label = groupLabel(tab, group);
  const tabName = t(({ body: "main.toolbar.tabBody", sketch: "main.toolbar.tabSketch", animation: "main.workspace.tabMove", render: "main.render.tab", drawing: "main.drawingWorkspace.tab" } as const)[tab]);
  return label ? `${tabName}${WHERE_SEPARATOR}${t(label)}` : tabName;
};

/**
 * The entries of the search for the window's state. The order is the catalogue's: the tools of the body tab (toolbar order), the tools only the sketch tab has,
 * the sketch tools, the menu entries, the settings.
 */
export function buildCatalog(input: CatalogInput): SearchEntry[] {
  const { t, inSketch, session, anchorAt, menu } = input;
  const entries: SearchEntry[] = [];
  // A sketch on a sheet of a drawing: the tools of the sheet wait for its end, those of the part for the design workspace.
  const onSheet = input.offers !== undefined;
  const sheetWaits = onSheet ? t("main.toolbar.finishFirst") : null;
  const partWaits = onSheet ? (input.outsideDesign ?? null) : inSketch ? t("main.toolbar.finishFirst") : null;

  // A tool of the register: the call that starts it is the click of its own button (a repeatable one is remembered for the repeat key by that call).
  const toolEntry = (view: ToolView, id: string, tab: ToolbarTab, reason: string | null): SearchEntry => {
    const own = view.state.unavailable ?? (view.state.run ? null : t("main.toolbar.notYet"));
    return {
      id: `tool:${id}`,
      kind: "tool",
      glyph: view.glyph,
      name: view.label,
      where: place(t, tab, view.group),
      keys: view.key,
      unavailable: reason ?? own,
      run: (at) => view.state.run?.(anchorAt(at)),
    };
  };

  // The tools of the animation, the render or the drawing workspace stand first while it is open.
  for (const view of input.animationViews ?? []) entries.push(toolEntry(view, view.id, "animation", null));
  for (const view of input.renderViews ?? []) entries.push(toolEntry(view, view.id, "render", null));
  for (const view of input.drawingViews ?? []) entries.push(toolEntry(view, view.id, "drawing", sheetWaits));
  const byHand = input.drawingViews?.find((view) => view.id === "drawingByHand");
  if (byHand) {
    const where = `${place(t, "drawing", byHand.group)}${WHERE_SEPARATOR}${byHand.label}`;
    for (const tool of input.drawingHand ?? []) entries.push({ ...toolEntry(byHand, tool.id, "drawing", sheetWaits), glyph: tool.glyph, name: tool.name, where, run: () => tool.run() });
  }

  // The tools of the body tab. A tool the sketch tab has too under the same name (the parameter dialog) is one entry; inside a sketch it takes the sketch
  // tab's state, otherwise a body tool is not usable while a sketch is open (the body tab is not shown then).
  const sketchTwin = (view: ToolView): ToolView | undefined => input.sketchViews.find((other) => other.label === view.label);
  for (const view of input.bodyViews) {
    const twin = inSketch && !onSheet ? sketchTwin(view) : undefined;
    if (twin) entries.push(toolEntry(twin, view.id, "sketch", null));
    else entries.push(toolEntry(view, view.id, "body", partWaits));
  }
  for (const view of input.sketchViews) {
    if (input.bodyViews.some((other) => other.label === view.label)) continue;
    entries.push(toolEntry(view, view.id, "sketch", onSheet ? partWaits : inSketch ? null : t("main.search.needsSketch")));
  }

  // The sketch tools: chosen like their key or their button chooses them (the session remembers the last one for the repeat key).
  for (const module of drawTools) {
    if (input.offers?.(module.id) === false) continue;
    const label = t(`sketch.tools.${module.id}`);
    entries.push({
      id: `tool:sketch-${module.id}`,
      kind: "tool",
      glyph: module.glyph,
      name: label,
      where: place(t, "sketch", module.toolbar.group),
      keys: sketchToolKeyLabel(module.id) || undefined,
      unavailable: lockedReason("sketchTool", module.id) ?? (onSheet ? null : input.outsideDesign) ?? (!inSketch ? t("main.search.needsSketch") : session === null ? t("main.toolbar.engineNotReady") : null),
      run: () => session?.setTool(module.id),
    });
  }

  // The menu entries: the Datei menu, whose commands are file commands of the command registry, and undo and redo of the title bar.
  for (const entry of FILE_MENU) {
    entries.push({
      id: `menu:${entry.key}`,
      kind: "menu",
      glyph: MENU_GLYPH[entry.key],
      name: t(entry.label),
      where: t("files.menu.label"),
      keys: entry.shortcut === null ? undefined : t(entry.shortcut),
      unavailable: lockedReason("file", entry.key) ?? (input.outsideDesign && !workspaceAllows("animation", "file", entry.key) ? input.outsideDesign : null) ?? (!menu.files ? t("main.search.noFiles") : entry.key === "save" && !menu.canSave ? t("main.search.nothingToSave") : null),
      run: () => menu.run(entry.key),
    });
  }
  entries.push(
    {
      id: "menu:undo",
      kind: "menu",
      glyph: "undo",
      name: t("main.title.undo"),
      where: t("main.search.locTitleBar"),
      keys: t("main.search.undoKeys"),
      unavailable: menu.canUndo ? null : (menu.undoReason ?? t("main.search.nothingToUndo")),
      run: () => menu.undo(),
    },
    {
      id: "menu:redo",
      kind: "menu",
      glyph: "redo",
      name: t("main.title.redo"),
      where: t("main.search.locTitleBar"),
      keys: t("main.search.redoKeys"),
      unavailable: menu.canRedo ? null : (menu.redoReason ?? t("main.search.nothingToRedo")),
      run: () => menu.redo(),
    },
  );

  // The manual: the same action as the book of the title bar and the key F1.
  entries.push({
    id: "menu:help",
    kind: "menu",
    glyph: "book",
    name: t("main.help.searchName"),
    alias: t("main.help.searchAlias"),
    where: t("main.search.locTitleBar"),
    keys: "F1",
    unavailable: lockedReason("help", "manual") ?? null,
    run: () => input.help.open(),
  });
  // The hints of the view on the screen: the same action as the question mark of the title bar.
  entries.push({
    id: "menu:hints",
    kind: "menu",
    glyph: "help",
    name: t("main.liveHelper.searchName"),
    alias: t("main.liveHelper.searchAlias"),
    where: t("main.search.locTitleBar"),
    unavailable: input.hints.waiting,
    run: () => input.hints.show(),
  });

  // The part chosen in the browser tree: the entries of its menu, each with its reason when it cannot be used.
  for (const entry of input.parts) {
    entries.push({ id: `part:${entry.action}`, kind: "menu", glyph: entry.glyph ?? "component", name: entry.label, where: t("steps.occurrence.searchWhere"), keys: entry.keys, unavailable: entry.blocked ?? null, run: () => input.runPart(entry.action) });
  }

  // The earlier views of the 3D view (its fixed keys are no commands of the key map).
  for (const way of ["previous", "next"] as const) {
    entries.push({
      id: `menu:${way}View`,
      kind: "menu",
      glyph: way === "previous" ? "undo" : "redo",
      name: t(`main.mouse.${way}`),
      alias: t("main.mouse.historyAlias"),
      where: t("main.mouse.viewsPlace"),
      keys: t(`main.mouse.${way}Keys`),
      unavailable: null,
      run: () => input.views[way](),
    });
  }

  // The settings: opening the dialog on the row; the setting itself is changed there and nowhere else.
  for (const setting of SETTINGS_INDEX) {
    if (setting.shown?.() === false) continue;
    entries.push({
      id: `setting:${setting.id}`,
      kind: "setting",
      glyph: SETTINGS_GLYPH,
      name: t(setting.label),
      alias: setting.alias ? t(setting.alias) : undefined,
      where: `${t("main.search.locSettings")}${WHERE_SEPARATOR}${t(SETTINGS_TAB_LABEL[setting.tab])}`,
      unavailable: null,
      run: () => input.openSettings(targetOf(setting)),
    });
  }
  return entries;
}

