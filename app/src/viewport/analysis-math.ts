// The maths of the analysis displays as plain functions (no three.js, no DOM), so the shader formulas, the colour scales and the
// legend values can be tested in Node. The GPU code (three-analysis.ts) evaluates the same formulas; a test compares both.
//
// Zebra. A stripe pattern on the faces, worked out from the reflection of the view ray:
//   V = unit vector from the surface point to the eye,  N = unit surface normal,
//   R = reflect(-V, N) = 2 (N.V) N - V,
//   s = clamp(R . a, -1, 1)     with a = the unit stripe axis (a fixed axis of the environment, or the camera's own up / right axis),
//   phase = asin(s) in degrees / spacing + 0.25, stripe = triangle wave of the phase, the dark band where it is above one half.
// There is no light source in this calculation and the stripe colours replace the surface colour (they are not mixed with it). The
// phase depends on R and the axis only; the angle between R and the view axis (which would be just the angle between N and V) never
// enters. The environment variant keeps `a` fixed in the world, the view variant fixes it to the camera.
import { COLOUR_SCALES, ZEBRA_DARK, ZEBRA_LIGHT, type ColourStop } from "../theme/analysis-colours.ts";
import { cross, dot, normalize, type Vec3 } from "./math.ts";

export { COLOUR_SCALES, ZEBRA_DARK, ZEBRA_LIGHT };
export type { ColourStop };

export type ZebraDirection = "horizontal" | "vertical" | "diagonal";
export type CurvatureKind = "gaussian" | "mean" | "max";

// --- zebra -----------------------------------------------------------------------------------------------------------

/** R = reflect(-V, N) = 2 (N.V) N - V for a unit normal N and V pointing from the surface to the eye. */
export function reflectionDirection(toEye: Vec3, normal: Vec3): Vec3 {
  const k = 2 * dot(normal, toEye);
  return [k * normal[0] - toEye[0], k * normal[1] - toEye[1], k * normal[2] - toEye[2]];
}

/**
 * The stripe coordinate: the angle of R above the plane that is perpendicular to the stripe axis, in degrees, divided by the stripe
 * spacing in degrees, plus 0.25 (so a stripe edge, not the middle of a stripe, lies on the horizon of the environment). `axis` is a unit
 * vector; the result is a function of R and the axis only.
 */
export function zebraPhase(reflection: Vec3, axis: Vec3, spacingDeg: number): number {
  const s = Math.max(-1, Math.min(1, dot(reflection, axis)));
  return (Math.asin(s) * 180) / Math.PI / spacingDeg + 0.25;
}

/** Triangle wave of the phase: 0 in the middle of a light stripe, 1 in the middle of a dark one. */
export const zebraTriangle = (phase: number): number => Math.abs(phase - Math.floor(phase) - 0.5) * 2;

/** The width of the soft edge of a stripe for a phase that changes by `change` between two neighbouring pixels (0..0.5). */
export const zebraEdgeWidth = (change: number): number => Math.min(0.5, change * 0.6 + 0.03);

/** The dark share of a pixel, 0 (light) to 1 (dark): a smooth step over the edge width, so the stripes are smooth in every frame. */
export function zebraDarkness(phase: number, change: number): number {
  const w = zebraEdgeWidth(change);
  const e = Math.max(0, Math.min(1, (zebraTriangle(phase) - (0.5 - w)) / (2 * w)));
  return e * e * (3 - 2 * e);
}

/** The stripe axis fixed to the environment, in world coordinates (Z up): horizontal stripes run around the vertical axis. */
export function environmentAxis(direction: ZebraDirection): Vec3 {
  if (direction === "horizontal") return [0, 0, 1];
  if (direction === "vertical") return [1, 0, 0];
  return [Math.SQRT1_2, 0, Math.SQRT1_2];
}

/** The stripe axis fixed to the camera, in view space (x right, y up, z towards the eye): always perpendicular to the view direction. */
export function viewAxis(direction: ZebraDirection): Vec3 {
  if (direction === "horizontal") return [0, 1, 0];
  if (direction === "vertical") return [1, 0, 0];
  return [Math.SQRT1_2, Math.SQRT1_2, 0];
}

/** A camera as its three world axes: right, up and forward (the direction the camera looks along). */
export interface CameraAxes {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/** A world axis in view space (x right, y up, z towards the eye), where the shader works. */
export const worldAxisInView = (axis: Vec3, c: CameraAxes): Vec3 => [dot(axis, c.right), dot(axis, c.up), -dot(axis, c.forward)];

/** The stripe axis the shader gets for a frame, in view space. */
export function zebraAxisForFrame(direction: ZebraDirection, fixedTo: "environment" | "view", camera: CameraAxes): Vec3 {
  return fixedTo === "view" ? viewAxis(direction) : worldAxisInView(environmentAxis(direction), camera);
}

/** The camera axes of a camera looking along `forward` with the given up hint (used by tests and the legend-free checks). */
export function cameraAxes(forward: Vec3, upHint: Vec3): CameraAxes {
  const f = normalize(forward);
  const right = normalize(cross(f, upHint));
  const up = cross(right, f);
  return { right, up, forward: f };
}

// --- curvature -------------------------------------------------------------------------------------------------------

/** The value a curvature map shows from the principal curvatures k1 >= k2 (1/mm): Gaussian K = k1 k2 (1/mm^2), mean H, or max(|k1|, |k2|). */
export function curvatureValue(kind: CurvatureKind, k1: number, k2: number): number {
  if (kind === "gaussian") return k1 * k2;
  if (kind === "mean") return (k1 + k2) / 2;
  return Math.max(Math.abs(k1), Math.abs(k2));
}

/** Gaussian and mean curvature are signed (a diverging scale around 0); the maximum curvature is not (a sequential scale from 0). */
export const isSequential = (kind: CurvatureKind): boolean => kind === "max";

/** The unit of the values: Gaussian curvature is 1/mm^2, the others 1/mm. */
export const curvatureUnit = (kind: CurvatureKind): "1/mm" | "1/mm²" => (kind === "gaussian" ? "1/mm²" : "1/mm");

export const scaleOf = (kind: CurvatureKind): "diverging" | "sequential" => (isSequential(kind) ? "sequential" : "diverging");

const hexChannels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** The colour of a scale at t (0..1, clamped) as sRGB bytes, blended in sRGB between the stops. */
export const scaleColour = (scale: "diverging" | "sequential", t: number): [number, number, number] => stopsColour(COLOUR_SCALES[scale], t);

/** The colour at t (0..1, clamped) of any list of at least two stops in rising order, as sRGB bytes, blended in sRGB between the stops. */
export function stopsColour(stops: readonly ColourStop[], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  let k = 0;
  while (k < stops.length - 2 && x > stops[k + 1]!.at) k++;
  const a = stops[k]!;
  const b = stops[k + 1]!;
  const u = Math.max(0, Math.min(1, (x - a.at) / (b.at - a.at)));
  const ca = hexChannels(a.colour);
  const cb = hexChannels(b.colour);
  return [0, 1, 2].map((i) => Math.round(ca[i]! + (cb[i]! - ca[i]!) * u)) as [number, number, number];
}

/** Number of entries of the colour look-up table the shader reads. */
export const SCALE_LUT_SIZE = 256;

/** The look-up table of a scale: RGBA bytes (sRGB, alpha 255), SCALE_LUT_SIZE entries. */
export function scaleTable(scale: "diverging" | "sequential"): Uint8Array {
  const out = new Uint8Array(SCALE_LUT_SIZE * 4);
  for (let i = 0; i < SCALE_LUT_SIZE; i++) {
    const [r, g, b] = scaleColour(scale, i / (SCALE_LUT_SIZE - 1));
    out.set([r, g, b, 255], i * 4);
  }
  return out;
}

/** The CSS gradient of the colour bar in the window: the same stops as the surface. */
export function scaleGradientCss(scale: "diverging" | "sequential"): string {
  return `linear-gradient(90deg,${COLOUR_SCALES[scale].map((s) => `${s.colour} ${(s.at * 100).toFixed(1)}%`).join(",")})`;
}

/** The two ends of the colour bar of a curvature map. */
export interface ValueRange {
  lo: number;
  hi: number;
}

/** The share of the area that automatic ranges cover: the range reaches until this share of the surface lies inside it. */
export const AUTO_RANGE_SHARE = 0.9;

/** Rounds a positive value up to 1, 1.5, 2, 3, 4, 5, 6, 8 or 10 times a power of ten. */
export function niceUp(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 0;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / e;
  for (const s of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (m <= s * 1.0001) return s * e;
  return 10 * e;
}

/**
 * The automatic range: the share AUTO_RANGE_SHARE of the area has an absolute value inside it, rounded up to a round number. Each value
 * has a weight (the area that belongs to it). `fallback` is used when everything is zero (a plane has no curvature). Signed kinds
 * give [-v, v], the sequential kind [0, v].
 */
export function autoRange(values: ArrayLike<number>, weights: ArrayLike<number> | null, sequential: boolean, fallback: number): ValueRange {
  const n = values.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(values[a]!) - Math.abs(values[b]!));
  let total = 0;
  for (let i = 0; i < n; i++) total += weights ? weights[i]! : 1;
  let p = 0;
  if (total > 0) {
    let acc = 0;
    for (const i of order) {
      acc += weights ? weights[i]! : 1;
      p = Math.abs(values[i]!);
      if (acc >= total * AUTO_RANGE_SHARE) break;
    }
  }
  const v = niceUp(p) || fallback;
  return sequential ? { lo: 0, hi: v } : { lo: -v, hi: v };
}

/** The stored manual range as the colour bar uses it: the sequential kind starts at 0 at the lowest. */
export function effectiveRange(kind: CurvatureKind, min: number, max: number): ValueRange {
  return isSequential(kind) ? { lo: Math.max(0, min), hi: max } : { lo: min, hi: max };
}

/** Position 0..1 of a value on the colour bar (clamped: values outside show the colour of the end). */
export const scalePosition = (value: number, r: ValueRange): number => (r.hi > r.lo ? Math.max(0, Math.min(1, (value - r.lo) / (r.hi - r.lo))) : 0);

/**
 * Formats a legend value with at most `sig` significant digits (default 2), a decimal comma or point, and a true minus sign.
 * 0 is "0"; very small values keep four decimals instead of an exponent.
 */
export function formatValue(v: number, decimalComma: boolean, sig = 2): string {
  if (v === 0 || Object.is(v, -0)) return "0";
  let text = String(+v.toPrecision(sig));
  if (/e/.test(text)) text = (+v.toPrecision(sig)).toFixed(4);
  text = text.replace("-", "−");
  return decimalComma ? text.replace(".", ",") : text;
}

/** The five tick values of the bar, from the low end to the high end. */
export function legendValues(r: ValueRange): number[] {
  return [0, 1, 2, 3, 4].map((i) => r.lo + ((r.hi - r.lo) * i) / 4);
}

/** The text of a tick: a plus on positive signed values, "≤" on the low end and "≥" on the high end of a signed scale (clamped values). */
export function legendTickText(index: number, value: number, sequential: boolean, decimalComma: boolean): string {
  let text = formatValue(value, decimalComma);
  if (!sequential && value > 0) text = `+${text}`;
  if (index === 4) return `≥ ${text}`;
  if (index === 0 && !sequential) return `≤ ${text}`;
  return text;
}
