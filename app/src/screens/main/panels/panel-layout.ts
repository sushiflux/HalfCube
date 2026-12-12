// The operations on the arrangement of the movable panels (pure, no React): dropping a panel at a place, letting it float, putting it into
// its own window (stage 2), the double-click between floating (or a window) and its last dock place, the width of a side column, the shown tab, and what the window shows of a stored arrangement
// while a panel has nothing to show (the sketch palette without an open sketch). Every operation returns a new, valid arrangement and leaves
// its input alone. The stored form and its check: panel-layout-schema.ts. Plan: intern/plaene/bereiche-andocken.md.
import {
  COLUMN_WIDTH_LIMITS,
  defaultPanelLayout,
  FLOAT_MIN,
  isDisplayId,
  MAX_SCREEN_COORD,
  PANEL_IDS,
  SIDES,
  type DockGroup,
  type DockSpot,
  type FloatRect,
  type PanelId,
  type PanelLayout,
  type Side,
  type WindowRect,
} from "./panel-layout-schema.ts";

export * from "./panel-layout-schema.ts";

/** The work area the panels live in, in pixels (the window's width counts for the browser's default width, like the old fixed column). */
export interface AreaSize {
  w: number;
  h: number;
}

/**
 * Where a panel can be dropped. `before`, `after` and `tab` name the group by a panel in it other than the one that moves (the anchor), so
 * the place is still found after the moving panel left that group.
 */
export type DropZone =
  | { kind: "newcol"; side: Side }
  | { kind: "before" | "after" | "tab"; anchor: PanelId }
  | { kind: "float"; rect: FloatRect }
  | { kind: "window"; rect: WindowRect }
  | { kind: "home" };

/** Where a panel is now. */
export type PanelPlace =
  | { where: "dock"; side: Side; index: number; group: DockGroup }
  | { where: "float"; rect: FloatRect }
  | { where: "window"; rect: WindowRect }
  | { where: "home" };

/** The default width of a side column: the browser keeps its old width (252 px, 280 px from a 1100 px window), anything else 252 px. */
export function defaultColumnWidth(groups: readonly DockGroup[], windowWidth: number): number {
  return groups.some((g) => g.tabs.includes("browser")) && windowWidth >= 1100 ? 280 : 252;
}

/** The size a floating panel gets the first time it floats. */
export const DEFAULT_FLOAT_SIZE: Record<PanelId, { w: number; h: number }> = { browser: { w: 300, h: 420 }, palette: { w: 252, h: 480 } };
/** Where a panel docks when it has never been docked: the browser on the left, the palette on the right. */
export const DEFAULT_DOCK: Record<PanelId, DockSpot> = { browser: { side: "left", index: 0, asTab: false }, palette: { side: "right", index: 0, asTab: false } };

export function clampWidth(width: number): number {
  return Math.round(Math.min(COLUMN_WIDTH_LIMITS.max, Math.max(COLUMN_WIDTH_LIMITS.min, width)));
}

/** A rectangle kept inside the work area (as it is shown; the stored value stays as it was). */
export function fitRect(rect: FloatRect, area: AreaSize): FloatRect {
  const w = Math.max(Math.min(rect.w, area.w), Math.min(FLOAT_MIN.w, area.w));
  const h = Math.max(Math.min(rect.h, area.h), Math.min(FLOAT_MIN.h, area.h));
  return { x: Math.round(Math.min(Math.max(0, rect.x), Math.max(0, area.w - w))), y: Math.round(Math.min(Math.max(0, rect.y), Math.max(0, area.h - h))), w: Math.round(w), h: Math.round(h) };
}

/** A window rectangle in the form the arrangement stores: whole screen pixels inside the stored limits, the monitor only when it is known. */
export function storedWindowRect(rect: WindowRect): WindowRect {
  const coord = (v: number) => Math.round(Math.min(MAX_SCREEN_COORD, Math.max(-MAX_SCREEN_COORD, v)));
  const out: WindowRect = { x: coord(rect.x), y: coord(rect.y), w: Math.min(16384, Math.max(FLOAT_MIN.w, Math.round(rect.w))), h: Math.min(16384, Math.max(FLOAT_MIN.h, Math.round(rect.h))) };
  if (rect.display !== undefined && isDisplayId(rect.display)) out.display = rect.display;
  return out;
}

const sameWindowRect = (a: WindowRect | undefined, b: WindowRect): boolean => a !== undefined && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.display === b.display;

/** A rectangle in the form the arrangement stores: whole pixels, never smaller than the smallest panel, never left of or above the area. */
export function storedRect(rect: FloatRect): FloatRect {
  return { x: Math.max(0, Math.round(rect.x)), y: Math.max(0, Math.round(rect.y)), w: Math.max(FLOAT_MIN.w, Math.round(rect.w)), h: Math.max(FLOAT_MIN.h, Math.round(rect.h)) };
}

const cloneGroups = (groups: readonly DockGroup[]): DockGroup[] => groups.map((g) => ({ tabs: [...g.tabs], active: g.active }));

function clone(layout: PanelLayout): PanelLayout {
  return {
    left: cloneGroups(layout.left),
    right: cloneGroups(layout.right),
    widths: { ...layout.widths },
    floating: { ...layout.floating },
    lastDock: { ...layout.lastDock },
    lastFloat: { ...layout.lastFloat },
    windows: { ...layout.windows },
    lastWindow: { ...layout.lastWindow },
  };
}

export function locatePanel(layout: PanelLayout, id: PanelId): PanelPlace {
  for (const side of SIDES) {
    const index = layout[side].findIndex((g) => g.tabs.includes(id));
    if (index >= 0) return { where: "dock", side, index, group: layout[side][index]! };
  }
  const rect = layout.floating[id];
  if (rect) return { where: "float", rect };
  const window = layout.windows[id];
  return window ? { where: "window", rect: window } : { where: "home" };
}

/** Takes a panel out of every place (its group loses the tab; an empty group goes; an empty column forgets its width). Mutates `layout`. */
function detach(layout: PanelLayout, id: PanelId): void {
  for (const side of SIDES) {
    const had = layout[side].length > 0;
    layout[side] = layout[side]
      .map((g) => {
        const tabs = g.tabs.filter((t) => t !== id);
        return { tabs, active: tabs.includes(g.active) ? g.active : tabs[0]! };
      })
      .filter((g) => g.tabs.length > 0);
    if (had && layout[side].length === 0) layout.widths[side] = null;
  }
  delete layout.floating[id];
  delete layout.windows[id];
}

/** Remembers where a panel is before it leaves (its dock spot, its floating rectangle or its window). Mutates `layout`. */
function remember(layout: PanelLayout, id: PanelId): void {
  const at = locatePanel(layout, id);
  if (at.where === "dock") layout.lastDock[id] = { side: at.side, index: at.index, asTab: at.group.tabs.length > 1 };
  else if (at.where === "float") layout.lastFloat[id] = { ...at.rect };
  else if (at.where === "window") layout.lastWindow[id] = { ...at.rect };
}

function sideOf(layout: PanelLayout, anchor: PanelId): { side: Side; index: number } | null {
  const at = locatePanel(layout, anchor);
  return at.where === "dock" ? { side: at.side, index: at.index } : null;
}

/**
 * The arrangement after dropping a panel at a zone. A zone that names a group the panel is the only member of, or the place it already has,
 * changes nothing. The browser cannot go to the home place (it has none): that zone changes nothing for it.
 */
export function placePanel(layout: PanelLayout, id: PanelId, zone: DropZone): PanelLayout {
  if (zone.kind === "home" && id === "browser") return layout;
  if ((zone.kind === "before" || zone.kind === "after" || zone.kind === "tab") && zone.anchor === id) return layout;
  const next = clone(layout);
  remember(next, id);
  detach(next, id);
  switch (zone.kind) {
    case "home":
      break;
    case "float":
      next.floating[id] = storedRect(zone.rect);
      next.lastFloat[id] = storedRect(zone.rect);
      break;
    case "window":
      next.windows[id] = storedWindowRect(zone.rect);
      next.lastWindow[id] = storedWindowRect(zone.rect);
      break;
    case "newcol":
      next[zone.side].push({ tabs: [id], active: id });
      break;
    case "before":
    case "after":
    case "tab": {
      const target = sideOf(next, zone.anchor);
      if (!target) return layout; // the anchor is not docked: nothing to dock beside
      const groups = next[target.side];
      if (zone.kind === "tab") {
        const group = groups[target.index]!;
        group.tabs.push(id);
        group.active = id;
      } else {
        groups.splice(zone.kind === "before" ? target.index : target.index + 1, 0, { tabs: [id], active: id });
      }
    }
  }
  if (zone.kind !== "float" && zone.kind !== "window" && zone.kind !== "home") remember(next, id);
  return next;
}

/** The zone that brings a panel back to its last dock spot (or its default one) in the arrangement as it is now. */
export function dockZoneOf(layout: PanelLayout, id: PanelId): DropZone {
  const spot = layout.lastDock[id] ?? DEFAULT_DOCK[id];
  const groups = layout[spot.side].filter((g) => !(g.tabs.length === 1 && g.tabs[0] === id));
  if (groups.length === 0) return { kind: "newcol", side: spot.side };
  const index = Math.min(spot.index, groups.length - 1);
  const anchor = groups[index]!.tabs.find((t) => t !== id)!;
  if (spot.asTab) return { kind: "tab", anchor };
  if (spot.index >= groups.length) return { kind: "after", anchor: groups[groups.length - 1]!.tabs.find((t) => t !== id)! };
  return { kind: "before", anchor };
}

/** The rectangle a panel floats in when it is undocked without a drag: its last floating place, or a default one inside the area. */
export function floatRectOf(layout: PanelLayout, id: PanelId, area: AreaSize): FloatRect {
  const last = layout.lastFloat[id];
  if (last) return fitRect(last, area);
  const size = DEFAULT_FLOAT_SIZE[id];
  // The browser floats near its column; the palette at the top right of the work area, under where the axis navigator stands.
  const at = id === "browser" ? { x: 24, y: 24 } : { x: area.w - size.w - 12, y: 152 };
  return fitRect({ ...at, ...size }, area);
}

/**
 * The rectangle a panel's window opens with when it is put into a window without a drag (the menu): its last window, else `at` (where the
 * panel stands on the screen now, so it seems to lift off in place), else its default size at the top left of `near` (the main window's page).
 * The desktop program fits it onto a monitor that exists.
 */
export function windowRectOf(layout: PanelLayout, id: PanelId, at: { x: number; y: number; w: number; h: number } | null, near: { x: number; y: number }): WindowRect {
  const last = layout.lastWindow[id];
  if (last) return { ...last };
  if (at) return storedWindowRect({ x: at.x, y: at.y, w: Math.max(at.w, FLOAT_MIN.w), h: Math.max(at.h, FLOAT_MIN.h) });
  return storedWindowRect({ x: near.x + 40, y: near.y + 40, ...DEFAULT_FLOAT_SIZE[id] });
}

/** A panel window's new rectangle and monitor (the user moved or resized it, or the program placed it); the same value changes nothing. */
export function setWindowRect(layout: PanelLayout, id: PanelId, rect: WindowRect): PanelLayout {
  if (!layout.windows[id]) return layout;
  const stored = storedWindowRect(rect);
  if (sameWindowRect(layout.windows[id], stored)) return layout;
  const next = clone(layout);
  next.windows[id] = stored;
  next.lastWindow[id] = { ...stored };
  return next;
}

/**
 * The panel's window was closed by the user (or the program refused it): the panel goes back to its last dock spot; the palette that was
 * never docked goes back to its home place under the axis navigator. A panel that is not in a window stays where it is.
 */
export function closePanelWindow(layout: PanelLayout, id: PanelId): PanelLayout {
  if (!layout.windows[id]) return layout;
  if (id === "palette" && !layout.lastDock.palette) return placePanel(layout, id, { kind: "home" });
  return placePanel(layout, id, dockZoneOf(layout, id));
}

/**
 * The double-click on a panel's header (and the pin of a floating panel or a panel window): a docked panel floats at its last floating place;
 * a floating panel, a panel in its own window, or the palette at its home place, docks at its last dock spot.
 */
export function togglePanel(layout: PanelLayout, id: PanelId, area: AreaSize): PanelLayout {
  const at = locatePanel(layout, id);
  if (at.where === "dock") return placePanel(layout, id, { kind: "float", rect: floatRectOf(layout, id, area) });
  return placePanel(layout, id, dockZoneOf(layout, id));
}

export function setColumnWidth(layout: PanelLayout, side: Side, width: number | null): PanelLayout {
  const value = width === null ? null : clampWidth(width);
  if (layout.widths[side] === value) return layout;
  const next = clone(layout);
  next.widths[side] = value;
  return next;
}

/** Shows a panel's tab in its group (nothing changes for a panel that is not a tab of a group). */
export function setActiveTab(layout: PanelLayout, id: PanelId): PanelLayout {
  const at = locatePanel(layout, id);
  if (at.where !== "dock" || at.group.active === id) return layout;
  const next = clone(layout);
  next[at.side][at.index]!.active = id;
  return next;
}

/** A floating panel's new rectangle (moved or resized). */
export function setFloatRect(layout: PanelLayout, id: PanelId, rect: FloatRect): PanelLayout {
  if (!layout.floating[id]) return layout;
  const next = clone(layout);
  next.floating[id] = storedRect(rect);
  next.lastFloat[id] = storedRect(rect);
  return next;
}

/** True when every panel is at its default place and the columns have their default width (the remembered places do not count). */
export function isDefaultArrangement(layout: PanelLayout): boolean {
  const d = defaultPanelLayout();
  return JSON.stringify([layout.left, layout.right, layout.widths, layout.floating, layout.windows]) === JSON.stringify([d.left, d.right, d.widths, d.floating, d.windows]);
}

/**
 * What the window shows of an arrangement while some panels have nothing to show (the palette without an open sketch): those panels leave
 * their groups (and their windows stay closed), an empty group goes, a group whose shown tab left shows its first remaining tab. The
 * arrangement itself is not changed.
 */
export function visibleArrangement(layout: PanelLayout, present: ReadonlySet<PanelId>): PanelLayout {
  const keep = (groups: DockGroup[]) =>
    groups
      .map((g) => {
        const tabs = g.tabs.filter((t) => present.has(t));
        return { tabs, active: tabs.includes(g.active) ? g.active : tabs[0]! };
      })
      .filter((g) => g.tabs.length > 0);
  const floating: Partial<Record<PanelId, FloatRect>> = {};
  const windows: Partial<Record<PanelId, WindowRect>> = {};
  for (const id of PANEL_IDS) {
    if (present.has(id) && layout.floating[id]) floating[id] = layout.floating[id];
    if (present.has(id) && layout.windows[id]) windows[id] = layout.windows[id];
  }
  return { ...layout, left: keep(layout.left), right: keep(layout.right), floating, windows };
}

/**
 * Where the panels in windows are shown when the program cannot open windows of its own (no desktop bridge): floating at their last floating
 * place. Only for drawing; the stored arrangement keeps the windows.
 */
export function windowsAsFloating(layout: PanelLayout, area: AreaSize): PanelLayout {
  const ids = Object.keys(layout.windows) as PanelId[];
  if (ids.length === 0) return layout;
  const floating = { ...layout.floating };
  for (const id of ids) floating[id] = floatRectOf(layout, id, area);
  return { ...layout, floating, windows: {} };
}

/** The width a side column is drawn with: its stored width or its default, never more than 45 % of the work area. */
export function columnWidth(layout: PanelLayout, side: Side, windowWidth: number, areaWidth: number): number {
  const wanted = layout.widths[side] ?? defaultColumnWidth(layout[side], windowWidth);
  return Math.round(Math.max(Math.min(wanted, areaWidth * 0.45), Math.min(COLUMN_WIDTH_LIMITS.min, wanted)));
}
