// What the viewport draws with: colours, line weights, dash patterns and fill opacities. The renderer owns no colour and
// no weight of its own; everything comes from a ViewportStyle, which is derived from the active theme and the user's line styles of that theme and
// mode (theme/line-styles.ts is the one source of the line values).
import type { LineOverrides } from "../prefs/line-styles-schema.ts";
import { themeLook } from "../theme/line-styles.ts";
import { getTheme, lineTypeNames, sharedOpacity, viewportDesign, type LineTypeName, type Mode, type OpacityName, type ThemeKey, type ViewportLighting } from "../theme/themes.ts";
import { analysisStyle, type AnalysisStyle } from "./analysis-style.ts";
import { bandColour } from "./sketch/band-colour.ts";

/** The line kinds of the 3D view, named like the theme tokens (sketchUnder, bodyEdge, gridMajor, axisX, selection ...). */
export type LineKind = LineTypeName;
export const lineKinds: readonly LineKind[] = lineTypeNames;

export interface LineStyle {
  /** CSS colour, "#rrggbb". */
  color: string;
  /** Width in CSS pixels. */
  width: number;
  /** Dash pattern in CSS pixels, dash first: [8, 5] or [14, 4, 3, 4]. Empty = solid. */
  dash: readonly number[];
}

export interface ViewportStyle {
  /** Clear colour of the view. */
  background: string;
  /** Surface colours of a body: lit from above, side, in shade. The base colour of the shaded body is `top`. */
  body: { top: string; left: string; right: string };
  lines: Record<LineKind, LineStyle>;
  /** Fill opacities (0..1, encoded as in CSS) of the theme (see opacityNames): origin planes, selection, hover, profiles, sketch fills. */
  opacity: Record<OpacityName, number>;
  /**
   * The sketch layer's values that are no line kind: the alternative colour of fully constrained geometry (token sketchFullBlue),
   * the colour of a tool's rubber band (the theme's primary colour), the colours of the live dimensions of a shape being drawn (the
   * other values, and a wrong value in the error line colour; the active one uses `preview`), the colour of dimension texts, the
   * colours of the inner band of determined regions (searched per theme and mode so the contour line stays readable on it, see
   * sketch/band-colour.ts), and the auxiliary lines and pixel sizes of the layer (origin cross, guides, hints, points, halos, band).
   */
  sketch: {
    fullBlue: string;
    preview: string;
    liveQuiet: string;
    liveInvalid: string;
    dimText: string;
    band: { green: string; blue: string; under: string };
    /** Width of the inner band (CSS px) and its opacity; opacity of the full fill. */
    bandWidthPx: number;
    bandOpacity: number;
    fillOpacity: number;
    /** The origin cross: its line, and the length of each arm in CSS px. */
    originCross: LineStyle;
    originCrossPx: number;
    /** Guide lines and hint strokes of a tool preview. */
    guide: LineStyle;
    /** The thin dashed extension hints of an imagined sharp corner (from the ends of a rounding to the corner). */
    extension: LineStyle;
    /** The thin dashed guides of a dimension that is dragged: what its number rests on (the colour of dimension texts, a dash of its own). */
    dimensionGuide: LineStyle;
    hint: LineStyle;
    /** Sketch points: disc radius and ring stroke; the halo of a hovered or selected point. CSS px. */
    pointRadiusPx: number;
    pointStrokePx: number;
    pointHaloRadiusPx: number;
    /** The translucent band on a hovered or selected line (full width, CSS px) and its opacity (also of the point halos). */
    haloWidthPx: number;
    haloOpacity: number;
  };
  /**
   * The preview of a command (the extrude body before OK): a translucent tint in the theme's primary colour with a dashed edge
   * in the same colour (extrude preview). The primary colour has at least 3:1 against the view colour and
   * the lit top of a body in every theme and mode (tested), so the edges read over both the body and the grid.
   */
  preview: {
    fill: string;
    fillOpacity: number;
    edge: LineStyle;
    /** A preview body drawn as an outline only (a copy left out of a pattern): no fill, the same colour and weight as `edge` in a finer dash. */
    outlineEdge: LineStyle;
  };
  /**
   * The flat fills of pickable profiles (extrude command). At rest the fill uses the profile colour, hovered and selected ones use the
   * hover and selection colours at a higher opacity plus an outline in the line style of that state, so the three states differ in
   * colour or strength, not by a faint change (tested). Opacities are the encoded ones (as in CSS); the renderer corrects them for
   * its linear blending.
   */
  profile: {
    rest: { color: string; opacity: number };
    hover: { color: string; opacity: number; outline: LineStyle };
    selected: { color: string; opacity: number; outline: LineStyle };
  };
  /**
   * The extrude arrow: its colour at rest, its colour while hovered or dragged, the colour of the halo around it (the view colour:
   * it keeps the arrow apart from the tinted preview it points through), its shaft width and head size in CSS pixels (constant on
   * the screen), how far the halo reaches beyond it, and how much the head grows and the shaft widens under the pointer.
   */
  handle: {
    color: string;
    hoverColor: string;
    halo: string;
    width: number;
    headLengthPx: number;
    headRadiusPx: number;
    haloPx: number;
    hoverGrow: number;
    hoverExtraWidth: number;
  };
  /** The origin axes: share of the line weight at rest and the opacity there; width factor and fade boost under the pointer. */
  axis: AxisLookValues;
  /** The dashed part of an origin axis (see ViewportDesign.axisDash). */
  axisDashed: AxisDashedValues;
  /** The origin planes in their three states, from the theme's plane values (see ViewportDesign.planeChooseFactor). */
  plane: Record<PlaneState, PlaneLook>;
  /** Construction planes, axes and points (construction.ts): the look values of the theme; the colour, weight and dash are the line kind "datum". */
  datum: DatumLookValues;
  /** The cosmetic thread (thread-cosmetic.ts): the colour and weight of its fine lines and the gap of its open three-quarter circle in degrees. */
  thread: { color: string; width: number; gapDegrees: number };
  /** The origin point: a disc in the body-edge colour inside a ring in the view colour. Sizes in CSS px. */
  originPoint: { radiusPx: number; haloRadiusPx: number; color: string; haloColor: string; haloOpacity: number };
  /** Light strengths, surface roughness, exposure and the ground shadow of the shaded bodies, for the theme's mode. */
  lighting: ViewportLighting;
  /** The lines of the curvature comb (analysis-style.ts). */
  analysis: AnalysisStyle;
}

/** The theme's values for construction geometry (ViewportDesign.datum*), as the renderer and construction.ts take them. */
export interface DatumLookValues {
  /** Fill of a plane at rest, and what hover and selection add to it (0..1, encoded as in CSS). */
  fillOpacity: number;
  hoverFillAdd: number;
  selectedFillAdd: number;
  /** Line weight factors under the pointer and when selected. */
  hoverWidthFactor: number;
  selectedWidthFactor: number;
  /** A plane's frame and corner brackets as shares of the line weight; a bracket arm as a share of its edge. */
  planeFrameFactor: number;
  bracketFactor: number;
  bracketShare: number;
  /** Half length of an axis end tick and half diagonal of a point's rhombus (CSS px). */
  tickPx: number;
  rhombusPx: number;
  /** Fill of a point's rhombus at rest (hover and selection add the same as for a plane). */
  pointFillOpacity: number;
  /** The part of an axis inside a body: opacity share and dash pattern. */
  hiddenOpacity: number;
  hiddenDash: readonly number[];
}

/** The three states of an origin plane: quiet at rest, stronger while a sketch plane is chosen, strongest under the pointer. */
export type PlaneState = "rest" | "choose" | "hover";

export interface PlaneLook {
  /** Fill opacity (0..1, encoded as in CSS). */
  fillOpacity: number;
  /** Frame width (CSS px) and opacity. */
  lineWidth: number;
  lineOpacity: number;
}

/** The dashed part of an origin axis: pattern (px), width as a share of the solid part's, opacity of the negative half (rest, pointer). */
export interface AxisDashedValues {
  dash: readonly number[];
  widthFactor: number;
  negativeOpacity: number;
  negativeHoverOpacity: number;
}

/** How the origin axes are drawn from their line style (see axis-style.ts). */
export interface AxisLookValues {
  restWidthFactor: number;
  restOpacity: number;
  hoverWidthFactor: number;
  hoverFadeBoost: number;
}

/** "8 5" -> [8, 5]; "" and "none" -> []. Values that are not positive numbers are dropped. */
export function parseDash(text: string): number[] {
  const t = text.trim();
  if (t === "" || t === "none") return [];
  const parts = t.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  // Like SVG: an odd number of values repeats once, so "5" is 5 on, 5 off.
  return parts.length % 2 === 1 ? [...parts, ...parts] : parts;
}

// The values every theme starts from, for code that has no style at hand (pure helpers and their tests). The renderer never
// uses these: it reads the ViewportStyle of the active theme.
export const PREVIEW_FILL_OPACITY = sharedOpacity.previewFill;
export const PREVIEW_EDGE_DASH: readonly number[] = parseDash(viewportDesign.previewEdgeDash);
export const PROFILE_REST_OPACITY = sharedOpacity.profileFill;
export const PROFILE_HOVER_OPACITY = sharedOpacity.profileHover;
export const PROFILE_SELECTED_OPACITY = sharedOpacity.profileSelected;
export const HANDLE_WIDTH_PX = viewportDesign.handleWidth;
export const HANDLE_HEAD_LENGTH_PX = viewportDesign.handleHeadLength;
export const HANDLE_HEAD_RADIUS_PX = viewportDesign.handleHeadRadius;
export const HANDLE_HALO_PX = viewportDesign.handleHalo;

/**
 * The viewport style of a theme in light or dark mode, with the user's line styles of that theme and mode (the settings page "Darstellung → Linien")
 * applied: colours, weights, dash patterns and fill opacities of the line types come from theme/line-styles.ts, never from the theme alone.
 */
export function styleFromTheme(themeKey: ThemeKey, mode: Mode, overrides?: LineOverrides): ViewportStyle {
  const theme = getTheme(themeKey);
  const look = themeLook(themeKey, mode, overrides);
  const tokens = look.tokens;
  const d = theme.viewport;
  const o = look.opacity;
  const lines = {} as Record<LineKind, LineStyle>;
  for (const kind of lineKinds) {
    // Every line kind has a colour token of the same name.
    const color = (tokens as Record<string, string>)[kind];
    if (color === undefined) throw new Error(`The theme "${themeKey}" has no colour for the line kind "${kind}".`);
    lines[kind] = { color, width: look.weights[kind], dash: parseDash(look.dashes[kind]) };
  }
  const analysis = analysisStyle(themeKey, mode);
  return {
    background: tokens.viewport,
    body: { top: tokens.faceTop, left: tokens.faceLeft, right: tokens.faceRight },
    lines,
    opacity: { ...o },
    sketch: {
      fullBlue: tokens.sketchFullBlue,
      preview: tokens.primary,
      liveQuiet: tokens.muted,
      // A value that cannot be taken is drawn in the colour of the error line kind.
      liveInvalid: lines.error.color,
      dimText: tokens.dimText,
      band: {
        green: bandColour(tokens.sketchFull, [tokens.viewport, tokens.viewport2], theme.highContrast, o.sketchBand),
        blue: bandColour(tokens.sketchFullBlue, [tokens.viewport, tokens.viewport2], theme.highContrast, o.sketchBand),
        under: bandColour(tokens.sketchUnder, [tokens.viewport, tokens.viewport2], theme.highContrast, o.sketchBand),
      },
      bandWidthPx: d.bandWidth,
      bandOpacity: o.sketchBand,
      fillOpacity: o.sketchFill,
      originCross: { color: lines.bodyEdge.color, width: d.originCrossWeight, dash: [] },
      originCrossPx: d.originCrossSize,
      guide: { color: tokens.primary, width: d.guideWeight, dash: parseDash(d.guideDash) },
      extension: { color: tokens.primary, width: d.guideWeight, dash: [3, 3] },
      // At least 1.5 px: a 1 px line whose centre falls between two rows of pixels (the orthographic view, where the row is fixed on the screen) is drawn at half
      // strength on each of them and reads pale; at 1.5 px at least three quarters of a row are always covered.
      dimensionGuide: { color: tokens.dimText, width: Math.max(d.guideWeight, 1.5), dash: [6, 2.5, 1.5, 2.5] },
      hint: { color: tokens.primary, width: d.hintWeight, dash: [] },
      pointRadiusPx: d.pointRadius,
      pointStrokePx: d.pointStroke,
      pointHaloRadiusPx: d.pointHaloRadius,
      haloWidthPx: d.haloWidth,
      haloOpacity: o.halo,
    },
    preview: {
      fill: tokens.primary,
      fillOpacity: o.previewFill,
      edge: { color: tokens.primary, width: look.weights.bodyEdge, dash: parseDash(d.previewEdgeDash) },
      outlineEdge: { color: tokens.primary, width: look.weights.bodyEdge, dash: parseDash(d.previewOutlineDash) },
    },
    profile: {
      rest: { color: tokens.profileFill, opacity: o.profileFill },
      hover: { color: lines.hover.color, opacity: o.profileHover, outline: lines.hover },
      selected: { color: lines.selection.color, opacity: o.profileSelected, outline: lines.selection },
    },
    handle: {
      color: tokens.primary,
      hoverColor: lines.hover.color,
      halo: tokens.viewport,
      width: d.handleWidth,
      headLengthPx: d.handleHeadLength,
      headRadiusPx: d.handleHeadRadius,
      haloPx: d.handleHalo,
      hoverGrow: d.handleHoverGrow,
      hoverExtraWidth: d.handleHoverExtraWidth,
    },
    axis: { restWidthFactor: d.axisRestWidthFactor, restOpacity: o.axisRest, hoverWidthFactor: d.axisHoverWidthFactor, hoverFadeBoost: d.axisHoverFadeBoost },
    axisDashed: { dash: parseDash(d.axisDash), widthFactor: d.axisDashWidthFactor, negativeOpacity: d.axisNegativeOpacity, negativeHoverOpacity: d.axisNegativeHoverOpacity },
    thread: { color: tokens.muted, width: d.threadWeight, gapDegrees: d.threadGapDegrees },
    datum: {
      fillOpacity: o.datumFill,
      hoverFillAdd: d.datumHoverFillAdd,
      selectedFillAdd: d.datumSelectedFillAdd,
      hoverWidthFactor: d.datumHoverWidthFactor,
      selectedWidthFactor: d.datumSelectedWidthFactor,
      planeFrameFactor: d.datumPlaneFrameFactor,
      bracketFactor: d.datumBracketFactor,
      bracketShare: d.datumBracketShare,
      tickPx: d.datumTickPx,
      rhombusPx: d.datumRhombusPx,
      pointFillOpacity: d.datumPointFill,
      hiddenOpacity: d.datumHiddenOpacity,
      hiddenDash: parseDash(d.datumHiddenDash),
    },
    plane: {
      rest: { fillOpacity: o.plane, lineWidth: look.weights.plane, lineOpacity: d.planeRestLineOpacity },
      choose: { fillOpacity: Math.min(d.planeFillMax, o.plane * d.planeChooseFactor), lineWidth: look.weights.plane * d.planeChooseWidthFactor, lineOpacity: d.planeChooseLineOpacity },
      hover: { fillOpacity: Math.min(d.planeFillMax, o.plane * d.planeHoverFactor), lineWidth: look.weights.plane * d.planeHoverWidthFactor, lineOpacity: d.planeHoverLineOpacity },
    },
    originPoint: { radiusPx: d.originPointRadius, haloRadiusPx: d.originPointRadius + d.originPointHaloWidth, color: lines.bodyEdge.color, haloColor: tokens.viewport, haloOpacity: d.originPointHaloOpacity },
    lighting: { ...d.lighting[mode] },
    // The analysis displays keep their own searched colours; the line around a closed cut is a body edge and the section frame is the plane's line,
    // so these follow the user's line styles too.
    analysis: {
      ...analysis,
      section: {
        ...analysis.section,
        edge: { ...analysis.section.edge, color: lines.bodyEdge.color, width: lines.bodyEdge.width },
        frame: { ...analysis.section.frame, color: lines.plane.color },
        frameHover: { ...analysis.section.frameHover, color: lines.hover.color },
      },
    },
  };
}

/** A fixed pattern of dashes expressed as passes the line material can draw: one pass per dash of the pattern. */
export interface DashPass {
  /** Length of the dash, px. */
  dash: number;
  /** Gap that completes the period (the whole pattern length minus the dash), px. */
  gap: number;
  /** Shift of the pattern, px, so this dash starts at its place in the period. */
  offset: number;
}

/**
 * Line materials draw one dash and one gap. A pattern with several dashes ("14 4 3 4": long, gap, short, gap) is drawn as
 * several passes of the same line, each with the period of the whole pattern: pass i shows only dash i.
 */
export function dashPasses(pattern: readonly number[]): DashPass[] {
  if (pattern.length < 2) return [];
  const period = pattern.reduce((a, b) => a + b, 0);
  const passes: DashPass[] = [];
  let start = 0;
  for (let i = 0; i < pattern.length; i += 2) {
    const dash = pattern[i]!;
    const gapAfter = pattern[i + 1] ?? 0;
    passes.push({ dash, gap: period - dash, offset: (period - start) % period });
    start += dash + gapAfter;
  }
  return passes;
}
