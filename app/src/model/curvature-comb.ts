// Curvature comb of sketch curves, worked out here (the engine only combs the edges of bodies, analysis.edgeComb). The sketch is
// solved on the UI side and holds lines and full circles, so this is exact and needs no engine round trip. The sampling follows
// the engine's rule (engine/src/model/analysis.cpp, sampleEdgeComb) so a comb on a sketch curve and a comb on the body edge made
// from it show the same teeth:
//  - one spacing for the whole target, total length / teeth, never dependent on the curvature;
//  - each curve gets round(length / spacing) intervals, at least 1 for an open curve and 4 for a closed one, and one sample more than
//    it has intervals (start and end included), evenly spaced by arc length;
//  - a closed curve ends with a copy of its first sample.
//
// Everything is in sketch coordinates (u, v) in mm; putting the comb on its plane in space is the caller's business. A circle
// starts at angle 0 on the +u axis and runs counter-clockwise, like the circle edge the engine builds from it.
//
// Extension point for arcs and B-splines: a curve kind is a CombCurve (length, closed or not, and a sample at an arc length).
// Add a constructor for the new kind and a case in curveOfSketch; the sampler, the spacing rule and the tooth helpers do not change.
import type { SketchCurveRef } from "../document/analysis-targets.ts";
import type { SketchData, Vec2 } from "../document/types.ts";

/** Fewest intervals an open curve gets (a line has two samples at least). */
export const MIN_OPEN_INTERVALS = 1;
/** Fewest intervals a closed curve gets (a circle has five samples at least, the last one repeating the first). */
export const MIN_CLOSED_INTERVALS = 4;
/** Below this curvature (1/mm) a curve counts as straight at that sample: the engine's Precision::Confusion. */
const STRAIGHT = 1e-7;
/** The engine caps the intervals of one curve here. */
const MAX_INTERVALS = 1e6;

/** One sample of a comb: where it sits, which way the centre of curvature lies, and how strongly the curve bends there (1/mm). */
export interface CombSample {
  point: Vec2;
  /** Unit vector from the point towards the centre of curvature; (0, 0) where the curve is straight. */
  toCentre: Vec2;
  /** Curvature k = 1 / radius, never negative; 0 on a line. */
  curvature: number;
}

/** A curve a comb can sit on. */
export interface CombCurve {
  /** Id of the curve in its sketch. */
  readonly id: string;
  /** True when the end is the start again (a circle). */
  readonly closed: boolean;
  /** Arc length in mm. */
  readonly length: number;
  /** The sample at arc length s from the start, for s from 0 to length. */
  sampleAt(s: number): CombSample;
}

const NONE: Vec2 = { x: 0, y: 0 };

/** A straight line from a to b: no curvature anywhere. */
export function lineCurve(id: string, a: Vec2, b: Vec2): CombCurve {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return {
    id,
    closed: false,
    length,
    sampleAt: (s) => {
      const t = length === 0 ? 0 : s / length;
      return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, toCentre: NONE, curvature: 0 };
    },
  };
}

/** A full circle, counter-clockwise from angle 0 (the +u direction). Curvature 1 / radius, pointing to the centre. */
export function circleCurve(id: string, center: Vec2, radius: number): CombCurve {
  const length = 2 * Math.PI * radius;
  const bends = radius > 0 && 1 / radius > STRAIGHT;
  return {
    id,
    closed: true,
    length,
    sampleAt: (s) => {
      const angle = radius > 0 ? s / radius : 0;
      const c = Math.cos(angle);
      const d = Math.sin(angle);
      return {
        point: { x: center.x + radius * c, y: center.y + radius * d },
        toCentre: bends ? { x: -c, y: -d } : NONE,
        curvature: bends ? 1 / radius : 0,
      };
    },
  };
}

/**
 * The comb curve of a line or circle of a sketch, or undefined when the sketch does not have it (or one of its points). The one
 * place that knows the curve kinds of a sketch: an arc or a spline gets its constructor and its case here.
 */
export function curveOfSketch(sketch: SketchData, ref: SketchCurveRef): CombCurve | undefined {
  const point = (id: string): Vec2 | undefined => sketch.points.find((p) => p.id === id);
  switch (ref.type) {
    case "line": {
      const line = sketch.lines.find((l) => l.id === ref.id);
      const a = line && point(line.p1);
      const b = line && point(line.p2);
      return a && b ? lineCurve(ref.id, a, b) : undefined;
    }
    case "circle": {
      const circle = sketch.circles.find((c) => c.id === ref.id);
      const center = circle && point(circle.center);
      return circle && center ? circleCurve(ref.id, center, circle.radius) : undefined;
    }
    default: {
      const unreachable: never = ref.type;
      throw new Error(`The sketch curve type ${String(unreachable)} has no curvature comb yet.`);
    }
  }
}

export interface CombCurveSamples {
  /** Id of the curve in its sketch. */
  curve: string;
  closed: boolean;
  /** Arc length of the curve, mm. */
  length: number;
  /** One more than the curve has intervals; a closed curve's last sample is a copy of its first. */
  samples: CombSample[];
}

export interface CombSampling {
  /** Distance between two samples along the curves, mm: total length / teeth (0 when there is no curve or no teeth). */
  spacing: number;
  /** Sum of the arc lengths of all curves, mm. */
  totalLength: number;
  /** In the order of the request. */
  curves: CombCurveSamples[];
  /** Curves of the request that the sketch does not have (only with sampleSketchComb), in the order of the request. */
  missing: string[];
}

/** The number of intervals one curve gets for a given spacing (the engine's rule). */
export function intervalsFor(length: number, closed: boolean, spacing: number): number {
  const wanted = spacing > 0 ? Math.round(length / spacing) : 0;
  return Math.max(closed ? MIN_CLOSED_INTERVALS : MIN_OPEN_INTERVALS, Math.trunc(Math.min(wanted, MAX_INTERVALS)));
}

/** Samples curves evenly by arc length with one spacing over all of them (see the rule at the top of the file). */
export function sampleComb(curves: readonly CombCurve[], teeth: number): CombSampling {
  const totalLength = curves.reduce((sum, c) => sum + c.length, 0);
  const spacing = curves.length === 0 || !(teeth > 0) ? 0 : totalLength / teeth;
  return {
    spacing,
    totalLength,
    missing: [],
    curves: curves.map((curve) => {
      const intervals = intervalsFor(curve.length, curve.closed, spacing);
      const samples: CombSample[] = [];
      for (let k = 0; k <= intervals; k += 1) {
        // The end of a closed curve is its start again, not a second computation of it (no rounding gap in the envelope).
        samples.push(curve.closed && k === intervals ? samples[0]! : curve.sampleAt((curve.length * k) / intervals));
      }
      return { curve: curve.id, closed: curve.closed, length: curve.length, samples };
    }),
  };
}

/**
 * The comb samples of curves of a sketch, in the order of `refs`. A curve the sketch does not have (a deleted line, a line whose end
 * point is gone) is left out and named in `missing`; the spacing is worked out over the curves that are there.
 */
export function sampleSketchComb(sketch: SketchData, refs: readonly SketchCurveRef[], teeth: number): CombSampling {
  const curves: CombCurve[] = [];
  const missing: string[] = [];
  for (const ref of refs) {
    const curve = curveOfSketch(sketch, ref);
    if (curve) curves.push(curve);
    else missing.push(ref.id);
  }
  return { ...sampleComb(curves, teeth), missing };
}

/** One tooth: its foot on the curve and its tip. */
export interface CombTooth {
  base: Vec2;
  tip: Vec2;
}

/**
 * The tooth of a sample: a segment of length curvature * lengthScale (mm per 1/mm) along the direction to the centre of curvature.
 * side "inside" points the tooth towards the centre, "outside" away from it. A straight sample gives a tooth of length 0 (tip = base).
 * The envelope of a comb is the line through the tips of the teeth in order.
 */
export function combTooth(sample: CombSample, lengthScale: number, side: "outside" | "inside"): CombTooth {
  const reach = sample.curvature * lengthScale * (side === "inside" ? 1 : -1);
  return { base: sample.point, tip: { x: sample.point.x + sample.toCentre.x * reach, y: sample.point.y + sample.toCentre.y * reach } };
}
