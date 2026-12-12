// The one source of every line style of the 3D view and the sketch (Konzept 2.6.1, E140): the theme's default for the line type in the mode,
// overridden by what the user set on the settings page "Darstellung → Linien" (stored per theme and mode, prefs/line-styles-schema.ts). The
// renderer's style (viewport/style.ts, styleFromTheme), the custom properties the HTML on top of the view reads (dimension texts, constraint
// symbols, the axis navigator) and the settings page itself all go through the functions here, so no line colour, weight or dash pattern is
// decided anywhere else. Pure: no React, no DOM, tested in Node.
import { LINE_CAPABILITIES, type DashId, type LineOverride, type LineOverrides, type LineStyleId } from "../prefs/line-styles-schema.ts";
import { contrastRatio } from "./contrast.ts";
import { colourVar, dashVar, opacityVar, weightVar } from "./css.ts";
import { getTheme, lineTypeNames, type ColourTokens, type LineTypeName, type Mode, type OpacityName, type ThemeKey } from "./themes.ts";

/** The pattern of each dash style where the theme has none of its own for the line type (px, dash first, as in the theme table). */
export const DASH_PATTERNS: Readonly<Record<DashId, string>> = { solid: "", dashed: "8 5", dotted: "1.5 4", dashdot: "14 4 3 4" };

/** The least contrast of a line against the view colours before the page warns (WCAG 2.x for graphics that carry meaning). */
export const MIN_LINE_CONTRAST = 3;

const numbers = (pattern: string): number[] =>
  pattern
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);

/** Which style a dash pattern of the theme table is: none = solid, two values with a short dash = dotted, four or more = dash-dot, else dashed. */
export function classifyDash(pattern: string): DashId {
  const parts = numbers(pattern);
  if (parts.length === 0) return "solid";
  if (parts.length >= 4) return "dashdot";
  return parts[0]! <= 2 ? "dotted" : "dashed";
}

const isLineType = (id: LineStyleId): id is LineStyleId & LineTypeName => (lineTypeNames as readonly string[]).includes(id);

/** The pattern of a dash style for a line type in a theme: the theme's own pattern when it uses that style for the type, else the general one. */
export function dashPatternOf(themeKey: ThemeKey, id: LineStyleId, dash: DashId): string {
  if (!isLineType(id)) return "";
  const own = getTheme(themeKey).dashes[id];
  return classifyDash(own) === dash ? own : DASH_PATTERNS[dash];
}

/** The values of one line type as the page shows them and the renderer takes them. */
export interface LineValues {
  /** "#rrggbb", lower case. */
  colour: string;
  /** px; null for text and fills. */
  weight: number | null;
  dash: DashId;
  /** The dash pattern for the renderer ("" = solid). */
  pattern: string;
  /** Fill opacity in whole percent; null for line types without a fill. */
  opacity: number | null;
}

/** The theme's own values of a line type in a mode. */
export function lineDefaults(themeKey: ThemeKey, mode: Mode, id: LineStyleId): LineValues {
  const theme = getTheme(themeKey);
  const caps = LINE_CAPABILITIES[id];
  const colour = theme.tokens[mode][id].toLowerCase();
  const pattern = isLineType(id) ? theme.dashes[id] : "";
  return {
    colour,
    weight: caps.weight && isLineType(id) ? theme.weights[id] : null,
    dash: classifyDash(pattern),
    pattern,
    opacity: caps.opacity === null ? null : Math.round(theme.opacity[caps.opacity] * 100),
  };
}

/** The values of a line type with the user's overrides of that theme and mode applied (fields a type does not take are ignored). */
export function lineValues(themeKey: ThemeKey, mode: Mode, overrides: LineOverrides | undefined, id: LineStyleId): LineValues {
  const base = lineDefaults(themeKey, mode, id);
  const own = overrides?.[id];
  if (!own) return base;
  const caps = LINE_CAPABILITIES[id];
  const dash = own.d !== undefined && caps.dashes.includes(own.d) ? own.d : base.dash;
  return {
    colour: own.c ?? base.colour,
    weight: base.weight === null ? null : (own.w ?? base.weight),
    dash,
    pattern: dash === base.dash ? base.pattern : dashPatternOf(themeKey, id, dash),
    opacity: base.opacity === null ? null : (own.o ?? base.opacity),
  };
}

/** Whether the user changed anything on the line type in this theme and mode. */
export const isModified = (overrides: LineOverrides | undefined, id: LineStyleId): boolean => overrides?.[id] !== undefined;

/**
 * The override of a line type after a change: fields equal to the theme's value are dropped, so a value set back by hand counts as unchanged. Returns
 * undefined when nothing is left.
 */
export function normaliseOverride(themeKey: ThemeKey, mode: Mode, id: LineStyleId, entry: LineOverride): LineOverride | undefined {
  const base = lineDefaults(themeKey, mode, id);
  const caps = LINE_CAPABILITIES[id];
  const out: LineOverride = {};
  if (entry.c !== undefined && entry.c.toLowerCase() !== base.colour) out.c = entry.c.toLowerCase();
  if (entry.w !== undefined && caps.weight && base.weight !== null && Math.abs(entry.w - base.weight) > 1e-9) out.w = entry.w;
  if (entry.d !== undefined && caps.dashes.includes(entry.d) && entry.d !== base.dash) out.d = entry.d;
  if (entry.o !== undefined && base.opacity !== null && entry.o !== base.opacity) out.o = entry.o;
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The theme's colours, weights, dash patterns and fill opacities of a mode with the user's line styles applied: what the renderer reads. */
export interface ThemeLook {
  tokens: ColourTokens;
  weights: Record<LineTypeName, number>;
  dashes: Record<LineTypeName, string>;
  opacity: Record<OpacityName, number>;
}

export function themeLook(themeKey: ThemeKey, mode: Mode, overrides?: LineOverrides): ThemeLook {
  const theme = getTheme(themeKey);
  const look: ThemeLook = { tokens: { ...theme.tokens[mode] }, weights: { ...theme.weights }, dashes: { ...theme.dashes }, opacity: { ...theme.opacity } };
  if (!overrides) return look;
  for (const id of Object.keys(overrides) as LineStyleId[]) {
    const values = lineValues(themeKey, mode, overrides, id);
    look.tokens[id] = values.colour;
    // A colour of its own for "fully constrained" holds for both choices of the sketch settings (green and blue): the user's colour wins.
    if (id === "sketchFull" && overrides[id]?.c !== undefined) look.tokens.sketchFullBlue = values.colour;
    if (isLineType(id)) {
      if (values.weight !== null) look.weights[id] = values.weight;
      look.dashes[id] = values.pattern;
    }
    const opacityKey = LINE_CAPABILITIES[id].opacity;
    if (opacityKey !== null && values.opacity !== null) look.opacity[opacityKey] = values.opacity / 100;
  }
  return look;
}

/** The contrast of a line colour against the view of the theme in the mode: the worse of the two ends of the view's gradient. */
export function lineContrast(colour: string, themeKey: ThemeKey, mode: Mode): number {
  const tokens = getTheme(themeKey).tokens[mode];
  return Math.min(contrastRatio(colour, tokens.viewport), contrastRatio(colour, tokens.viewport2));
}

/** The view colour of the theme in the mode (the background the page's samples and its preview are drawn on). */
export const viewColour = (themeKey: ThemeKey, mode: Mode): string => getTheme(themeKey).tokens[mode].viewport;

/**
 * The custom properties of the line types the user changed (colour, weight, dash, opacity), for the HTML on top of the 3D view that reads them
 * (dimension texts, constraint symbols, the measure layer, the palette's state samples). Unchanged line types are not listed: the stylesheet of the
 * theme has them.
 */
export function lineCssVars(themeKey: ThemeKey, mode: Mode, overrides: LineOverrides | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!overrides) return out;
  for (const id of Object.keys(overrides) as LineStyleId[]) {
    const values = lineValues(themeKey, mode, overrides, id);
    out[colourVar(id)] = values.colour;
    if (id === "sketchFull" && overrides[id]?.c !== undefined) out[colourVar("sketchFullBlue")] = values.colour;
    if (values.weight !== null) out[weightVar(id)] = String(values.weight);
    if (isLineType(id)) out[dashVar(id)] = values.pattern === "" ? "none" : values.pattern;
    const opacityKey = LINE_CAPABILITIES[id].opacity;
    if (opacityKey !== null && values.opacity !== null) out[opacityVar(opacityKey)] = String(values.opacity / 100);
  }
  return out;
}
