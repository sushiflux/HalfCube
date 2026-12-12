// The lines of a curvature comb as the 3D view draws them: from samples (a point on the curve, the unit direction towards the centre of
// curvature, the curvature) to the segments of the teeth and of the envelope. Pure functions on plain arrays, no three.js.
//
// A tooth is the segment from the point to point + direction * curvature * lengthScale, on the outside of the bend (away from the centre of
// curvature) or the inside. Where the curve is straight the direction is zero and so is the tooth (it is left out). The envelope is the
// line through the tips of the teeth of one curve in order; on a closed curve it ends at its start. The number of samples is the caller's
// business: it is spread evenly by arc length, never denser where the curvature is higher (the engine and sketch combs both do that).
import { planeToWorld } from "./geometry.ts";
import type { Vec3 } from "./math.ts";
import type { PlaneFrame } from "./types.ts";
import { xyzFrom, type XyzArray } from "./render-origin.ts";

/** One curve of a comb: its samples in order from start to end. */
export interface CombRun {
  /** x y z per sample. */
  points: ArrayLike<number>;
  /** x y z per sample: the unit direction from the point towards the centre of curvature, 0 0 0 where the curve is straight. */
  directions: ArrayLike<number>;
  /** 1/mm per sample, never negative. */
  curvature: ArrayLike<number>;
  /** The first sample of this curve and how many samples it has. */
  start: number;
  count: number;
}

/** The segments of a comb in the layout of the line layers: x0 y0 z0 x1 y1 z1 per segment. `envelope` is null when it is not asked for. */
export interface CombSegments {
  /** World mm, float64 far from the origin (render-origin.ts XyzArray). */
  teeth: XyzArray;
  envelope: XyzArray | null;
}

/** The signed reach of a tooth along the direction to the centre: positive towards the centre (inside), negative away from it (outside). */
export const toothReach = (curvature: number, lengthScale: number, side: "outside" | "inside"): number => curvature * lengthScale * (side === "inside" ? 1 : -1);

export function combSegments(runs: readonly CombRun[], lengthScale: number, side: "outside" | "inside", envelope: boolean): CombSegments {
  const teeth: number[] = [];
  const edge: number[] = [];
  for (const run of runs) {
    let previous: Vec3 | null = null;
    for (let k = 0; k < run.count; k++) {
      const i = run.start + k;
      const p: Vec3 = [run.points[i * 3]!, run.points[i * 3 + 1]!, run.points[i * 3 + 2]!];
      const reach = toothReach(run.curvature[i]!, lengthScale, side);
      const tip: Vec3 = [p[0] + run.directions[i * 3]! * reach, p[1] + run.directions[i * 3 + 1]! * reach, p[2] + run.directions[i * 3 + 2]! * reach];
      if (tip[0] !== p[0] || tip[1] !== p[1] || tip[2] !== p[2]) teeth.push(p[0], p[1], p[2], tip[0], tip[1], tip[2]);
      if (envelope) {
        if (previous) edge.push(previous[0], previous[1], previous[2], tip[0], tip[1], tip[2]);
        previous = tip;
      }
    }
  }
  return { teeth: xyzFrom(teeth), envelope: envelope ? xyzFrom(edge) : null };
}

/** One sample of a comb in a sketch plane (the curvature-comb.ts samples): sketch millimetres. */
export interface PlanarSample {
  point: { x: number; y: number };
  toCentre: { x: number; y: number };
  curvature: number;
}

/** The runs of planar comb curves put on a plane of space (the plane frame of the sketch): one run per curve, in order. */
export function planarRuns(curves: readonly { samples: readonly PlanarSample[] }[], frame: PlaneFrame): CombRun[] {
  const points: number[] = [];
  const directions: number[] = [];
  const curvature: number[] = [];
  const slices: { start: number; count: number }[] = [];
  for (const curve of curves) {
    const start = curvature.length;
    for (const s of curve.samples) {
      points.push(...planeToWorld(frame, [s.point.x, s.point.y]));
      // The direction is a vector, not a point: the plane's axes without its origin.
      directions.push(
        frame.xAxis[0] * s.toCentre.x + frame.yAxis[0] * s.toCentre.y,
        frame.xAxis[1] * s.toCentre.x + frame.yAxis[1] * s.toCentre.y,
        frame.xAxis[2] * s.toCentre.x + frame.yAxis[2] * s.toCentre.y,
      );
      curvature.push(s.curvature);
    }
    slices.push({ start, count: curve.samples.length });
  }
  // All runs share the three arrays (a run names its slice by start and count).
  return slices.map((slice) => ({ ...slice, points, directions, curvature }));
}
