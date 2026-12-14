// The user's own line styles (settings dialog, "Darstellung → Linien") as they are stored in the settings file, and the strict
// check of a stored value. Kept free of imports: the settings key list (prefs/setting-keys.ts) uses the check, and the preload bundle and the Electron
// main process include that list, so the main process refuses every value the page could not read back.
//
// One key per colour theme and mode ("lines.praezision.light"). Its value holds only what the user changed: per line type a colour, a weight, a dash
// style and an opacity, each only where that line type takes it (sketch lines never take a dash style). A line type without a change is not in
// the value, and a theme and mode without any change has no key at all.

/** The line types of the settings page, in the order of the page: 16 of the 3D view, 10 of the sketch. Each id is the theme's colour token of the same name. */
export const LINE_STYLE_IDS = [
  "bodyEdge",
  "silhouette",
  "hiddenEdge",
  "isocurveU",
  "isocurveV",
  "gridMajor",
  "gridMinor",
  "axisX",
  "axisY",
  "axisZ",
  "plane",
  "datum",
  "curve3d",
  "selection",
  "hover",
  "error",
  "sketchUnder",
  "sketchFull",
  "sketchOver",
  "construction",
  "centre",
  "dimLine",
  "dimText",
  "constraint",
  "projected",
  "profileFill",
] as const;
export type LineStyleId = (typeof LINE_STYLE_IDS)[number];

/** The dash styles a line can take. The pattern of each is the theme's own one where the theme uses that style for the line type (themes.ts). */
export const DASH_IDS = ["solid", "dashed", "dotted", "dashdot"] as const;
export type DashId = (typeof DASH_IDS)[number];

/** The groups of the page's list. */
export const LINE_GROUP_IDS = ["body", "grid", "datum", "highlight", "sketch"] as const;
export type LineGroupId = (typeof LINE_GROUP_IDS)[number];

/** What a line type takes besides its colour. */
export interface LineCapabilities {
  group: LineGroupId;
  /** A line weight in px (text and fills have none). */
  weight: boolean;
  /** The fill opacity of the theme that belongs to the line type (planes, highlights, profiles), or null. */
  opacity: "plane" | "datumFill" | "selection" | "hover" | "profileFill" | null;
  /** The dash styles the user may choose; empty: the dash style is fixed (the theme's own) and the page says why. */
  dashes: readonly DashId[];
}

export const LINE_CAPABILITIES: Readonly<Record<LineStyleId, LineCapabilities>> = {
  bodyEdge: { group: "body", weight: true, opacity: null, dashes: [] },
  silhouette: { group: "body", weight: true, opacity: null, dashes: [] },
  hiddenEdge: { group: "body", weight: true, opacity: null, dashes: ["dashed", "dotted", "solid"] },
  isocurveU: { group: "body", weight: true, opacity: null, dashes: ["solid", "dashed"] },
  isocurveV: { group: "body", weight: true, opacity: null, dashes: ["solid", "dashed"] },
  gridMajor: { group: "grid", weight: true, opacity: null, dashes: [] },
  gridMinor: { group: "grid", weight: true, opacity: null, dashes: [] },
  axisX: { group: "grid", weight: true, opacity: null, dashes: [] },
  axisY: { group: "grid", weight: true, opacity: null, dashes: [] },
  axisZ: { group: "grid", weight: true, opacity: null, dashes: [] },
  plane: { group: "grid", weight: true, opacity: "plane", dashes: [] },
  datum: { group: "datum", weight: true, opacity: "datumFill", dashes: [] },
  // The 3D curves: solid, a halo in the view colour keeps them apart from what they lie on.
  curve3d: { group: "datum", weight: true, opacity: null, dashes: [] },
  selection: { group: "highlight", weight: true, opacity: "selection", dashes: [] },
  hover: { group: "highlight", weight: true, opacity: "hover", dashes: [] },
  error: { group: "highlight", weight: true, opacity: null, dashes: [] },
  sketchUnder: { group: "sketch", weight: true, opacity: null, dashes: [] },
  sketchFull: { group: "sketch", weight: true, opacity: null, dashes: [] },
  sketchOver: { group: "sketch", weight: true, opacity: null, dashes: [] },
  construction: { group: "sketch", weight: true, opacity: null, dashes: ["dashed", "dashdot", "dotted"] },
  centre: { group: "sketch", weight: true, opacity: null, dashes: ["dashdot", "dashed"] },
  dimLine: { group: "sketch", weight: true, opacity: null, dashes: [] },
  dimText: { group: "sketch", weight: false, opacity: null, dashes: [] },
  constraint: { group: "sketch", weight: true, opacity: null, dashes: [] },
  projected: { group: "sketch", weight: true, opacity: null, dashes: ["dotted", "dashed", "dashdot"] },
  profileFill: { group: "sketch", weight: false, opacity: "profileFill", dashes: [] },
};

/** The weight range in px (at the 1600 x 900 design size, like the theme's weights) and its step. */
export const WEIGHT_MIN = 0.5;
export const WEIGHT_MAX = 6;
export const WEIGHT_STEP = 0.1;

/** The colour themes and modes a set of line styles is stored for (the same keys as theme/themes.ts; a unit test compares them). */
export const LINE_THEME_KEYS = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
export const LINE_MODES = ["light", "dark"] as const;
export type LineThemeKey = (typeof LINE_THEME_KEYS)[number];
export type LineMode = (typeof LINE_MODES)[number];

/** The key of the line styles of a theme and mode in the settings file. */
export const lineStylesKey = (theme: LineThemeKey, mode: LineMode): string => `lines.${theme}.${mode}`;

/** Every key of the line styles (14: seven themes, light and dark). */
export const LINE_STYLES_KEYS: readonly string[] = LINE_THEME_KEYS.flatMap((theme) => LINE_MODES.map((mode) => lineStylesKey(theme, mode)));

/** What the user changed on one line type. Absent fields keep the theme's value. */
export interface LineOverride {
  /** Colour, "#rrggbb" in lower case. */
  c?: string;
  /** Weight in px, WEIGHT_MIN to WEIGHT_MAX in steps of WEIGHT_STEP. */
  w?: number;
  /** Dash style, one of the line type's allowed styles. */
  d?: DashId;
  /** Fill opacity in whole percent, 0 to 100. */
  o?: number;
}

export type LineOverrides = Partial<Record<LineStyleId, LineOverride>>;

/** The longest stored text: every line type with every field at its longest, with the JSON around it. */
export const MAX_LINE_STYLES_LENGTH = 2048;

const COLOUR = /^#[0-9a-f]{6}$/;
const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

export const isLineStyleId = (id: unknown): id is LineStyleId => typeof id === "string" && (LINE_STYLE_IDS as readonly string[]).includes(id);
export const isDashId = (id: unknown): id is DashId => typeof id === "string" && (DASH_IDS as readonly string[]).includes(id);
export const isLineColour = (value: unknown): value is string => typeof value === "string" && COLOUR.test(value);

/** A weight the page can store: a number in range on the 0.1 grid. */
export function isLineWeight(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < WEIGHT_MIN || value > WEIGHT_MAX) return false;
  return Math.abs(Math.round(value * 10) - value * 10) < 1e-9;
}

export const isLineOpacity = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;

/** Whether one stored entry is valid for its line type: only the fields the type takes, each valid, at least one. */
function isOverride(id: LineStyleId, raw: unknown): raw is LineOverride {
  if (!isPlain(raw)) return false;
  const caps = LINE_CAPABILITIES[id];
  const keys = Object.keys(raw);
  if (keys.length === 0) return false;
  for (const key of keys) {
    const value = raw[key];
    if (key === "c") {
      if (!isLineColour(value)) return false;
    } else if (key === "w") {
      if (!caps.weight || !isLineWeight(value)) return false;
    } else if (key === "d") {
      if (!isDashId(value) || !caps.dashes.includes(value)) return false;
    } else if (key === "o") {
      if (caps.opacity === null || !isLineOpacity(value)) return false;
    } else {
      return false;
    }
  }
  return true;
}

/** The overrides of a stored text, or null when the text is not a valid value (a damaged value is ignored, never repaired). */
export function parseLineOverrides(text: string | undefined): LineOverrides | null {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_LINE_STYLES_LENGTH) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlain(raw)) return null;
  const ids = Object.keys(raw);
  if (ids.length === 0) return null;
  const out: LineOverrides = {};
  for (const id of ids) {
    if (!isLineStyleId(id) || !isOverride(id, raw[id])) return null;
    out[id] = { ...raw[id] };
  }
  return out;
}

/** Whether the text is a valid stored value (the rule the settings file applies to the line style keys). */
export const isLineStylesText = (text: string): boolean => parseLineOverrides(text) !== null;

/** The text to store, in the page's order of line types and fields; null when nothing is changed (the key is then removed). */
export function formatLineOverrides(overrides: LineOverrides): string | null {
  const out: Record<string, LineOverride> = {};
  for (const id of LINE_STYLE_IDS) {
    const entry = overrides[id];
    if (!entry) continue;
    const clean: LineOverride = {};
    if (entry.c !== undefined) clean.c = entry.c;
    if (entry.w !== undefined) clean.w = entry.w;
    if (entry.d !== undefined) clean.d = entry.d;
    if (entry.o !== undefined) clean.o = entry.o;
    if (Object.keys(clean).length > 0) out[id] = clean;
  }
  return Object.keys(out).length === 0 ? null : JSON.stringify(out);
}
