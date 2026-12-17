// The offset copy of a closed spline as a closed spline. The engine approximates an offset by an open spline that starts and ends in one place, so the
// copy would have two points and two ends there; a copy of a curve without ends has none either. The engine's answer stays the judge of whether the
// offset is possible at all (a curve that bends too tightly on that side); this only writes the same offset as a closed cubic through places of the
// exact offset, and measures it against the exact offset between them.
import type { OffsetSpline } from "../engine/generated/protocol.ts";
import { derivativesAt, nearestParameter, parameterRange, type CurveGeom, type Pt, type SplineGeom } from "./curve-pieces.ts";
import { closedKnots, closedMults, FIT_DEGREE, interpolateClosed } from "./spline-math.ts";

/** The numbers of points tried, until the copy is close enough. More than the last is no closed copy (the engine's open one is used then). */
const POINT_COUNTS = [24, 36, 48, 72, 96, 144] as const;
/** The places between two points the copy is measured at, as parts of the way. The error is largest near the middle. */
const CHECKS = [0.25, 0.5, 0.75] as const;

/** The exact offset of the curve at t: `distance` to the left of its direction. */
function offsetAt(g: CurveGeom, t: number, distance: number): Pt {
  const [p, d] = derivativesAt(g, t);
  const speed = Math.hypot(d[0], d[1]);
  return [p[0] - (distance * d[1]) / speed, p[1] + (distance * d[0]) / speed];
}

/** The closed copy of a closed spline at a signed distance (positive: left), within `tolerance` mm of the exact offset, or null when that takes too many points. */
export function closedOffset(g: CurveGeom, distance: number, tolerance: number): OffsetSpline | null {
  const { lo, hi, closed } = parameterRange(g);
  if (g.kind !== "spline" || !closed) return null;
  for (const count of POINT_COUNTS) {
    const at = (i: number): number => lo + ((hi - lo) * i) / count;
    const points = Array.from({ length: count }, (_, i) => offsetAt(g, at(i), distance)).map(([x, y]) => ({ x, y }));
    const knots = closedKnots(points);
    const poles = interpolateClosed(points, knots);
    const copy: SplineGeom = { kind: "spline", degree: FIT_DEGREE, poles: poles.map((p) => [p.x, p.y]), knots, mults: closedMults(count), periodic: true };
    let maxError = 0;
    for (let i = 0; i < count && maxError <= tolerance; i += 1) for (const part of CHECKS) maxError = Math.max(maxError, nearestParameter(copy, offsetAt(g, at(i + part), distance)).distance);
    if (maxError <= tolerance) return { degree: FIT_DEGREE, poles, knots, mults: closedMults(count), periodic: true, maxError };
  }
  return null;
}
