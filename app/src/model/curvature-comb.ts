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
// A curve kind is a CombCurve (length, closed or not, and a sample at an arc length). The straight line and the circle are worked out in
// closed form; the arc, the ellipse, the B-spline and the conic curve are parametric curves with derivatives (parametricCurve below): their
// arc length is integrated into a table once, a sample at an arc length is found in it, and the curvature and the direction to the centre
// come from the first and second derivative. A new kind gets a constructor and a case in curveOfSketch; the sampler, the spacing rule and
// the tooth helpers do not change.
import type { SketchCurveRef } from "../document/analysis-targets.ts";
import type { SketchData, Vec2 } from "../document/types.ts";
import { evaluateSpline, parameterRange, type SplineData } from "./spline-math.ts";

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

// ---------------------------------------------------------------------------------------------------- parametric curves

/** A point of a parametric curve with its first and second derivative against the parameter. */
export interface CurvePoint {
  p: Vec2;
  d1: Vec2;
  d2: Vec2;
}

/** The parametric curve a CombCurve is made from: the parameter range, the places inside it where the curve is only piecewise smooth, and its evaluation. */
export interface ParametricSpec {
  id: string;
  closed: boolean;
  from: number;
  to: number;
  /** Parameters inside the range at which the derivatives may jump (the knots of a spline); each piece between two is integrated on its own. */
  breaks?: readonly number[];
  at(t: number): CurvePoint;
}

/** Intervals per piece of the arc length table; a curve of few pieces gets more, so a smooth curve is never integrated coarsely. */
const TABLE_INTERVALS_PER_PIECE = 64;
const TABLE_MIN_INTERVALS = 512;

// Three point Gauss-Legendre rule on [-1, 1].
const GAUSS: readonly (readonly [number, number])[] = [
  [-Math.sqrt(0.6), 5 / 9],
  [0, 8 / 9],
  [Math.sqrt(0.6), 5 / 9],
];

const speedAt = (spec: ParametricSpec, t: number): number => {
  const { d1 } = spec.at(t);
  return Math.hypot(d1.x, d1.y);
};

/**
 * A comb curve over a parametric curve. The arc length is integrated (Gauss-Legendre on a fine table of parameters) and a sample at an
 * arc length s takes its parameter from the table by interpolation, so the samples are evenly spaced by arc length like the engine's.
 * The curvature is |x'y'' - y'x''| / |P'|^3, the direction to the centre is the side the curve bends to; a piece with a curvature below the
 * engine's tolerance counts as straight and has no direction. The error of the arc length is far below a micrometre for the curves of a sketch.
 */
export function parametricCurve(spec: ParametricSpec): CombCurve {
  const pieces = [spec.from, ...(spec.breaks ?? []).filter((b) => b > spec.from && b < spec.to), spec.to];
  const per = Math.max(TABLE_INTERVALS_PER_PIECE, Math.ceil(TABLE_MIN_INTERVALS / (pieces.length - 1)));
  const params: number[] = [spec.from];
  for (let i = 1; i < pieces.length; i += 1) {
    for (let k = 1; k <= per; k += 1) params.push(pieces[i - 1]! + ((pieces[i]! - pieces[i - 1]!) * k) / per);
  }
  const cumulative: number[] = [0];
  for (let i = 1; i < params.length; i += 1) {
    const half = (params[i]! - params[i - 1]!) / 2;
    const centre = (params[i]! + params[i - 1]!) / 2;
    cumulative.push(cumulative[i - 1]! + half * GAUSS.reduce((sum, [x, w]) => sum + w * speedAt(spec, centre + half * x), 0));
  }
  const length = cumulative[cumulative.length - 1]!;
  const parameterAt = (s: number): number => {
    if (s <= 0) return spec.from;
    if (s >= length) return spec.to;
    let lo = 0;
    let hi = cumulative.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid]! <= s) lo = mid;
      else hi = mid;
    }
    const span = cumulative[hi]! - cumulative[lo]!;
    return span > 0 ? params[lo]! + ((params[hi]! - params[lo]!) * (s - cumulative[lo]!)) / span : params[lo]!;
  };
  return {
    id: spec.id,
    closed: spec.closed,
    length,
    sampleAt: (s) => {
      const { p, d1, d2 } = spec.at(parameterAt(s));
      const speed = Math.hypot(d1.x, d1.y);
      const turn = d1.x * d2.y - d1.y * d2.x;
      const curvature = speed > 0 ? Math.abs(turn) / speed ** 3 : 0;
      if (!(curvature > STRAIGHT)) return { point: p, toCentre: NONE, curvature: 0 };
      // The left-hand normal of the direction of travel, turned to the side the curve bends to.
      const side = turn > 0 ? 1 : -1;
      return { point: p, toCentre: { x: (-d1.y / speed) * side, y: (d1.x / speed) * side }, curvature };
    },
  };
}

/** A circular arc counter-clockwise from start to end around the centre (the radius is the distance of start from it). */
export function arcCurve(id: string, center: Vec2, start: Vec2, end: Vec2): CombCurve {
  const radius = Math.hypot(start.x - center.x, start.y - center.y);
  const a0 = Math.atan2(start.y - center.y, start.x - center.x);
  const a1 = Math.atan2(end.y - center.y, end.x - center.x);
  // Counter-clockwise from start to end; the full turn when they coincide.
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  return parametricCurve({
    id,
    closed: false,
    from: a0,
    to: a0 + sweep,
    at: (t) => ({
      p: { x: center.x + radius * Math.cos(t), y: center.y + radius * Math.sin(t) },
      d1: { x: -radius * Math.sin(t), y: radius * Math.cos(t) },
      d2: { x: -radius * Math.cos(t), y: -radius * Math.sin(t) },
    }),
  });
}

/**
 * A full ellipse from its centre and the ends of its major and minor axes, counter-clockwise from the end of the major axis. The minor
 * axis stands a quarter turn counter-clockwise from the major one (the document keeps it there); only its length is read from the point.
 */
export function ellipseCurve(id: string, center: Vec2, majorEnd: Vec2, minorEnd: Vec2): CombCurve {
  return ellipsePiece(id, center, majorEnd, minorEnd, 0, 2 * Math.PI, true);
}

/**
 * An elliptical arc: the ellipse of ellipseCurve from the point `start` counter-clockwise to the point `end` (both on the ellipse; the
 * parameter of a point is its angle on the unit circle the ellipse is stretched from, counted from the major end). Not closed.
 */
export function ellipseArcCurve(id: string, center: Vec2, majorEnd: Vec2, minorEnd: Vec2, start: Vec2, end: Vec2): CombCurve {
  const a = Math.hypot(majorEnd.x - center.x, majorEnd.y - center.y);
  const b = Math.hypot(minorEnd.x - center.x, minorEnd.y - center.y);
  const ux = a > 0 ? (majorEnd.x - center.x) / a : 1;
  const uy = a > 0 ? (majorEnd.y - center.y) / a : 0;
  const parameterOf = (p: Vec2): number => {
    const dx = p.x - center.x, dy = p.y - center.y;
    const x = dx * ux + dy * uy, y = -dx * uy + dy * ux;
    return Math.atan2(b > 0 ? y / b : 0, a > 0 ? x / a : 0);
  };
  const from = parameterOf(start);
  let sweep = parameterOf(end) - from;
  // Counter-clockwise from start to end; the whole ellipse when they coincide (the document never stores that).
  while (sweep <= 0) sweep += 2 * Math.PI;
  return ellipsePiece(id, center, majorEnd, minorEnd, from, from + sweep, false);
}

/** The ellipse of the three points between the parameters from and to (see ellipseCurve for the frame). */
function ellipsePiece(id: string, center: Vec2, majorEnd: Vec2, minorEnd: Vec2, from: number, to: number, closed: boolean): CombCurve {
  const a = Math.hypot(majorEnd.x - center.x, majorEnd.y - center.y);
  const b = Math.hypot(minorEnd.x - center.x, minorEnd.y - center.y);
  const ux = a > 0 ? (majorEnd.x - center.x) / a : 1;
  const uy = a > 0 ? (majorEnd.y - center.y) / a : 0;
  // P(t) = c + a cos t * u + b sin t * v, with v the quarter turn of u: (cos, sin) -> (a cos, b sin) in the frame (u, v).
  const frame = (cos: number, sin: number): Vec2 => ({ x: a * cos * ux - b * sin * uy, y: a * cos * uy + b * sin * ux });
  return parametricCurve({
    id,
    closed,
    from,
    to,
    at: (t) => {
      const [c, s] = [Math.cos(t), Math.sin(t)];
      const p = frame(c, s);
      return { p: { x: center.x + p.x, y: center.y + p.y }, d1: frame(-s, c), d2: frame(-c, -s) };
    },
  });
}

/** The curve of a spline (rational when it has weights) from its first to its last knot; a closed one runs once round. */
export function splineCurve(id: string, spline: SplineData): CombCurve {
  const [from, to] = parameterRange(spline);
  return parametricCurve({
    id,
    closed: spline.periodic === true,
    from,
    to,
    breaks: spline.knots.slice(1, -1),
    at: (t) => {
      const [p, d1, d2] = evaluateSpline(spline, t, 2);
      return { p: p!, d1: d1!, d2: d2! };
    },
  });
}

/** A conic curve: the rational quadratic Bezier curve over start, apex and end with the weights 1, rho / (1 - rho), 1. */
export function conicCurve(id: string, start: Vec2, apex: Vec2, end: Vec2, rho: number): CombCurve {
  return splineCurve(id, { degree: 2, poles: [start, apex, end], knots: [0, 1], mults: [3, 3], weights: [1, rho / (1 - rho), 1] });
}

/** The kinds of curve of a sketch a comb can sit on. */
export type CombCurveType = "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline" | "conic";

/**
 * The comb curve of a curve of a sketch, or undefined when the sketch does not have it (or one of its points), when the kind has no comb
 * (a text). The one place that knows the curve kinds of a sketch: a new kind
 * gets its constructor and its case here.
 */
export function curveOfSketch(sketch: SketchData, ref: { id: string; type: CombCurveType | SketchCurveRef["type"] }): CombCurve | undefined {
  const point = (id: string): Vec2 | undefined => sketch.points.find((p) => p.id === id);
  const points = (ids: readonly string[]): Vec2[] | undefined => {
    const found = ids.map(point);
    return found.every((p) => p !== undefined) ? found : undefined;
  };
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
    case "arc": {
      const arc = sketch.arcs?.find((a) => a.id === ref.id);
      const at = arc && points([arc.center, arc.start, arc.end]);
      return at ? arcCurve(ref.id, at[0]!, at[1]!, at[2]!) : undefined;
    }
    case "ellipse": {
      const ellipse = sketch.ellipses?.find((e) => e.id === ref.id);
      const at = ellipse && points([ellipse.center, ellipse.majorEnd, ellipse.minorEnd]);
      return at ? ellipseCurve(ref.id, at[0]!, at[1]!, at[2]!) : undefined;
    }
    case "ellipseArc": {
      const arc = sketch.ellipseArcs?.find((e) => e.id === ref.id);
      const at = arc && points([arc.center, arc.majorEnd, arc.minorEnd, arc.start, arc.end]);
      return at ? ellipseArcCurve(ref.id, at[0]!, at[1]!, at[2]!, at[3]!, at[4]!) : undefined;
    }
    case "spline": {
      const spline = sketch.splines?.find((n) => n.id === ref.id);
      const poles = spline ? points(spline.poles) : undefined;
      return spline && poles ? splineCurve(ref.id, { degree: spline.degree, poles, knots: spline.knots, mults: spline.mults, ...(spline.periodic ? { periodic: true } : {}) }) : undefined;
    }
    case "conic": {
      const conic = sketch.conics?.find((o) => o.id === ref.id);
      const at = conic && points([conic.start, conic.apex, conic.end]);
      return conic && at ? conicCurve(ref.id, at[0]!, at[1]!, at[2]!, conic.rho.value) : undefined;
    }
    default:
      return undefined;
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
