// The arrangement of the movable panels (the browser tree and the sketch palette) as it is stored in the settings file, and the strict
// check of a stored value. Kept free of imports: the settings key list (prefs/setting-keys.ts) uses the check, and the preload bundle and
// the Electron main process include that list, so the main process refuses every arrangement the page could not read back.
//
// Where a panel can be (one place at a time):
// - docked: in a group of the left or right side column; a group is a set of tabs, groups of one column share its height;
// - floating: a rectangle over the work area (work-area pixels, top left of the work area is 0, 0);
// - in its own window (stage 2, desktop program only): a window of the program outside the main window, also on another monitor; its
//   rectangle is the window's outer rectangle in screen pixels (device-independent, like Electron's window bounds; negative on a monitor left
//   of or above the primary one) and the monitor it was on;
// - at its home place: only the sketch palette has one (the column under the axis navigator in the view of the open sketch); a panel that is
//   neither docked nor floating nor in a window is there. The browser always has a place; a stored arrangement without it is not valid.

export const PANEL_IDS = ["browser", "palette"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const SIDES = ["left", "right"] as const;
export type Side = (typeof SIDES)[number];

/** A set of tabs in a side column: the panels in their order and the one that is shown. */
export interface DockGroup {
  tabs: PanelId[];
  active: PanelId;
}

/** A floating panel: its rectangle in work-area pixels. */
export interface FloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A panel in its own window: the window's outer rectangle in screen pixels and the monitor it is on (the id the desktop program reports for
 * it; absent until the program has told which monitor the window opened on).
 */
export interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
  display?: string;
}

/** Where a panel was docked last: the side, the place of its group in the column, and whether it was a tab of a group of others. */
export interface DockSpot {
  side: Side;
  index: number;
  asTab: boolean;
}

export interface PanelLayout {
  left: DockGroup[];
  right: DockGroup[];
  /** The width of each side column in pixels; null: the default width (the browser's 252 or 280 px, see panel-layout.ts). */
  widths: Record<Side, number | null>;
  floating: Partial<Record<PanelId, FloatRect>>;
  /** Where each panel goes back to when it is docked again (double-click, pin, menu). */
  lastDock: Partial<Record<PanelId, DockSpot>>;
  /** Where each panel floats again when it is undocked by a double-click. */
  lastFloat: Partial<Record<PanelId, FloatRect>>;
  /** The panels in their own windows. */
  windows: Partial<Record<PanelId, WindowRect>>;
  /** Where each panel's window opens again when it is put into a window from the menu. */
  lastWindow: Partial<Record<PanelId, WindowRect>>;
}

/**
 * The format of the stored text. Version 2 adds the panels in their own windows (`windows`, `lastWindow`); a text of version 1 is still read
 * (no windows). A text of another version is not read (the arrangement goes back to the default).
 */
export const PANEL_LAYOUT_VERSION = 2;
/** The longest stored text in UTF-16 code units. A full arrangement of today's two panels, both with windows remembered, is about 700. */
export const MAX_PANEL_LAYOUT_LENGTH = 4096;
/** A side column is at least and at most this wide (the window may make it narrower, never the stored value). */
export const COLUMN_WIDTH_LIMITS = { min: 220, max: 480 } as const;
/** The smallest floating panel. */
export const FLOAT_MIN = { w: 220, h: 150 } as const;
/** No coordinate or size beyond this (a work area larger than any screen). */
const MAX_COORD = 16384;
/** Screen coordinates of a window lie within ± this (the virtual desktop of several monitors, also left of and above the primary one). */
export const MAX_SCREEN_COORD = 32768;
/** The id of a monitor as the desktop program reports it: a short text of letters, digits, "-" and "_" (Electron's ids are numbers). */
const DISPLAY_ID = /^[A-Za-z0-9_-]{1,32}$/;

export function isPanelId(value: unknown): value is PanelId {
  return typeof value === "string" && (PANEL_IDS as readonly string[]).includes(value);
}

export function isSide(value: unknown): value is Side {
  return value === "left" || value === "right";
}

/** The arrangement of a first start: the browser docked on the left at its default width, the palette at its home place. */
export function defaultPanelLayout(): PanelLayout {
  return { left: [{ tabs: ["browser"], active: "browser" }], right: [], widths: { left: null, right: null }, floating: {}, lastDock: {}, lastFloat: {}, windows: {}, lastWindow: {} };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every((k) => keys.includes(k));

const isInt = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function readRect(value: unknown): FloatRect | null {
  if (!isRecord(value) || !onlyKeys(value, ["x", "y", "w", "h"])) return null;
  const { x, y, w, h } = value;
  if (!isInt(x, 0, MAX_COORD) || !isInt(y, 0, MAX_COORD) || !isInt(w, FLOAT_MIN.w, MAX_COORD) || !isInt(h, FLOAT_MIN.h, MAX_COORD)) return null;
  return { x, y, w, h };
}

/** True when a text is the id of a monitor in the stored form. */
export function isDisplayId(value: unknown): value is string {
  return typeof value === "string" && DISPLAY_ID.test(value);
}

function readWindowRect(value: unknown): WindowRect | null {
  if (!isRecord(value) || !onlyKeys(value, ["x", "y", "w", "h", "display"])) return null;
  const { x, y, w, h, display } = value;
  if (!isInt(x, -MAX_SCREEN_COORD, MAX_SCREEN_COORD) || !isInt(y, -MAX_SCREEN_COORD, MAX_SCREEN_COORD) || !isInt(w, FLOAT_MIN.w, MAX_COORD) || !isInt(h, FLOAT_MIN.h, MAX_COORD)) return null;
  if (display === undefined) return { x, y, w, h };
  return isDisplayId(display) ? { x, y, w, h, display } : null;
}

function readSpot(value: unknown): DockSpot | null {
  if (!isRecord(value) || !onlyKeys(value, ["side", "index", "asTab"])) return null;
  const { side, index, asTab } = value;
  if (!isSide(side) || !isInt(index, 0, PANEL_IDS.length) || typeof asTab !== "boolean") return null;
  return { side, index, asTab };
}

function readGroups(value: unknown, seen: Set<PanelId>): DockGroup[] | null {
  if (!Array.isArray(value) || value.length > PANEL_IDS.length) return null;
  const groups: DockGroup[] = [];
  for (const raw of value as unknown[]) {
    if (!isRecord(raw) || !onlyKeys(raw, ["tabs", "active"]) || !Array.isArray(raw.tabs) || raw.tabs.length === 0) return null;
    const tabs: PanelId[] = [];
    for (const tab of raw.tabs as unknown[]) {
      if (!isPanelId(tab) || seen.has(tab)) return null;
      seen.add(tab);
      tabs.push(tab);
    }
    if (!isPanelId(raw.active) || !tabs.includes(raw.active)) return null;
    groups.push({ tabs, active: raw.active });
  }
  return groups;
}

/** A map from panel ids to values read by `read`; null when a key is not a panel or a value is not valid. */
function readPanelMap<T>(value: unknown, read: (raw: unknown) => T | null): Partial<Record<PanelId, T>> | null {
  if (!isRecord(value)) return null;
  const out: Partial<Record<PanelId, T>> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isPanelId(key)) return null;
    const item = read(raw);
    if (item === null) return null;
    out[key] = item;
  }
  return out;
}

const readWidth = (value: unknown): number | null | undefined => (value === null ? null : isInt(value, COLUMN_WIDTH_LIMITS.min, COLUMN_WIDTH_LIMITS.max) ? value : undefined);

/**
 * Reads a stored arrangement. Strict: anything that is not exactly a valid arrangement of this version (unknown fields, a panel twice, a panel
 * that does not exist, a group without tabs, a size out of its limits, no place for the browser) gives null, and the caller uses the default.
 */
export function parsePanelLayout(text: unknown): PanelLayout | null {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_PANEL_LAYOUT_LENGTH) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  // Version 1 had no windows; version 2 always writes both maps.
  if (raw.v === 1) {
    if (!onlyKeys(raw, ["v", "left", "right", "widths", "floating", "lastDock", "lastFloat"])) return null;
  } else if (raw.v === PANEL_LAYOUT_VERSION) {
    if (!onlyKeys(raw, ["v", "left", "right", "widths", "floating", "lastDock", "lastFloat", "windows", "lastWindow"])) return null;
  } else return null;
  const placed = new Set<PanelId>();
  const left = readGroups(raw.left, placed);
  const right = readGroups(raw.right, placed);
  if (!left || !right || left.length + right.length > PANEL_IDS.length) return null;
  if (!isRecord(raw.widths) || !onlyKeys(raw.widths, ["left", "right"])) return null;
  const widthLeft = readWidth(raw.widths.left);
  const widthRight = readWidth(raw.widths.right);
  if (widthLeft === undefined || widthRight === undefined) return null;
  const floating = readPanelMap(raw.floating, readRect);
  const lastDock = readPanelMap(raw.lastDock, readSpot);
  const lastFloat = readPanelMap(raw.lastFloat, readRect);
  const windows = raw.v === 1 ? {} : readPanelMap(raw.windows, readWindowRect);
  const lastWindow = raw.v === 1 ? {} : readPanelMap(raw.lastWindow, readWindowRect);
  if (!floating || !lastDock || !lastFloat || !windows || !lastWindow) return null;
  for (const id of [...Object.keys(floating), ...Object.keys(windows)] as PanelId[]) {
    if (placed.has(id)) return null;
    placed.add(id);
  }
  if (!placed.has("browser")) return null;
  return { left, right, widths: { left: widthLeft, right: widthRight }, floating, lastDock, lastFloat, windows, lastWindow };
}

/** The stored text of an arrangement (parsePanelLayout reads it back to an equal arrangement). */
export function formatPanelLayout(layout: PanelLayout): string {
  return JSON.stringify({
    v: PANEL_LAYOUT_VERSION,
    left: layout.left,
    right: layout.right,
    widths: layout.widths,
    floating: layout.floating,
    lastDock: layout.lastDock,
    lastFloat: layout.lastFloat,
    windows: layout.windows,
    lastWindow: layout.lastWindow,
  });
}

/** True when a stored text is a valid arrangement: the check the settings key list applies to the value of its key. */
export function isPanelLayoutText(value: unknown): boolean {
  return parsePanelLayout(value) !== null;
}
