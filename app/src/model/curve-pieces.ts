// Exact pieces of the curves of a sketch, and the parameter of a point on a curve. Pure maths in sketch coordinates (mm); nothing here knows
// constraints, ids or the editor (curve-rewrite.ts builds on it).
//
// The parameter t of every kind is the one of the protocol (CurveCut.t in protocol/engine-protocol.json), so a cut the engine reports can be
// used here as it comes:
//   line         0 at p1, 1 at p2 (beyond for an extension)
//   circle       the angle in rad from +u, counter-clockwise, 0 to 2 pi
//   arc          the angle in rad from its start, counter-clockwise, 0 to its sweep
//   ellipse      the angle t of the ellipse from majorEnd, counter-clockwise: point = center + cos t (majorEnd - center) + sin t (minorEnd - center)
//   ellipse arc  the same t of its whole ellipse, from the t of its start (0 to 2 pi) to that of its end (above the start, possibly beyond 2 pi)
//   spline       its knots, first to last (a closed spline: one period from the first knot)
//   conic        0 at start, 1 at end: the parameter of the rational quadratic Bezier curve start, apex, end with the weights 1, w, 1
//
// A piece is again a curve of a kind the sketch has, and it lies exactly on the original:
//   - a circle becomes an arc, an ellipse an ellipse arc (the same circle or ellipse, two angles);
//   - a spline piece comes from inserting its end parameters as knots until they are clamped (Boehm's knot insertion) and keeping the poles
//     between them: a fit point spline's piece again has one pole more than its knots plus one, with the inner knots as simple as before, and a
//     closed spline's piece is open (both ends clamped);
//   - a conic piece is the rational de Casteljau subdivision of its Bezier curve, brought back to the standard form with end weights 1: its new
//     middle weight w' = W1 / sqrt(W0 W2) gives the new fullness rho = w' / (1 + w').
// These were measured against OCCT's Geom2d_BSplineCurve::Segment; the tests check the same numbers.
import { evaluateSpline, type SplineData } from "./spline-math.ts";

export type Pt = readonly [number, number];

const TAU = Math.PI * 2;

export interface LineGeom {
  kind: "line";
  p1: Pt;
  p2: Pt;
}
export interface CircleGeom {
  kind: "circle";
  center: Pt;
  radius: number;
}
export interface ArcGeom {
  kind: "arc";
  center: Pt;
  radius: number;
  /** Angle of the start from +u (rad). */
  startAngle: number;
  /** Counter-clockwise sweep from the start, in (0, 2 pi]. */
  sweep: number;
}
export interface EllipseGeom {
  kind: "ellipse";
  center: Pt;
  /** majorEnd - center. */
  major: Pt;
  /** minorEnd - center (a quarter turn counter-clockwise from major). */
  minor: Pt;
}
export interface EllipseArcGeom {
  kind: "ellipseArc";
  center: Pt;
  major: Pt;
  minor: Pt;
  /** t of the start, in [0, 2 pi). */
  t0: number;
  /** t of the end, in (t0, t0 + 2 pi). */
  t1: number;
}
export interface SplineGeom {
  kind: "spline";
  degree: number;
  poles: readonly Pt[];
  /** Distinct knots, strictly increasing. */
  knots: readonly number[];
  mults: readonly number[];
  /** Closed as SketchSpline.periodic describes it (OCCT's layout: the multiplicities without the last add up to the poles). */
  periodic: boolean;
}
export interface ConicGeom {
  kind: "conic";
  start: Pt;
  apex: Pt;
  end: Pt;
  /** Fullness, 0 < rho < 1 (middle weight rho / (1 - rho)). */
  rho: number;
}

export type CurveGeom = LineGeom | CircleGeom | ArcGeom | EllipseGeom | EllipseArcGeom | SplineGeom | ConicGeom;
export type CurveKind = CurveGeom["kind"];

// ---------------------------------------------------------------------------------------------------------------------
// Reading a curve of a sketch (or of a view: the lists have the same fields)

interface PointLike {
  id: string;
  x: number;
  y: number;
}
interface Ided {
  id: string;
}

/**
 * What a curve is read from: the points and curve lists of a SketchData or a SketchView, and optionally the projected geometry of a face
 * (its lines, circles and arcs are curves too).
 */
export interface GeometrySource {
  points: readonly PointLike[];
  lines?: readonly (Ided & { p1: string; p2: string })[];
  circles?: readonly (Ided & { center: string; radius: number })[];
  arcs?: readonly (Ided & { center: string; start: string; end: string })[];
  ellipses?: readonly (Ided & { center: string; majorEnd: string; minorEnd: string })[];
  ellipseArcs?: readonly (Ided & { center: string; majorEnd: string; minorEnd: string; start: string; end: string })[];
  splines?: readonly (Ided & { degree: number; poles: readonly string[]; knots: readonly number[]; mults: readonly number[]; periodic?: true })[];
  conics?: readonly (Ided & { start: string; apex: string; end: string; rho: { value: number } })[];
  projected?: {
    points: readonly PointLike[];
    lines: readonly (Ided & { p1: string; p2: string })[];
    circles: readonly (Ided & { center: string; radius: number })[];
    arcs: readonly (Ided & { center: string; start: string; end: string })[];
  } | null;
}

/** The counter-clockwise angle from `from` to `to` in [0, 2 pi). */
export function ccwAngle(from: number, to: number): number {
  const s = (to - from) % TAU;
  return s < 0 ? s + TAU : s;
}

/** The parameter of a point on an ellipse (exact for a point on it): the angle from major, counter-clockwise, in [0, 2 pi). */
function ellipseAngle(center: Pt, major: Pt, minor: Pt, p: Pt): number {
  const dx = p[0] - center[0];
  const dy = p[1] - center[1];
  const a = (dx * major[0] + dy * major[1]) / (major[0] * major[0] + major[1] * major[1]);
  const b = (dx * minor[0] + dy * minor[1]) / (minor[0] * minor[0] + minor[1] * minor[1]);
  return ccwAngle(0, Math.atan2(b, a));
}

/**
 * The geometry of the curve `id`, read from the sketch's points (own curves, then the projected lines, circles and arcs). Null when the id is no
 * curve with geometry (a point, a text, a constraint, an unknown id) or when a point it needs is missing.
 */
export function curveGeometry(s: GeometrySource, id: string): CurveGeom | null {
  const at = (pid: string): Pt | null => {
    const p = s.points.find((q) => q.id === pid) ?? s.projected?.points.find((q) => q.id === pid);
    return p ? [p.x, p.y] : null;
  };
  const line = s.lines?.find((l) => l.id === id) ?? s.projected?.lines.find((l) => l.id === id);
  if (line) {
    const [p1, p2] = [at(line.p1), at(line.p2)];
    return p1 && p2 ? { kind: "line", p1, p2 } : null;
  }
  const circle = s.circles?.find((c) => c.id === id) ?? s.projected?.circles.find((c) => c.id === id);
  if (circle) {
    const center = at(circle.center);
    return center ? { kind: "circle", center, radius: circle.radius } : null;
  }
  const arc = s.arcs?.find((a) => a.id === id) ?? s.projected?.arcs.find((a) => a.id === id);
  if (arc) {
    const [c, a, b] = [at(arc.center), at(arc.start), at(arc.end)];
    if (!c || !a || !b) return null;
    const startAngle = Math.atan2(a[1] - c[1], a[0] - c[0]);
    const sweep = ccwAngle(startAngle, Math.atan2(b[1] - c[1], b[0] - c[0]));
    return { kind: "arc", center: c, radius: Math.hypot(a[0] - c[0], a[1] - c[1]), startAngle, sweep: sweep === 0 ? TAU : sweep };
  }
  const ellipse = s.ellipses?.find((e) => e.id === id);
  if (ellipse) {
    const [c, m, n] = [at(ellipse.center), at(ellipse.majorEnd), at(ellipse.minorEnd)];
    return c && m && n ? { kind: "ellipse", center: c, major: [m[0] - c[0], m[1] - c[1]], minor: [n[0] - c[0], n[1] - c[1]] } : null;
  }
  const ea = s.ellipseArcs?.find((e) => e.id === id);
  if (ea) {
    const [c, m, n, a, b] = [at(ea.center), at(ea.majorEnd), at(ea.minorEnd), at(ea.start), at(ea.end)];
    if (!c || !m || !n || !a || !b) return null;
    const major: Pt = [m[0] - c[0], m[1] - c[1]];
    const minor: Pt = [n[0] - c[0], n[1] - c[1]];
    const t0 = ellipseAngle(c, major, minor, a);
    const span = ccwAngle(t0, ellipseAngle(c, major, minor, b));
    return { kind: "ellipseArc", center: c, major, minor, t0, t1: t0 + (span === 0 ? TAU : span) };
  }
  const spline = s.splines?.find((n) => n.id === id);
  if (spline) {
    const records = spline.poles.map((pid) => s.points.find((q) => q.id === pid) ?? s.projected?.points.find((q) => q.id === pid));
    if (records.some((p) => p === undefined)) return null;
    // The same spline on the same points is the same geometry object, so what is worked out from it once (openForm) is found again.
    const known = splineGeoms.get(spline);
    if (known && known.records.length === records.length && known.records.every((p, i) => p === records[i])) return known.geom;
    const geom: SplineGeom = { kind: "spline", degree: spline.degree, poles: records.map((p) => [p!.x, p!.y] as Pt), knots: [...spline.knots], mults: [...spline.mults], periodic: spline.periodic === true };
    splineGeoms.set(spline, { records: records as readonly PointLike[], geom });
    return geom;
  }
  const conic = s.conics?.find((o) => o.id === id);
  if (conic) {
    const [a, x, b] = [at(conic.start), at(conic.apex), at(conic.end)];
    return a && x && b ? { kind: "conic", start: a, apex: x, end: b, rho: conic.rho.value } : null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Parameter range

export interface ParameterRange {
  lo: number;
  hi: number;
  /** A closed curve (circle, ellipse, closed spline): hi - lo is one period and a piece may run across lo. */
  closed: boolean;
}

export function parameterRange(g: CurveGeom): ParameterRange {
  switch (g.kind) {
    case "line":
    case "conic":
      return { lo: 0, hi: 1, closed: false };
    case "circle":
    case "ellipse":
      return { lo: 0, hi: TAU, closed: true };
    case "arc":
      return { lo: 0, hi: g.sweep, closed: false };
    case "ellipseArc":
      return { lo: g.t0, hi: g.t1, closed: false };
    case "spline":
      return { lo: g.knots[0]!, hi: g.knots[g.knots.length - 1]!, closed: g.periodic };
  }
}

/** t brought into [lo, lo + period) for a closed curve; unchanged for an open one. */
export function wrapParameter(g: CurveGeom, t: number): number {
  const r = parameterRange(g);
  if (!r.closed) return t;
  const period = r.hi - r.lo;
  const k = (t - r.lo) % period;
  return r.lo + (k < 0 ? k + period : k);
}

// ---------------------------------------------------------------------------------------------------------------------
// Splines in open form

/** A B-spline as a flat knot vector and its poles (clamped or not), valid on U[degree] .. U[poles]. */
interface FlatSpline {
  degree: number;
  U: number[];
  P: Pt[];
  /** One weight per pole (a conic); absent: every weight 1. */
  W?: number[];
}

function flatKnots(knots: readonly number[], mults: readonly number[]): number[] {
  const out: number[] = [];
  knots.forEach((k, i) => {
    for (let n = 0; n < (mults[i] ?? 0); n += 1) out.push(k);
  });
  return out;
}

/**
 * The spline in an open (non-periodic) form that is valid over [knots[0], knots[0] + 2 periods] for a closed spline, so a piece across the seam
 * lies inside it. The pole order follows OCCT's BSplCLib, which the engine's kernel writes the document with: the span that ends at flat knot
 * j starts at pole j + 1 - mults[0], poles and knots wrapping by the period (the viewport reads the document the same way, viewport/sketch/curves.ts).
 */
function openForm(g: SplineGeom): FlatSpline {
  let made = openForms.get(g);
  if (!made) {
    openFormsBuilt += 1;
    made = buildOpenForm(g);
    openForms.set(g, made);
  }
  // A copy: knot insertion works on it in place.
  return { degree: made.degree, U: [...made.U], P: [...made.P] };
}

/**
 * The open forms already worked out (a pointer that moves over a spline asks for the same curve many times). Keyed by the geometry object, which
 * curveGeometry hands out once per spline and pole points (splineGeoms): the elements of a sketch are never changed in place, a changed point or
 * spline is a new object, so an entry is found exactly while the spline and its points are what they were.
 */
const openForms = new WeakMap<SplineGeom, FlatSpline>();

/** The geometry of each spline element, with the point records it was read from (see openForms). */
const splineGeoms = new WeakMap<object, { records: readonly PointLike[]; geom: SplineGeom }>();

/** How many open forms were worked out so far (for the test that the cache is found again). */
let openFormsBuilt = 0;
export const openFormBuildCount = (): number => openFormsBuilt;

function buildOpenForm(g: SplineGeom): FlatSpline {
  const p = g.degree;
  if (!g.periodic) return { degree: p, U: flatKnots(g.knots, g.mults), P: [...g.poles] };
  const flat = flatKnots(g.knots, g.mults);
  const n = g.poles.length;
  const total = flat.length;
  const first = g.mults[0]!;
  const period = g.knots[g.knots.length - 1]! - g.knots[0]!;
  const flatAt = (index: number): number => {
    let k = index;
    let shift = 0;
    while (k < 0) {
      k += n;
      shift -= period;
    }
    while (k >= total) {
      k -= n;
      shift += period;
    }
    return flat[k]! + shift;
  };
  // U[k] = flat knot k - p, so U[p] is the first knot; 2n + 2p + 1 knots cover two periods.
  const U: number[] = [];
  for (let k = 0; k <= 2 * n + 2 * p; k += 1) U.push(flatAt(k - p));
  const P: Pt[] = [];
  for (let i = 0; i < U.length - p - 1; i += 1) P.push(g.poles[(((i + 1 - first) % n) + n) % n]!);
  return { degree: p, U, P };
}

/** The distinct knots and multiplicities of a flat knot vector. */
function distinctKnots(U: readonly number[]): { knots: number[]; mults: number[] } {
  const knots: number[] = [];
  const mults: number[] = [];
  for (const u of U) {
    if (knots.length > 0 && knots[knots.length - 1] === u) mults[mults.length - 1]! += 1;
    else {
      knots.push(u);
      mults.push(1);
    }
  }
  return { knots, mults };
}

/** Point and derivatives (up to 2) of a flat spline at u through spline-math's evaluation (Piegl and Tiller A2.3/A4.2). */
function evaluateFlat(f: FlatSpline, u: number, derivatives = 2): Pt[] {
  const { knots, mults } = distinctKnots(f.U);
  const data: SplineData = { degree: f.degree, poles: f.P.map((p) => ({ x: p[0], y: p[1] })), knots, mults, ...(f.W ? { weights: f.W } : {}) };
  return evaluateSpline(data, u, derivatives).map((v) => [v.x, v.y] as const);
}

/** The number of times u is in U. */
const multiplicity = (U: readonly number[], u: number): number => U.filter((k) => k === u).length;

/**
 * Inserts u once (Boehm's algorithm, Piegl and Tiller A5.1 with r = 1) into the spline, in place: the curve stays the same, one pole more.
 * u must lie in U[degree] .. U[poles].
 */
function insertKnot(f: FlatSpline, u: number): void {
  const p = f.degree;
  const { U, P } = f;
  // The span: the last k with U[k] <= u (and not beyond the last pole's span).
  let k = Math.min(U.length - 2, P.length - 1);
  while (k > p && U[k]! > u) k -= 1;
  const s = multiplicity(U, u);
  const Q: Pt[] = [];
  for (let i = 0; i <= P.length; i += 1) {
    if (i <= k - p) Q.push(P[i]!);
    else if (i <= k - s) {
      const alpha = (u - U[i]!) / (U[i + p]! - U[i]!);
      Q.push([alpha * P[i]![0] + (1 - alpha) * P[i - 1]![0], alpha * P[i]![1] + (1 - alpha) * P[i - 1]![1]]);
    } else Q.push(P[i - 1]!);
  }
  U.splice(k + 1, 0, u);
  f.P = Q;
}

/** A parameter within this distance of a knot (relative to the knot span of the curve) is that knot: no piece of zero length is made. */
export const KNOT_SNAP = 1e-12;

/** u snapped onto a knot of U that is within KNOT_SNAP of the range, else u. */
function snapToKnot(U: readonly number[], u: number): number {
  const scale = Math.max(1, Math.abs(U[U.length - 1]! - U[0]!));
  for (const k of U) if (Math.abs(k - u) <= KNOT_SNAP * scale) return k;
  return u;
}

/** The piece of a spline from a to b (a < b inside its open form): open, clamped at both ends. */
function splinePiece(g: SplineGeom, a: number, b: number): SplineGeom {
  const f = openForm(g);
  const p = f.degree;
  const A = snapToKnot(f.U, a);
  const B = snapToKnot(f.U, b);
  while (multiplicity(f.U, A) < p) insertKnot(f, A);
  while (multiplicity(f.U, B) < p) insertKnot(f, B);
  // C(A) is the pole before the last copy of A minus the degree; C(B) the pole before the first copy of B.
  const lastA = f.U.lastIndexOf(A);
  const firstB = f.U.indexOf(B);
  const poles = f.P.slice(lastA - p, firstB);
  const inner = f.U.slice(lastA + 1, firstB);
  const { knots, mults } = distinctKnots([...new Array<number>(p + 1).fill(A), ...inner, ...new Array<number>(p + 1).fill(B)]);
  return { kind: "spline", degree: p, poles, knots, mults, periodic: false };
}

// ---------------------------------------------------------------------------------------------------------------------
// Conics as rational quadratic Bezier curves

const conicWeight = (rho: number): number => rho / (1 - rho);

/** The conic as a rational B-spline (knots 0, 1 clamped, weights 1, w, 1). */
function conicFlat(g: ConicGeom): FlatSpline {
  return { degree: 2, U: [0, 0, 0, 1, 1, 1], P: [g.start, g.apex, g.end], W: [1, conicWeight(g.rho), 1] };
}

/** The blossom B(u, v) of the conic in homogeneous coordinates (x w, y w, w). */
function conicBlossom(g: ConicGeom, u: number, v: number): [number, number, number] {
  const w = conicWeight(g.rho);
  const b0 = (1 - u) * (1 - v);
  const b1 = (1 - u) * v + u * (1 - v);
  const b2 = u * v;
  return [b0 * g.start[0] + b1 * w * g.apex[0] + b2 * g.end[0], b0 * g.start[1] + b1 * w * g.apex[1] + b2 * g.end[1], b0 + b1 * w + b2];
}

/** The piece of a conic from a to b (0 <= a < b <= 1), in standard form (end weights 1); the middle weight gives the new rho. */
function conicPiece(g: ConicGeom, a: number, b: number): ConicGeom {
  const h0 = conicBlossom(g, a, a);
  const h1 = conicBlossom(g, a, b);
  const h2 = conicBlossom(g, b, b);
  const w = h1[2] / Math.sqrt(h0[2] * h2[2]);
  return { kind: "conic", start: [h0[0] / h0[2], h0[1] / h0[2]], apex: [h1[0] / h1[2], h1[1] / h1[2]], end: [h2[0] / h2[2], h2[1] / h2[2]], rho: w / (1 + w) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Points and derivatives

/** The point at t and its first two derivatives by t. A spline or conic is taken at the nearest end beyond its range. */
export function derivativesAt(g: CurveGeom, t: number): [Pt, Pt, Pt] {
  switch (g.kind) {
    case "line": {
      const d: Pt = [g.p2[0] - g.p1[0], g.p2[1] - g.p1[1]];
      return [[g.p1[0] + t * d[0], g.p1[1] + t * d[1]], d, [0, 0]];
    }
    case "circle":
    case "arc": {
      const angle = g.kind === "arc" ? g.startAngle + t : t;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const r = g.radius;
      return [[g.center[0] + r * c, g.center[1] + r * s], [-r * s, r * c], [-r * c, -r * s]];
    }
    case "ellipse":
    case "ellipseArc": {
      const c = Math.cos(t);
      const s = Math.sin(t);
      const { center, major: m, minor: n } = g;
      return [
        [center[0] + c * m[0] + s * n[0], center[1] + c * m[1] + s * n[1]],
        [-s * m[0] + c * n[0], -s * m[1] + c * n[1]],
        [-c * m[0] - s * n[0], -c * m[1] - s * n[1]],
      ];
    }
    case "spline": {
      const f = openForm(g);
      const [p, d1 = [0, 0], d2 = [0, 0]] = evaluateFlat(f, g.periodic ? wrapParameter(g, t) : t);
      return [p!, d1, d2];
    }
    case "conic": {
      const [p, d1 = [0, 0], d2 = [0, 0]] = evaluateFlat(conicFlat(g), t);
      return [p!, d1, d2];
    }
  }
}

/** The point of the curve at t. */
export function pointAt(g: CurveGeom, t: number): Pt {
  if (g.kind === "conic") {
    const h = conicBlossom(g, t, t);
    return [h[0] / h[2], h[1] / h[2]];
  }
  return derivativesAt(g, t)[0];
}

/** The start and end point of an open curve (null for a closed one). */
export function curveEnds(g: CurveGeom): [Pt, Pt] | null {
  const r = parameterRange(g);
  return r.closed ? null : [pointAt(g, r.lo), pointAt(g, r.hi)];
}

export interface Nearest {
  /** The parameter of the nearest point (within the range; wrapped into one period for a closed curve). */
  t: number;
  point: Pt;
  distance: number;
}

/** Samples per knot span (or per curve) for the start of the nearest-point search of a spline, a conic or an ellipse. */
const SEARCH_SAMPLES = 24;

/**
 * The nearest point of the curve to p within its parameter range (an open curve's ends included). Exact for lines, circles and arcs, and for
 * a point that lies on an ellipse; otherwise sampled and refined by Newton's method on (C(t) - p) . C'(t) = 0.
 */
export function nearestParameter(g: CurveGeom, p: Pt): Nearest {
  const range = parameterRange(g);
  const result = (t: number): Nearest => {
    const q = pointAt(g, t);
    return { t, point: q, distance: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  };
  switch (g.kind) {
    case "line": {
      const d: Pt = [g.p2[0] - g.p1[0], g.p2[1] - g.p1[1]];
      const len2 = d[0] * d[0] + d[1] * d[1];
      const t = len2 === 0 ? 0 : ((p[0] - g.p1[0]) * d[0] + (p[1] - g.p1[1]) * d[1]) / len2;
      return result(Math.min(1, Math.max(0, t)));
    }
    case "circle":
      return result(ccwAngle(0, Math.atan2(p[1] - g.center[1], p[0] - g.center[0])));
    case "arc": {
      const t = ccwAngle(g.startAngle, Math.atan2(p[1] - g.center[1], p[0] - g.center[0]));
      if (t <= g.sweep) return result(t);
      // Beyond the arc: the nearer end.
      const a = result(0);
      const b = result(g.sweep);
      return a.distance <= b.distance ? a : b;
    }
    case "ellipse":
    case "ellipseArc":
    case "spline":
    case "conic":
      break;
  }
  // Start values: samples over the range (per knot span for a spline), the best one refined.
  const starts: number[] = [];
  if (g.kind === "spline") {
    for (let i = 0; i + 1 < g.knots.length; i += 1) for (let k = 0; k < SEARCH_SAMPLES; k += 1) starts.push(g.knots[i]! + ((g.knots[i + 1]! - g.knots[i]!) * k) / SEARCH_SAMPLES);
    starts.push(range.hi);
  } else {
    const n = g.kind === "conic" ? SEARCH_SAMPLES : 4 * SEARCH_SAMPLES;
    for (let k = 0; k <= n; k += 1) starts.push(range.lo + ((range.hi - range.lo) * k) / n);
  }
  if (g.kind === "ellipse" || g.kind === "ellipseArc") {
    const guess = ellipseAngle(g.center, g.major, g.minor, p);
    starts.push(g.kind === "ellipseArc" ? (guess < g.t0 ? guess + TAU : guess) : guess);
  }
  let best = result(starts[0]!);
  for (const t of starts) {
    const r = result(Math.min(range.hi, Math.max(range.lo, t)));
    if (r.distance < best.distance) best = r;
  }
  let t = best.t;
  for (let i = 0; i < 30; i += 1) {
    const [q, d1, d2] = derivativesAt(g, t);
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    const f = ex * d1[0] + ey * d1[1];
    const df = d1[0] * d1[0] + d1[1] * d1[1] + ex * d2[0] + ey * d2[1];
    if (!(Math.abs(df) > 0)) break;
    let next = t - f / df;
    if (range.closed) next = wrapParameter(g, next);
    else next = Math.min(range.hi, Math.max(range.lo, next));
    const done = Math.abs(next - t) <= 1e-15 * Math.max(1, Math.abs(t));
    t = next;
    if (done) break;
  }
  const refined = result(t);
  return refined.distance <= best.distance ? refined : best;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pieces

/**
 * The exact piece of the curve from t0 to t1, as a curve of the kind the sketch keeps it in: a line, an arc (also from a circle), an ellipse arc
 * (also from an ellipse), an open spline (also from a closed one), a conic. On an open curve t0 < t1; a line, an arc and an ellipse arc may
 * also reach beyond their ends (an extension). On a closed curve the piece runs forward from t0 to t1 and may cross the seam (t1 is taken
 * above t0, at most one period on). Throws RangeError for an empty piece.
 */
export function curvePiece(g: CurveGeom, t0: number, t1: number): LineGeom | ArcGeom | EllipseArcGeom | SplineGeom | ConicGeom {
  const range = parameterRange(g);
  let a = t0;
  let b = t1;
  if (range.closed) {
    const period = range.hi - range.lo;
    a = wrapParameter(g, t0);
    b = wrapParameter(g, t1);
    if (b <= a) b += period;
  }
  if (!(b > a)) throw new RangeError(`A piece of a curve needs its end after its start (from ${t0} to ${t1}).`);
  switch (g.kind) {
    case "line":
      return { kind: "line", p1: pointAt(g, a), p2: pointAt(g, b) };
    case "circle":
      return { kind: "arc", center: g.center, radius: g.radius, startAngle: a, sweep: b - a };
    case "arc":
      return { kind: "arc", center: g.center, radius: g.radius, startAngle: g.startAngle + a, sweep: b - a };
    case "ellipse":
    case "ellipseArc": {
      const start = wrapParameter({ kind: "ellipse", center: g.center, major: g.major, minor: g.minor }, a);
      return { kind: "ellipseArc", center: g.center, major: g.major, minor: g.minor, t0: start, t1: start + (b - a) };
    }
    case "spline":
      return splinePiece(g, a, b);
    case "conic":
      return conicPiece(g, a, b);
  }
}

/** A closed curve becomes another kind when it is cut (circle → arc, ellipse → ellipse arc); every other kind stays what it is. */
export function pieceKind(kind: CurveKind): CurveKind {
  return kind === "circle" ? "arc" : kind === "ellipse" ? "ellipseArc" : kind;
}
