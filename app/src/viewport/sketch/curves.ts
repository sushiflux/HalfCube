// Tessellation of the curves the sketch layer draws besides lines, circles and arcs: ellipse, elliptical arc, B-spline, conic (rational
// quadratic Bezier) and the outlines of a text. Every function turns a curve into points in sketch coordinates (mm) so that no segment of the
// polyline lies further than `tolerancePx` screen pixels from the true curve at the given scale (`pxPerMm`); the bounds are the
// exact ones of each curve type (second derivative of a parametric curve, convexity of a rational quadratic), so a curve is never
// drawn faceted and a straight one costs a single segment. Without a scale the curve is drawn for a size of about 800 px.
// Pure functions on plain numbers (no three.js, no DOM), tested in Node.
import { ARC_TOLERANCE_PX, arcSteps } from "../geometry.ts";
import type { UV } from "./scene.ts";

/** How far a drawn curve may be off the true one on the screen: the same tolerance as circles and arcs. */
export const CURVE_TOLERANCE_PX = ARC_TOLERANCE_PX;
/** The size in pixels a curve is drawn for when no scale is given. */
const REFERENCE_SIZE_PX = 800;
/** Most segments of one knot span of a spline, of one Bezier piece of an outline, and most pieces of a conic (a guard against absurd zooms). */
export const MAX_SPAN_STEPS = 128;
const MAX_OUTLINE_STEPS = 64;
const MAX_CONIC_DEPTH = 12;
const TWO_PI = Math.PI * 2;

/** The scale a curve of `sizeMm` is tessellated for when the caller gives none. */
const referenceScale = (sizeMm: number): number => REFERENCE_SIZE_PX / Math.max(sizeMm, 1e-9);

/** The longest side of the box around the points, mm. */
function sizeOf(points: readonly UV[]): number {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  for (const p of points) {
    minU = Math.min(minU, p[0]); maxU = Math.max(maxU, p[0]);
    minV = Math.min(minV, p[1]); maxV = Math.max(maxV, p[1]);
  }
  return Math.max(maxU - minU, maxV - minV);
}

// --- ellipse ----------------------------------------------------------------------------------------------------------------

/**
 * The closed polyline of an ellipse: centre `c`, major radius `a` along the direction `angle` (radians), minor radius `b` across. It
 * starts at the end of the major axis and runs counter-clockwise; the last point repeats the first. The number of segments is a multiple
 * of four so the four ends of the axes are always vertices. One segment of parameter angle h is off by at most a (1 - cos(h / 2)) (the
 * second derivative of the ellipse never exceeds the major radius), the bound of a circle of the major radius.
 */
export function tessellateEllipse(c: UV, a: number, b: number, angle: number, pxPerMm?: number, tolerancePx = CURVE_TOLERANCE_PX): UV[] {
  const scale = pxPerMm ?? referenceScale(2 * a);
  const steps = Math.ceil(arcSteps(Math.abs(a) * scale, TWO_PI, tolerancePx) / 4) * 4;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const out: UV[] = [];
  for (let i = 0; i < steps; i++) {
    const t = (TWO_PI * i) / steps;
    const x = a * Math.cos(t), y = b * Math.sin(t);
    out.push([c[0] + x * cos - y * sin, c[1] + x * sin + y * cos]);
  }
  out.push(out[0]!);
  return out;
}

// --- elliptical arc ---------------------------------------------------------------------------------------------------------

/** The sweep of a counter-clockwise arc from `start` to `end` (angles or ellipse parameters, radians), in (0, 2π]. */
export function arcSweep(start: number, end: number): number {
  const s = (((end - start) % TWO_PI) + TWO_PI) % TWO_PI;
  return s < 1e-12 ? TWO_PI : s;
}

/** Whether the counter-clockwise arc from `start` to `end` passes the angle `a` (ends included). */
export function arcPasses(start: number, end: number, a: number): boolean {
  const along = (((a - start) % TWO_PI) + TWO_PI) % TWO_PI;
  return along <= arcSweep(start, end) + 1e-12;
}

/**
 * The point of an ellipse at the parameter t: centre `c`, major radius `a` along the direction `angle` (radians), minor radius `b` a quarter
 * turn counter-clockwise from it, point = c + a cos t u + b sin t v (the document's parameter, counted from the major end).
 */
export function ellipsePoint(c: UV, a: number, b: number, angle: number, t: number): UV {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const x = a * Math.cos(t), y = b * Math.sin(t);
  return [c[0] + x * cos - y * sin, c[1] + x * sin + y * cos];
}

/** The parameter t (radians, in (-π, π]) of a point of the ellipse: the inverse of ellipsePoint. */
export function ellipseParameter(c: UV, a: number, b: number, angle: number, p: UV): number {
  const dx = p[0] - c[0], dy = p[1] - c[1];
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const x = dx * cos + dy * sin, y = -dx * sin + dy * cos;
  return Math.atan2(b > 1e-12 ? y / b : 0, a > 1e-12 ? x / a : 0);
}

/**
 * The polyline of an elliptical arc: the ellipse (c, a, b, angle as for tessellateEllipse) from the parameter `start` counter-clockwise to
 * `end`, both ends exactly on it. The segments follow the same bound as the whole ellipse (a segment of parameter angle h is off by at most
 * a (1 - cos(h / 2))), so the arc is as smooth as the ellipse it is cut from, with the share of the turn it covers.
 */
export function tessellateEllipseArc(c: UV, a: number, b: number, angle: number, start: number, end: number, pxPerMm?: number, tolerancePx = CURVE_TOLERANCE_PX): UV[] {
  const sweep = arcSweep(start, end);
  const scale = pxPerMm ?? referenceScale(2 * a);
  const steps = arcSteps(Math.abs(a) * scale, sweep, tolerancePx);
  const out: UV[] = [];
  for (let i = 0; i <= steps; i++) out.push(ellipsePoint(c, a, b, angle, start + (sweep * i) / steps));
  return out;
}

/** Pieces the arc length of an elliptical arc is measured with (a chord sum of this many pieces is within a few millionths of the length). */
const ARC_LENGTH_PIECES = 512;

/**
 * The points of an elliptical arc at the given fractions (0 to 1) of its arc length, from its start. The length is measured on a fixed fine
 * polyline (never on the zoom), so the points stay where they are while the view changes; each point is evaluated on the ellipse itself.
 */
export function ellipseArcAtFractions(c: UV, a: number, b: number, angle: number, start: number, end: number, fractions: readonly number[]): UV[] {
  const sweep = arcSweep(start, end);
  const params: number[] = [start], cumulative: number[] = [0];
  let prev = ellipsePoint(c, a, b, angle, start);
  for (let i = 1; i <= ARC_LENGTH_PIECES; i++) {
    const t = start + (sweep * i) / ARC_LENGTH_PIECES;
    const p = ellipsePoint(c, a, b, angle, t);
    params.push(t);
    cumulative.push(cumulative[i - 1]! + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    prev = p;
  }
  const length = cumulative[ARC_LENGTH_PIECES]!;
  return fractions.map((f) => {
    const s = length * f;
    let lo = 0, hi = ARC_LENGTH_PIECES;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid]! <= s) lo = mid;
      else hi = mid;
    }
    const span = cumulative[hi]! - cumulative[lo]!;
    const t = span > 0 ? params[lo]! + ((params[hi]! - params[lo]!) * (s - cumulative[lo]!)) / span : params[lo]!;
    return ellipsePoint(c, a, b, angle, t);
  });
}

// --- B-spline ---------------------------------------------------------------------------------------------------------------

/** A non-rational B-spline as the document stores it. */
export interface SplineSpec {
  degree: number;
  /** Poles in curve order (for a closed spline the poles of one period). */
  poles: readonly UV[];
  /** The distinct knots, strictly increasing, with their multiplicities. */
  knots: readonly number[];
  mults: readonly number[];
  periodic: boolean;
}

/** One knot span of a spline: its parameter range, the poles that shape it and the knots around it (the local frame of de Boor's algorithm). */
interface SplineSpan {
  u0: number;
  u1: number;
  /** The p + 1 poles that are not zero on the span. */
  poles: UV[];
  /** T[0] .. T[2p + 1]: pole r has its basis function on T[r] .. T[r + p + 1]; the span is T[p] .. T[p + 1]. */
  T: number[];
}

/**
 * The spans of a spline, with the index rules of OCCT's BSplCLib (the engine's kernel writes the same document): the first pole of the
 * span that ends at the flat knot j is j + 1 - (degree + 1) for an open spline and j + 1 - mults[0] for a closed one, poles and knots
 * wrap by the period. Null when the data does not describe a spline (counts that do not add up, knots that do not increase).
 */
export function splineSpans(spec: SplineSpec): SplineSpan[] | null {
  const { degree: p, poles, knots, mults, periodic } = spec;
  const n = poles.length, m = knots.length;
  if (!Number.isInteger(p) || p < 1 || n < 2 || m < 2 || mults.length !== m) return null;
  let total = 0;
  for (let i = 0; i < m; i++) {
    const mult = mults[i]!;
    if (!Number.isInteger(mult) || mult < 1 || !Number.isFinite(knots[i]!) || (i > 0 && !(knots[i]! > knots[i - 1]!))) return null;
    total += mult;
  }
  const first = mults[0]!, last = mults[m - 1]!;
  if (periodic ? total - last !== n || first !== last : total !== n + p + 1 || first !== p + 1 || last !== p + 1) return null;
  const flat: number[] = [];
  for (let i = 0; i < m; i++) for (let k = 0; k < mults[i]!; k++) flat.push(knots[i]!);
  const period = knots[m - 1]! - knots[0]!;
  const flatAt = (index: number): number => {
    let k = index, shift = 0;
    if (!periodic) return flat[Math.min(Math.max(k, 0), total - 1)]!;
    while (k < 0) { k += n; shift -= period; }
    while (k >= total) { k -= n; shift += period; }
    return flat[k]! + shift;
  };
  const spans: SplineSpan[] = [];
  let upTo = 0;
  for (let i = 0; i < m - 1; i++) {
    upTo += mults[i]!;
    const j = upTo - 1;   // the last flat knot equal to knots[i]
    const T: number[] = [];
    for (let r = 0; r <= 2 * p + 1; r++) T.push(flatAt(j - p + r));
    const start = j + 1 - (periodic ? first : p + 1);
    const local: UV[] = [];
    for (let r = 0; r <= p; r++) local.push(poles[(((start + r) % n) + n) % n]!);
    spans.push({ u0: knots[i]!, u1: knots[i + 1]!, poles: local, T });
  }
  return spans;
}

/** de Boor's algorithm on one span at the parameter u. */
function evaluateSpan(span: SplineSpan, p: number, u: number): UV {
  const dx: number[] = span.poles.map((q) => q[0]);
  const dy: number[] = span.poles.map((q) => q[1]);
  const { T } = span;
  for (let k = 1; k <= p; k++) {
    for (let r = p; r >= k; r--) {
      const den = T[r + p + 1 - k]! - T[r]!;
      const alpha = den === 0 ? 0 : (u - T[r]!) / den;
      dx[r] = (1 - alpha) * dx[r - 1]! + alpha * dx[r]!;
      dy[r] = (1 - alpha) * dy[r - 1]! + alpha * dy[r]!;
    }
  }
  return [dx[p]!, dy[p]!];
}

/**
 * The largest length of the second derivative of the curve on a span (mm per parameter squared): the curve's second derivative is a
 * convex combination of the control points of its second derivative curve, so none of them is exceeded.
 */
export function spanSecondDerivativeBound(span: SplineSpan, p: number): number {
  if (p < 2) return 0;
  const { T, poles: P } = span;
  const Q: UV[] = [];
  for (let r = 0; r < p; r++) {
    const den = Math.max(T[r + p + 1]! - T[r + 1]!, 1e-12);
    Q.push([(p * (P[r + 1]![0] - P[r]![0])) / den, (p * (P[r + 1]![1] - P[r]![1])) / den]);
  }
  let bound = 0;
  for (let r = 0; r < p - 1; r++) {
    const den = Math.max(T[r + p + 1]! - T[r + 2]!, 1e-12);
    bound = Math.max(bound, ((p - 1) * Math.hypot(Q[r + 1]![0] - Q[r]![0], Q[r + 1]![1] - Q[r]![1])) / den);
  }
  return bound;
}

/**
 * The points of a B-spline from its first to its last parameter (a closed spline ends where it starts). Each knot span is divided evenly
 * into as many segments as its second derivative needs for the tolerance: a segment of parameter length h is off by at most M h^2 / 8.
 * Empty when the data does not describe a spline.
 */
export function tessellateSpline(spec: SplineSpec, pxPerMm?: number, tolerancePx = CURVE_TOLERANCE_PX): UV[] {
  const spans = splineSpans(spec);
  if (!spans) return [];
  const scale = pxPerMm ?? referenceScale(sizeOf(spec.poles));
  const out: UV[] = [];
  for (const span of spans) {
    const steps = Math.min(MAX_SPAN_STEPS, Math.max(1, Math.ceil((span.u1 - span.u0) * Math.sqrt((spanSecondDerivativeBound(span, spec.degree) * scale) / (8 * tolerancePx)))));
    if (out.length === 0) out.push(evaluateSpan(span, spec.degree, span.u0));
    for (let i = 1; i <= steps; i++) out.push(evaluateSpan(span, spec.degree, i === steps ? span.u1 : span.u0 + ((span.u1 - span.u0) * i) / steps));
  }
  return out;
}

// --- conic ------------------------------------------------------------------------------------------------------------------

/** The weight of the apex of a conic with the fullness rho: 1, rho / (1 - rho), 1. */
export function conicWeight(rho: number): number {
  const r = Math.min(Math.max(rho, 1e-6), 1 - 1e-6);
  return r / (1 - r);
}

/** A control point of a rational Bezier piece in homogeneous coordinates: x w, y w, w. */
type Homogeneous = readonly [number, number, number];

const mix = (a: Homogeneous, b: Homogeneous): Homogeneous => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/**
 * The points of a conic from start to end (rational quadratic Bezier with the weights 1, rho / (1 - rho), 1 on start, apex, end). A piece is
 * divided until its largest distance from its chord is within the tolerance. That distance is exact: after the weights of the two ends are
 * made equal (a change of parameter) the point farthest from the chord is the one at the middle parameter, w / (1 + w) times as far from the
 * chord as the control point of the apex (w the weight of the apex then).
 */
export function tessellateConic(start: UV, apex: UV, end: UV, rho: number, pxPerMm?: number, tolerancePx = CURVE_TOLERANCE_PX): UV[] {
  const w = conicWeight(rho);
  const scale = pxPerMm ?? referenceScale(sizeOf([start, apex, end]));
  const toleranceMm = tolerancePx / scale;
  const out: UV[] = [start];
  const piece = (h0: Homogeneous, h1: Homogeneous, h2: Homogeneous, depth: number): void => {
    const p0: UV = [h0[0] / h0[2], h0[1] / h0[2]], p1: UV = [h1[0] / h1[2], h1[1] / h1[2]], p2: UV = [h2[0] / h2[2], h2[1] / h2[2]];
    const cx = p2[0] - p0[0], cy = p2[1] - p0[1];
    const chord = Math.hypot(cx, cy);
    const apexDistance = chord < 1e-12 ? Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) : Math.abs((p1[0] - p0[0]) * cy - (p1[1] - p0[1]) * cx) / chord;
    const normalised = h1[2] / Math.sqrt(h0[2] * h2[2]);
    const deviation = (apexDistance * normalised) / (1 + normalised);
    if (depth >= MAX_CONIC_DEPTH || (depth >= 1 && deviation <= toleranceMm)) {
      out.push(p2);
      return;
    }
    const h01 = mix(h0, h1), h12 = mix(h1, h2), h012 = mix(h01, h12);
    piece(h0, h01, h012, depth + 1);
    piece(h012, h12, h2, depth + 1);
  };
  piece([start[0], start[1], 1], [apex[0] * w, apex[1] * w, w], [end[0], end[1], 1], 0);
  return out;
}

// --- text outlines ----------------------------------------------------------------------------------------------------------

/** The stored path codes of a text outline: 0 start, 1 line, 2 quadratic Bezier, 3 cubic Bezier. */
const PATH_NUMBERS: Readonly<Record<number, number>> = { 0: 2, 1: 2, 2: 4, 3: 6 };

/** The segments of a quadratic or cubic Bezier piece needed for the tolerance: a segment of parameter length h is off by at most M h^2 / 8. */
function bezierSteps(second: number, scale: number, tolerancePx: number): number {
  return Math.min(MAX_OUTLINE_STEPS, Math.max(1, Math.ceil(Math.sqrt((second * scale) / (8 * tolerancePx)))));
}

/**
 * The closed polylines of a text, one per outline, in sketch coordinates: a point (x, y) of an outline lies at anchor + x along + y across,
 * `along` the unit direction of the baseline and `across` its quarter turn counter-clockwise. Each polyline ends at its first point. A
 * malformed path (unknown code, too few numbers, a number that is not finite) ends its outline where it breaks.
 */
export function tessellateText(anchor: UV, along: UV, contours: readonly (readonly number[])[], pxPerMm?: number, tolerancePx = CURVE_TOLERANCE_PX): UV[][] {
  const across: UV = [-along[1], along[0]];
  const place = (x: number, y: number): UV => [anchor[0] + x * along[0] + y * across[0], anchor[1] + x * along[1] + y * across[1]];
  let scale = pxPerMm;
  if (scale === undefined) {
    // The whole text is drawn for a size of about 800 px.
    let max = 0;
    for (const path of contours) for (const v of path) if (Number.isFinite(v)) max = Math.max(max, Math.abs(v));
    scale = referenceScale(2 * max);
  }
  const out: UV[][] = [];
  for (const path of contours) {
    const points: UV[] = [];
    let cx = 0, cy = 0, i = 0;
    while (i < path.length) {
      const code = path[i]!;
      const count = PATH_NUMBERS[code];
      if (count === undefined || i + 1 + count > path.length) break;
      const nums = path.slice(i + 1, i + 1 + count);
      if (!nums.every(Number.isFinite)) break;
      i += 1 + count;
      if (code === 0 || code === 1) {
        [cx, cy] = [nums[0]!, nums[1]!];
        points.push(place(cx, cy));
      } else if (code === 2) {
        const [qx, qy, ex, ey] = nums as [number, number, number, number];
        const steps = bezierSteps(2 * Math.hypot(cx - 2 * qx + ex, cy - 2 * qy + ey), scale, tolerancePx);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, u = 1 - t;
          points.push(place(u * u * cx + 2 * u * t * qx + t * t * ex, u * u * cy + 2 * u * t * qy + t * t * ey));
        }
        [cx, cy] = [ex, ey];
      } else {
        const [ax, ay, bx, by, ex, ey] = nums as [number, number, number, number, number, number];
        const second = 6 * Math.max(Math.hypot(cx - 2 * ax + bx, cy - 2 * ay + by), Math.hypot(ax - 2 * bx + ex, ay - 2 * by + ey));
        const steps = bezierSteps(second, scale, tolerancePx);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, u = 1 - t;
          const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
          points.push(place(b0 * cx + b1 * ax + b2 * bx + b3 * ex, b0 * cy + b1 * ay + b2 * by + b3 * ey));
        }
        [cx, cy] = [ex, ey];
      }
    }
    if (points.length >= 2) {
      // An outline that already ends on its start (the usual case) is not given a second, zero-length closing segment.
      const first = points[0]!, last = points[points.length - 1]!;
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-9) points.push(first);
      else points[points.length - 1] = first;
      out.push(points);
    }
  }
  return out;
}

// --- helpers on polylines ---------------------------------------------------------------------------------------------------

/** The point halfway along a polyline (by length) and the unit direction of the polyline there; null for a polyline without length. */
export function polylineMiddle(points: readonly UV[]): { at: UV; tangent: UV } | null {
  let length = 0;
  for (let i = 0; i + 1 < points.length; i++) length += Math.hypot(points[i + 1]![0] - points[i]![0], points[i + 1]![1] - points[i]![1]);
  if (!(length > 0)) return null;
  let walked = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg > 0 && walked + seg >= length / 2) {
      const s = (length / 2 - walked) / seg;
      return { at: [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], tangent: [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg] };
    }
    walked += seg;
  }
  return null;
}

/**
 * The box around the control points of the outlines of a text in sketch coordinates (the curve lies inside the hull of its control points,
 * so the box is at most a little larger than the text). Cheap: no tessellation. Null for a text without a usable outline.
 */
export function textControlBox(anchor: UV, along: UV, contours: readonly (readonly number[])[]): { min: UV; max: UV } | null {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  for (const path of contours) {
    let i = 0;
    while (i < path.length) {
      const count = PATH_NUMBERS[path[i]!];
      if (count === undefined || i + 1 + count > path.length) break;
      for (let k = 0; k < count; k += 2) {
        const x = path[i + 1 + k]!, y = path[i + 2 + k]!;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const u = anchor[0] + x * along[0] - y * along[1], v = anchor[1] + x * along[1] + y * along[0];
        minU = Math.min(minU, u); maxU = Math.max(maxU, u);
        minV = Math.min(minV, v); maxV = Math.max(maxV, v);
      }
      i += 1 + count;
    }
  }
  return minU > maxU ? null : { min: [minU, minV], max: [maxU, maxV] };
}
