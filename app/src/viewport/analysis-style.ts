// What the analysis displays are drawn with, from the active theme: the lines of the curvature comb (teeth and envelope)
// and the closed cuts of a section. The comb colour is
// searched per theme and mode from a short list, so it keeps 3:1 (4.5:1 in the High contrast theme) against the view colours and the
// three face colours of a body, the surfaces a comb lies on or in front of. The zebra and curvature colours are fixed (analysis-math.ts):
// they are what the analysis measures and must not follow the theme.
import { COMB_CANDIDATES, SECTION_SHARES } from "../theme/analysis-colours.ts";
import { contrastRatio, mixOverSurface, parseHex } from "../theme/contrast.ts";
import { groupColours } from "../theme/group-colours.ts";
import { getTheme, type Mode, type ThemeKey } from "../theme/themes.ts";
import type { LineStyle } from "./style.ts";

export interface AnalysisStyle {
  /** The teeth of a curvature comb. */
  combTooth: LineStyle;
  /** The line through the tips of the teeth. */
  combEnvelope: LineStyle;
  /** The marks at points (analysis-marker.ts): the theme's own text, muted-text and view colours, so the contrast of every theme carries over. */
  marker: MarkerStyle;
  section: SectionStyle;
  /** The colours of things that only have to be told apart, in turn (the face groups of a mesh). */
  groups: readonly string[];
}

/** The look of a section: the closed cuts of the bodies, the line around them and the frame of the plane with its arrow. */
export interface SectionStyle {
  /** The tints in turn, one per body: the colour of the closed cut and of the hatching on it. */
  caps: readonly { fill: string; hatch: string }[];
  /** The line around a closed cut. */
  edge: LineStyle;
  /** The frame of the plane at rest and while its arrow is under the pointer or dragged. */
  frame: LineStyle;
  frameHover: LineStyle;
  /** The light fill of the plane, 0..1 as in CSS, in the colour of the frame. */
  planeOpacity: number;
  /** The weight of the arrow at rest and under the pointer. */
  arrowWidth: number;
  arrowHoverWidth: number;
}

/** The colours of the marks at points and of the text card beside them. */
export interface MarkerStyle {
  /** The mark itself, its ring and the first line of a card: the theme's text colour. */
  ink: string;
  /** The further lines of a card. */
  muted: string;
  /** What lies under the mark and the card: the colour of the view. */
  ground: string;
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

/**
 * The two colours of closed cuts: the theme's two tints over the face colour that is furthest from the edges, each as strong as the line around the cut still
 * keeps 3:1 against it. A theme whose two tints are nearly the same gets the second one paler, so two bodies that touch can be told apart.
 */
export function capFills(themeKey: ThemeKey, mode: Mode): readonly [string, string] {
  const t = getTheme(themeKey).tokens[mode];
  const ground = [t.faceTop, t.faceLeft, t.faceRight].reduce((best, face) => (contrastRatio(t.bodyEdge, face) > contrastRatio(t.bodyEdge, best) ? face : best));
  const fill = (tint: string, most: number): string => {
    let share = most;
    while (share > 0.1 && contrastRatio(t.bodyEdge, mixOverSurface(tint, ground, share)) < 3) share -= 0.02;
    return mixOverSurface(tint, ground, share);
  };
  const first = fill(t.primary, SECTION_SHARES.capTint);
  const second = fill(t.accent2, SECTION_SHARES.capTint);
  return [first, colourDistance(first, second) >= SECTION_SHARES.apart ? second : mixOverSurface(second, ground, SECTION_SHARES.capTint)];
}

/** How far two colours are apart, as the distance of their sRGB values (0..441). */
export function colourDistance(a: string, b: string): number {
  const [p, q] = [parseHex(a), parseHex(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/**
 * The colour of the hatching on a closed cut: the edge colour of the theme over the tint of the cut, as pale as it can be while it keeps 3:1 against the tint (a
 * drawing's hatching is read at once). The edge colour itself keeps 3:1 against every tint (capFills), so there is always such a share.
 */
export function hatchColour(edge: string, fill: string): string {
  let share: number = SECTION_SHARES.hatch;
  while (share < 1 && contrastRatio(mixOverSurface(edge, fill, share), fill) < HATCH_CONTRAST) share = Math.min(1, share + 0.02);
  return mixOverSurface(edge, fill, share);
}

/** What the hatching keeps against the tint of the cut: 3:1 and a little more, as the lines are thin and soften at their edges. */
const HATCH_CONTRAST = 3.1;

export function analysisStyle(themeKey: ThemeKey, mode: Mode): AnalysisStyle {
  const theme = getTheme(themeKey);
  const t = theme.tokens[mode];
  const { colour } = combColour(themeKey, mode);
  const width = theme.weights.bodyEdge;
  return {
    combTooth: { color: colour, width: Math.max(1, width * 0.75), dash: [] },
    combEnvelope: { color: colour, width, dash: [] },
    groups: groupColours(themeKey, mode),
    marker: { ink: theme.tokens[mode].text, muted: theme.tokens[mode].muted, ground: theme.tokens[mode].viewport },
    section: {
      caps: capFills(themeKey, mode).map((fill) => ({ fill, hatch: hatchColour(t.bodyEdge, fill) })),
      edge: { color: t.bodyEdge, width, dash: [] },
      frame: { color: t.plane, width: 1.4, dash: [] },
      frameHover: { color: t.hover, width: 2.4, dash: [] },
      planeOpacity: SECTION_SHARES.plane,
      arrowWidth: 2.2,
      arrowHoverWidth: 3.6,
    },
  };
}
