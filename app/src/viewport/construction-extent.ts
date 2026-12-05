// How large a construction plane or axis is drawn (and so picked): pure functions on points, tested in Node. The engine reports only where a
// construction step lies (StepStatus.datum), never how big it is; the size is a matter of the view.
//
// - A plane that is made from a face of a body (an offset or angle plane or a mid-plane that refers to a face) sits centred on that face and
//   is DATUM_MARGIN_MM larger than it on every side (owner decision E123: "mittig auf der Fläche, 8 mm größer"; the mockup draws the margin on
//   each side). Display only: the engine places the plane's origin as it always did.
// - Every other plane takes the same rule from the bodies of the model (their bounding boxes), so it covers the part it belongs to; with no
//   body it has the fixed size the picking always had.
// - An axis runs over the bodies' extent along its direction and the margin beyond it, and at least over the fixed half length.
//
// The frames of a plane are those a new sketch on it would have (document/sketch-plane.ts, defaultSketchUp); the caller hands them in.
import type { Bounds, Vec3 } from "./math.ts";
import { add, boundsCorners, dot, isEmptyBounds, scale, sub } from "./math.ts";

/** A plane or an axis is drawn this much larger than what it covers, on every side (mm). */
export const DATUM_MARGIN_MM = 8;
/** The half size of a plane and the half length of an axis when nothing else says (mm): the size of the pickable piece before drawing existed. */
export const DATUM_DEFAULT_HALF_MM = 20;
/** No plane or axis is drawn smaller than this half size, however small the part (mm). */
export const DATUM_MIN_HALF_MM = 12;

/** A rectangle in a plane: its middle, the unit axes and the half sizes along them. */
export interface PlaneRect {
  centre: Vec3;
  halfWidth: number;
  halfHeight: number;
}

/**
 * The rectangle in the plane through `origin` with the unit axes `xAxis` and `yAxis` that covers `points` (projected onto the plane) with
 * the margin on every side, never below the minimum. No points: the default size around `origin`.
 */
export function planeRectAround(origin: Vec3, xAxis: Vec3, yAxis: Vec3, points: Iterable<Vec3>): PlaneRect {
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const p of points) {
    const rel = sub(p, origin);
    const u = dot(rel, xAxis);
    const v = dot(rel, yAxis);
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  if (!(uMin <= uMax) || !(vMin <= vMax)) return { centre: origin, halfWidth: DATUM_DEFAULT_HALF_MM, halfHeight: DATUM_DEFAULT_HALF_MM };
  const cu = (uMin + uMax) / 2;
  const cv = (vMin + vMax) / 2;
  return {
    centre: add(origin, add(scale(xAxis, cu), scale(yAxis, cv))),
    halfWidth: Math.max(DATUM_MIN_HALF_MM, (uMax - uMin) / 2 + DATUM_MARGIN_MM),
    halfHeight: Math.max(DATUM_MIN_HALF_MM, (vMax - vMin) / 2 + DATUM_MARGIN_MM),
  };
}

/** The corners of every non-empty box, as the points a plane or an axis has to cover. */
export function cornersOfBoxes(boxes: readonly Bounds[]): Vec3[] {
  return boxes.filter((b) => !isEmptyBounds(b)).flatMap((b) => boundsCorners(b));
}

/** The points of the triangles `first` .. `first + count - 1` of an indexed mesh (each vertex once is not needed: min and max do not mind repeats). */
export function* facePoints(positions: ArrayLike<number>, indices: ArrayLike<number>, first: number, count: number): Generator<Vec3> {
  const end = Math.min(indices.length, (first + count) * 3);
  for (let i = Math.max(0, first * 3); i < end; i++) {
    const v = indices[i]! * 3;
    if (v + 2 >= positions.length) continue;
    yield [positions[v]!, positions[v + 1]!, positions[v + 2]!];
  }
}

/** The two ends of an axis through `origin` along the unit `direction` that covers `points` with the margin, and at least the fixed half length around `origin`. */
export function axisSpanAround(origin: Vec3, direction: Vec3, points: Iterable<Vec3>): { from: Vec3; to: Vec3 } {
  let lo = -DATUM_DEFAULT_HALF_MM, hi = DATUM_DEFAULT_HALF_MM;
  let any = false;
  let tMin = Infinity, tMax = -Infinity;
  for (const p of points) {
    any = true;
    const t = dot(sub(p, origin), direction);
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  if (any) {
    // The axis always shows its own origin, and what is on its line of the bodies with the margin.
    lo = Math.min(-DATUM_MIN_HALF_MM, tMin - DATUM_MARGIN_MM);
    hi = Math.max(DATUM_MIN_HALF_MM, tMax + DATUM_MARGIN_MM);
  }
  return { from: add(origin, scale(direction, lo)), to: add(origin, scale(direction, hi)) };
}
