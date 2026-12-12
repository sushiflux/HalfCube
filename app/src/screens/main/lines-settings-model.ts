// What the settings page "Darstellung → Linien" (E140, mockup 44 variant 2) shows besides the line values themselves: the groups of its list, the line
// types whose contrast is too low, the theme colours offered as swatches, why a dash style cannot be chosen, and the ratio as the page writes it.
// Pure functions, tested in Node; the line values come from theme/line-styles.ts.
import { LINE_CAPABILITIES, LINE_GROUP_IDS, LINE_STYLE_IDS, type LineGroupId, type LineOverrides, type LineStyleId } from "../../prefs/line-styles-schema.ts";
import { lineContrast, lineDefaults, lineValues, MIN_LINE_CONTRAST } from "../../theme/line-styles.ts";
import { getTheme, type ColourTokenName, type Mode, type ThemeKey } from "../../theme/themes.ts";

/** The list in its groups, in the page's order. */
export const LINE_GROUPS: readonly { id: LineGroupId; lines: readonly LineStyleId[] }[] = LINE_GROUP_IDS.map((id) => ({ id, lines: LINE_STYLE_IDS.filter((line) => LINE_CAPABILITIES[line].group === id) }));

/** The test id of a line type's row in the list (the row the command search brings into view). */
export const lineRowTestId = (id: LineStyleId): string => `setting-line-${id}`;

/** The line type of a row's test id, or null for any other row. */
export function lineOfRow(row: string): LineStyleId | null {
  const id = row.startsWith("setting-line-") ? row.slice("setting-line-".length) : "";
  return (LINE_STYLE_IDS as readonly string[]).includes(id) ? (id as LineStyleId) : null;
}

/** Whether a line type's colour has less contrast than MIN_LINE_CONTRAST against the view of the theme in the mode. */
export function isLowContrast(themeKey: ThemeKey, mode: Mode, overrides: LineOverrides | undefined, id: LineStyleId): boolean {
  return lineContrast(lineValues(themeKey, mode, overrides, id).colour, themeKey, mode) < MIN_LINE_CONTRAST;
}

/** The line types below the contrast limit, in the page's order. */
export const lowContrastLines = (themeKey: ThemeKey, mode: Mode, overrides: LineOverrides | undefined): LineStyleId[] =>
  LINE_STYLE_IDS.filter((id) => isLowContrast(themeKey, mode, overrides, id));

/** The theme's own colours offered as swatches (each colour once, at most 15), in a fixed order of tokens. */
const SWATCH_TOKENS: readonly ColourTokenName[] = ["primary", "accent1", "accent2", "sketchFull", "sketchOver", "construction", "centre", "dimLine", "hover", "selection", "datum", "axisX", "axisY", "axisZ", "text", "muted"];
export const MAX_SWATCHES = 15;

export function swatchColours(themeKey: ThemeKey, mode: Mode): string[] {
  const tokens = getTheme(themeKey).tokens[mode];
  const out: string[] = [];
  for (const token of SWATCH_TOKENS) {
    const colour = tokens[token].toLowerCase();
    if (!out.includes(colour)) out.push(colour);
  }
  return out.slice(0, MAX_SWATCHES);
}

/** Why the dash style of a line type cannot be chosen (the key of the reason under main.lines.why), or null when it can. */
export type DashReason = "sketch" | "dimLine" | "constraint" | "text" | "fill" | "edges" | "grid" | "theme";

const DASH_REASON: Partial<Record<LineStyleId, DashReason>> = {
  sketchUnder: "sketch",
  sketchFull: "sketch",
  sketchOver: "sketch",
  dimLine: "dimLine",
  constraint: "constraint",
  dimText: "text",
  profileFill: "fill",
  bodyEdge: "edges",
  silhouette: "edges",
  gridMajor: "grid",
  gridMinor: "grid",
};

export function dashReason(id: LineStyleId): DashReason | null {
  if (LINE_CAPABILITIES[id].dashes.length > 0) return null;
  // The others without a choice (origin axes and planes, construction geometry, highlights, error) keep the theme's own dash style.
  return DASH_REASON[id] ?? "theme";
}

/** Whether the locked dash style has a style at all (text and fills have none, the others keep the theme's one). */
export const hasDash = (id: LineStyleId): boolean => id !== "dimText" && id !== "profileFill";

/** The theme's dash style of a line type (what a locked dash control shows). */
export const lockedDash = (themeKey: ThemeKey, mode: Mode, id: LineStyleId) => lineDefaults(themeKey, mode, id).dash;

/** A contrast ratio as the page writes it: one decimal, with the decimal comma in German. */
export function formatRatio(ratio: number, decimalComma: boolean): string {
  const text = (Math.floor(ratio * 10) / 10).toFixed(1);
  return decimalComma ? text.replace(".", ",") : text;
}

/** A weight as the page writes it: one decimal, with the decimal comma in German. */
export const formatWeight = (weight: number, decimalComma: boolean): string => {
  const text = (Math.round(weight * 10) / 10).toFixed(1);
  return decimalComma ? text.replace(".", ",") : text;
};

/** The line type after an arrow key in the list: up and down move by one and stop at the ends; Home and End go to the first and the last. */
export function stepLine(current: LineStyleId, key: string): LineStyleId | null {
  const i = LINE_STYLE_IDS.indexOf(current);
  if (key === "ArrowDown") return LINE_STYLE_IDS[Math.min(LINE_STYLE_IDS.length - 1, i + 1)]!;
  if (key === "ArrowUp") return LINE_STYLE_IDS[Math.max(0, i - 1)]!;
  if (key === "Home") return LINE_STYLE_IDS[0];
  if (key === "End") return LINE_STYLE_IDS[LINE_STYLE_IDS.length - 1]!;
  return null;
}

/** A typed weight: a number from WEIGHT_MIN to WEIGHT_MAX (comma or point), rounded to the step; null when the text is no such number. */
export function readWeight(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  if (text.trim() === "" || !Number.isFinite(n) || n < 0.5 || n > 6) return null;
  return Math.round(n * 10) / 10;
}

/** A typed opacity: a whole number from 0 to 100; null otherwise. */
export function readOpacity(text: string): number | null {
  const t = text.trim().replace(/\s*%$/, "");
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n <= 100 ? n : null;
}
