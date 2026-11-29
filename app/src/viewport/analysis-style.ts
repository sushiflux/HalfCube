// What the analysis displays are drawn with, from the active theme: the lines of the curvature comb (teeth and envelope). The colour is
// searched per theme and mode from a short list, so it keeps 3:1 (4.5:1 in the High contrast theme) against the view colours and the
// three face colours of a body, the surfaces a comb lies on or in front of. The zebra and curvature colours are fixed (analysis-math.ts):
// they are what the analysis measures and must not follow the theme.
import { COMB_CANDIDATES } from "../theme/analysis-colours.ts";
import { contrastRatio } from "../theme/contrast.ts";
import { getTheme, type Mode, type ThemeKey } from "../theme/themes.ts";
import type { LineStyle } from "./style.ts";

export interface AnalysisStyle {
  /** The teeth of a curvature comb. */
  combTooth: LineStyle;
  /** The line through the tips of the teeth. */
  combEnvelope: LineStyle;
}

/** The smallest contrast ratio of a colour against the given backgrounds. */
export const worstContrast = (colour: string, backgrounds: readonly string[]): number => Math.min(...backgrounds.map((b) => contrastRatio(colour, b)));

/** The comb colour of a theme in a mode and the backgrounds it was chosen against (the view colours and the three body face colours). */
export function combColour(themeKey: ThemeKey, mode: Mode): { colour: string; backgrounds: string[]; target: number } {
  const theme = getTheme(themeKey);
  const t = theme.tokens[mode];
  const backgrounds = [t.viewport, t.viewport2, t.faceTop, t.faceLeft, t.faceRight];
  const target = theme.highContrast ? 4.5 : 3;
  const list = COMB_CANDIDATES[mode];
  const colour = list.find((c) => worstContrast(c, backgrounds) >= target) ?? list[list.length - 1]!;
  return { colour, backgrounds, target };
}

export function analysisStyle(themeKey: ThemeKey, mode: Mode): AnalysisStyle {
  const theme = getTheme(themeKey);
  const { colour } = combColour(themeKey, mode);
  const width = theme.weights.bodyEdge;
  return {
    combTooth: { color: colour, width: Math.max(1, width * 0.75), dash: [] },
    combEnvelope: { color: colour, width, dash: [] },
  };
}
