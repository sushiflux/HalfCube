// The origin axes (X red, Y green, Z blue) as a quiet reference: thin and pale at rest, thicker and in full colour under the pointer,
// hidden together with the grid. Pure functions (no three.js, no DOM), tested in Node. The colours and weights are the theme's (and
// later the user's) line settings for axisX / axisY / axisZ: the rest look is derived from them, so a changed colour or weight carries over.
//
// The shape of an axis: the positive half is solid out to the edge of the origin planes, then
// dashed and fading out; the negative half is only dashed and paler. Everything is measured in plane edges ("units"): one unit is the
// edge of an origin plane, which is a fixed share of the window (origin-planes.ts), so the axes keep their shape on the screen at
// every zoom and never depend on the grid or on the content.
import { cameraBasis, type Lens, type ViewState } from "./camera.ts";
import { buildSegments } from "./geometry.ts";
import type { Vec3 } from "./math.ts";
import { originPlaneEdge } from "./origin-planes.ts";
import { nearestSegment } from "./picking.ts";
import { sharedOpacity, viewportDesign } from "../theme/themes.ts";
import type { AxisLookValues, LineStyle } from "./style.ts";

// The look values every theme starts from (the renderer takes the ones of the active style, ViewportStyle.axis).
/** At rest an axis is drawn this share as wide as its line weight and this opaque. */
export const AXIS_REST_WIDTH_FACTOR = viewportDesign.axisRestWidthFactor;
export const AXIS_REST_OPACITY = sharedOpacity.axisRest;
/** Under the pointer it is this much wider than its line weight, and fully opaque. */
export const AXIS_HOVER_WIDTH_FACTOR = viewportDesign.axisHoverWidthFactor;
/** The positive half is solid out to this distance from the origin, in plane edges (the edge of the planes itself). */
export const AXIS_SOLID_UNITS = 1;
/** The dashed part is gone at this distance, in plane edges: with the planes about a tenth of the zoom distance wide, 0.4 of it. */
export const AXIS_FADE_UNITS = 4;
/** Pixels around an axis in which the pointer counts as on it. */
export const AXIS_PICK_PX = 6;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How solid an axis is at `units` plane edges from the origin (signed: negative on the negative half), 0..1. The positive half is 1
 * out to the plane edge and fades out smoothly until AXIS_FADE_UNITS; the negative half fades over its whole length. This is the
 * shape only: the opacity of a part is this times its own opacity (axisPartOpacity).
 */
export function axisFade(units: number): number {
  if (units >= 0) return 1 - smoothstep(AXIS_SOLID_UNITS, AXIS_FADE_UNITS, units);
  return 1 - smoothstep(0, AXIS_FADE_UNITS, -units);
}

/** The length of an axis in mm for a plane edge of `edgeMm`: from the origin to where it is gone. */
export const axisReachMm = (edgeMm: number): number => edgeMm * AXIS_FADE_UNITS;

/** Under the pointer the fade is steeper in the other direction: the part that is still mostly solid comes out in full colour. */
export const AXIS_HOVER_FADE_BOOST = viewportDesign.axisHoverFadeBoost;

const defaultLook: AxisLookValues = { restWidthFactor: AXIS_REST_WIDTH_FACTOR, restOpacity: AXIS_REST_OPACITY, hoverWidthFactor: AXIS_HOVER_WIDTH_FACTOR, hoverFadeBoost: AXIS_HOVER_FADE_BOOST };

/**
 * Width (CSS px) and opacity of an axis line from its line style, at rest or under the pointer, and the factor the fade is multiplied by
 * (1 at rest; under the pointer it is raised so that the part that can be hovered shows in full colour: min(1, fade * boost)).
 * `look` holds the factors of the theme (ViewportStyle.axis).
 */
export function axisLook(line: LineStyle, hovered: boolean, look: AxisLookValues = defaultLook): { width: number; opacity: number; fadeBoost: number } {
  return hovered
    ? { width: line.width * look.hoverWidthFactor, opacity: 1, fadeBoost: look.hoverFadeBoost }
    : { width: line.width * look.restWidthFactor, opacity: look.restOpacity, fadeBoost: 1 };
}

/** What the dashed part of an axis needs besides axisLook: the opacity of the negative half as a share of the positive (rest, pointer). */
export interface AxisNegativeShare {
  rest: number;
  hover: number;
}

/**
 * The opacity of the axis at `units` from the origin, given the look (axisLook) and the negative half's share: the part's own opacity
 * times the fade (boosted under the pointer, never above 1), and on the negative half times its share. The solid part (0 .. 1 unit on
 * the positive half) has the fade 1, so it is exactly the look's opacity.
 */
export function axisPartOpacity(units: number, look: { opacity: number; fadeBoost: number }, hovered: boolean, negative: AxisNegativeShare): number {
  const fade = Math.min(1, axisFade(units) * look.fadeBoost);
  const share = units < 0 ? (hovered ? negative.hover : negative.rest) : 1;
  return look.opacity * fade * share;
}

/** Length of one band of the dashed part in plane edges: its opacity is constant within a band and steps between bands. */
export const AXIS_BAND_UNITS = 0.25;

/** One short piece of the dashed part of an axis, signed distances from the origin in plane edges (to is farther out than from). */
export interface AxisBand {
  from: number;
  to: number;
  /** The middle, where the band takes its opacity (axisPartOpacity). */
  middle: number;
  /** The dash phase (distance along the dashed run, plane edges) at from and at to. */
  phaseFrom: number;
  phaseTo: number;
}

/**
 * The dashed part of an axis as bands, first the positive half behind the plane edge (from AXIS_SOLID_UNITS to AXIS_FADE_UNITS), then the
 * negative half (from the origin to -AXIS_FADE_UNITS). The dash phase restarts at the plane edge on the positive half and at the origin on
 * the negative half, so the first dash of each run begins right where the run does and runs on unbroken across the bands.
 */
export function axisDashedBands(): AxisBand[] {
  const out: AxisBand[] = [];
  for (let a = AXIS_SOLID_UNITS; a < AXIS_FADE_UNITS - 1e-9; a += AXIS_BAND_UNITS) {
    out.push({ from: a, to: a + AXIS_BAND_UNITS, middle: a + AXIS_BAND_UNITS / 2, phaseFrom: a - AXIS_SOLID_UNITS, phaseTo: a + AXIS_BAND_UNITS - AXIS_SOLID_UNITS });
  }
  for (let a = 0; a < AXIS_FADE_UNITS - 1e-9; a += AXIS_BAND_UNITS) {
    out.push({ from: -a, to: -(a + AXIS_BAND_UNITS), middle: -(a + AXIS_BAND_UNITS / 2), phaseFrom: a, phaseTo: a + AXIS_BAND_UNITS });
  }
  return out;
}

/** The part of an axis that can be hovered: where its fade is still at least this much. */
export const AXIS_HOVER_MIN_FADE = 0.3;

/** True where the pointer may take the axis: `units` from the origin, signed, solid enough to be seen. */
export const axisHoverable = (units: number): boolean => axisFade(units) >= AXIS_HOVER_MIN_FADE;

/** The axes show only with the grid ("Raster ausblenden" hides both), with the origin, and never in a sketch plane (the sketch layer draws its own). */
export const axesShown = (gridVisible: boolean, originVisible: boolean, inSketchPlane: boolean): boolean => gridVisible && originVisible && !inSketchPlane;

export type AxisIndex = 0 | 1 | 2;
export const axisDirections: readonly Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export interface AxisHit {
  axis: AxisIndex;
  /** Depth of the nearest point of the axis to the pointer, mm in front of the camera. */
  depth: number;
  distancePx: number;
  /** The nearest point of the axis, world. */
  point: Vec3;
}

/**
 * The axis nearest to the pointer within `tolerancePx`, or null. X, Y and Z run in both directions to the end of their fade, where
 * nothing of them is seen any more. `shown` leaves out the axes that are hidden (their own eye in the browser tree).
 */
export function nearestAxis(view: ViewState, lens: Lens, x: number, y: number, tolerancePx = AXIS_PICK_PX, shown: readonly [boolean, boolean, boolean] = [true, true, true]): AxisHit | null {
  const reach = axisReachMm(originPlaneEdge(view, lens));
  const buffers = buildSegments(axisDirections.flatMap((d, i) => (shown[i] ? [{ owner: i, points: [[-d[0] * reach, -d[1] * reach, -d[2] * reach], [d[0] * reach, d[1] * reach, d[2] * reach]] as Vec3[] }] : [])));
  const hit = nearestSegment(view, lens, buffers, x, y, tolerancePx, cameraBasis(view));
  return hit ? { axis: hit.owner as AxisIndex, depth: hit.depth, distancePx: hit.distancePx, point: hit.point } : null;
}
