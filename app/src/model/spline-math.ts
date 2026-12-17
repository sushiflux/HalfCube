// The mathematics of the splines a sketch holds, worked out on the UI side so the first shape of a spline needs no engine round trip and a
// curvature comb can be read from the document alone:
//
//   - The knots of a fit point spline: the running chord lengths between the fit points, in mm (chordKnots).
//   - The poles of a fit point spline through its fit points with natural ends (no bending at the start and the end: the second derivative
//     is zero there): a banded linear system, the same equations the engine's solver holds afterwards (interpolateNatural). The start
//     solution matters: the solver only keeps the spline where it is, so a pole set that is not the natural interpolation would be held
//     for good. An end that is "free" (another curve fixes the direction there) has no natural condition; its pole next to the end is
//     held where it is instead.
//   - The same for a closed spline (document: periodic): its knots run once round and back to the first fit point (closedKnots), its poles are
//     the ones that pass through the fit points with the direction and the bending continuous everywhere, the start included
//     (interpolateClosed). It has no ends, so nothing about it is natural or free.
//   - The knots and multiplicities of a control point spline (uniform; clamped, controlKnots, or closed, closedControlKnots).
//   - Evaluation of a B-spline or a rational one (a conic is a rational quadratic Bezier curve) with its derivatives (evaluateSpline),
//     which a curvature comb needs.
//
// Everything is plain numbers in sketch coordinates (mm); nothing here knows the document.
export interface Vec {
  x: number;
  y: number;
}

/** What a spline needs to be evaluated: knots with multiplicities (clamped, or of one round of a closed spline), poles and optionally weights (rational). */
export interface SplineData {
  degree: number;
  poles: readonly Vec[];
  knots: readonly number[];
  mults: readonly number[];
  /** One weight per pole; absent: every weight 1. */
  weights?: readonly number[];
  /** Closed and smooth where it closes (SketchSpline.periodic): the multiplicities without the last add up to the poles. Absent: open. */
  periodic?: boolean;
}

/** The degree of a fit point spline. */
export const FIT_DEGREE = 3;
/** Fewest points of a closed spline, fit points or control points alike: two would go there and back on one line. */
export const MIN_CLOSED_POINTS = 3;
/** Two fit points closer than this (mm) are the same point for a spline: their chord would be no knot step. */
export const MIN_CHORD_MM = 1e-9;

/** The knot vector with every distinct knot repeated by its multiplicity. */
export function expandKnots(knots: readonly number[], mults: readonly number[]): number[] {
  const out: number[] = [];
  knots.forEach((k, i) => {
    for (let n = 0; n < (mults[i] ?? 0); n += 1) out.push(k);
  });
  return out;
}

/** The running chord lengths of the points in mm, starting at 0: the knots of a fit point spline. Throws RangeError for two equal neighbours. */
export function chordKnots(points: readonly Vec[]): number[] {
  const knots = [0];
  for (let i = 1; i < points.length; i += 1) {
    const chord = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    if (!(chord > MIN_CHORD_MM)) throw new RangeError(`Fit points ${i} and ${i + 1} of a spline are at the same place.`);
    knots.push(knots[i - 1]! + chord);
  }
  return knots;
}

/** The multiplicities of a clamped cubic with simple inner knots: 4, 1 ... 1, 4 (two knots: 4, 4). */
export function fitMults(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i === 0 || i === count - 1 ? FIT_DEGREE + 1 : 1));
}

/** The number of poles of a fit point spline with this many fit points. */
export const fitPoleCount = (fitPoints: number): number => fitPoints + 2;

/**
 * The knots and multiplicities of an open control point spline with `poleCount` poles: uniform steps of 1 (0 ... poleCount - degree),
 * clamped. The shape of such a spline does not depend on the step, so no positions are needed (a pole that falls out of a spline is
 * handled the same way).
 */
export function controlKnots(poleCount: number, degree: number): { knots: number[]; mults: number[] } {
  const distinct = poleCount - degree + 1;
  if (!(degree >= 1) || distinct < 2) throw new RangeError(`A spline of degree ${degree} needs at least ${degree + 1} poles, not ${poleCount}.`);
  return {
    knots: Array.from({ length: distinct }, (_, i) => i),
    mults: Array.from({ length: distinct }, (_, i) => (i === 0 || i === distinct - 1 ? degree + 1 : 1)),
  };
}

/** The degree a control point spline of that many poles gets when `asked` is the degree wanted (3 by default; at most one less than the poles). */
export const controlDegree = (poleCount: number, asked = 3): number => Math.min(asked, poleCount - 1);

/**
 * The knots of a closed spline through the points: the running chord lengths, the last chord leading back to the first point (one knot more than
 * points; the last one is the first place again, one round later). Throws RangeError for two equal neighbours, the last and the first included.
 */
export const closedKnots = (points: readonly Vec[]): number[] => chordKnots([...points, points[0]!]);

/** The multiplicities of a closed spline with this many points: every knot simple, so the curve is smooth everywhere, also where it closes. */
export const closedMults = (points: number): number[] => new Array<number>(points + 1).fill(1);

/** The knots and multiplicities of a closed control point spline with `poleCount` poles: uniform steps of 1, one per pole. */
export const closedControlKnots = (poleCount: number): { knots: number[]; mults: number[] } => ({ knots: Array.from({ length: poleCount + 1 }, (_, i) => i), mults: closedMults(poleCount) });

/** The degree a closed control point spline of that many poles gets when `asked` is the degree wanted: at most one per pole (one round holds no more knots). */
export const closedControlDegree = (poleCount: number, asked = 3): number => Math.min(asked, poleCount);

/**
 * A closed spline written without the wrap-around, over `periods` rounds from its first knot: the flat knots U and the index of the pole behind each
 * basis function (the poles repeat). Valid on U[degree] .. U[pole.length]. The pole order follows OCCT's BSplCLib, which the engine's kernel
 * reads the document with: the span that ends at flat knot j starts at pole j + 1 - mults[0], poles and knots wrapping by the period.
 */
export function unrollClosed(spline: Pick<SplineData, "degree" | "knots" | "mults">, poleCount: number, periods = 1): { U: number[]; pole: number[] } {
  const p = spline.degree;
  const n = poleCount;
  const flat = expandKnots(spline.knots, spline.mults);
  const first = spline.mults[0]!;
  const period = spline.knots[spline.knots.length - 1]! - spline.knots[0]!;
  const flatAt = (index: number): number => {
    let k = index;
    let shift = 0;
    while (k < 0) {
      k += n;
      shift -= period;
    }
    while (k >= flat.length) {
      k -= n;
      shift += period;
    }
    return flat[k]! + shift;
  };
  // U[k] = flat knot k - p, so U[p] is the first knot; a round has as many flat knots as poles.
  const U = Array.from({ length: periods * n + 2 * p + 1 }, (_, k) => flatAt(k - p));
  const pole = Array.from({ length: periods * n + p }, (_, i) => (((i + 1 - first) % n) + n) % n);
  return { U, pole };
}

/** The knot span of u: the index i with U[i] <= u < U[i+1], for the range U[degree] to U[poleCount] (the last span at the end). */
export function findSpan(degree: number, poleCount: number, u: number, U: readonly number[]): number {
  const n = poleCount - 1;
  if (u >= U[n + 1]!) return n;
  if (u <= U[degree]!) {
    // The first knot of a closed spline may be there several times: the span begins at its last copy.
    let first = degree;
    while (first < n && U[first + 1] === U[degree]) first += 1;
    return first;
  }
  let lo = degree;
  let hi = n + 1;
  let mid = (lo + hi) >> 1;
  while (u < U[mid]! || u >= U[mid + 1]!) {
    if (u < U[mid]!) hi = mid;
    else lo = mid;
    mid = (lo + hi) >> 1;
  }
  return mid;
}

/**
 * The non-zero basis functions and their derivatives at u in a span (Piegl and Tiller, The NURBS Book, A2.3): result[k][j] is the k-th
 * derivative of the basis function N(span - degree + j, degree), for k = 0 ... derivatives.
 */
export function basisDerivatives(span: number, u: number, degree: number, U: readonly number[], derivatives: number): number[][] {
  const p = degree;
  const ndu: number[][] = Array.from({ length: p + 1 }, () => new Array<number>(p + 1).fill(0));
  const left = new Array<number>(p + 1).fill(0);
  const right = new Array<number>(p + 1).fill(0);
  ndu[0]![0] = 1;
  for (let j = 1; j <= p; j += 1) {
    left[j] = u - U[span + 1 - j]!;
    right[j] = U[span + j]! - u;
    let saved = 0;
    for (let r = 0; r < j; r += 1) {
      ndu[j]![r] = right[r + 1]! + left[j - r]!;
      const temp = ndu[r]![j - 1]! / ndu[j]![r]!;
      ndu[r]![j] = saved + right[r + 1]! * temp;
      saved = left[j - r]! * temp;
    }
    ndu[j]![j] = saved;
  }
  const ders: number[][] = Array.from({ length: derivatives + 1 }, () => new Array<number>(p + 1).fill(0));
  for (let j = 0; j <= p; j += 1) ders[0]![j] = ndu[j]![p]!;
  const a: number[][] = [new Array<number>(p + 1).fill(0), new Array<number>(p + 1).fill(0)];
  for (let r = 0; r <= p; r += 1) {
    let s1 = 0;
    let s2 = 1;
    a[0]![0] = 1;
    for (let k = 1; k <= derivatives; k += 1) {
      let d = 0;
      const rk = r - k;
      const pk = p - k;
      if (r >= k) {
        a[s2]![0] = a[s1]![0]! / ndu[pk + 1]![rk]!;
        d = a[s2]![0]! * ndu[rk]![pk]!;
      }
      const j1 = rk >= -1 ? 1 : -rk;
      const j2 = r - 1 <= pk ? k - 1 : p - r;
      for (let j = j1; j <= j2; j += 1) {
        a[s2]![j] = (a[s1]![j]! - a[s1]![j - 1]!) / ndu[pk + 1]![rk + j]!;
        d += a[s2]![j]! * ndu[rk + j]![pk]!;
      }
      if (r <= pk) {
        a[s2]![k] = -a[s1]![k - 1]! / ndu[pk + 1]![r]!;
        d += a[s2]![k]! * ndu[r]![pk]!;
      }
      ders[k]![r] = d;
      [s1, s2] = [s2, s1];
    }
  }
  // Multiply by the factorial p! / (p - k)!.
  let factor = p;
  for (let k = 1; k <= derivatives; k += 1) {
    for (let j = 0; j <= p; j += 1) ders[k]![j]! *= factor;
    factor *= p - k;
  }
  return ders;
}

/** The parameter range of a spline: from its first to its last knot (a closed one is back at its start there). */
export function parameterRange(spline: Pick<SplineData, "knots">): [number, number] {
  return [spline.knots[0]!, spline.knots[spline.knots.length - 1]!];
}

/**
 * The point of a spline at u and its first `derivatives` derivatives (curve[0] the point), rational when the spline has weights. u
 * outside the parameter range is taken at the nearest end, for a closed spline at the same place of its round.
 */
export function evaluateSpline(spline: SplineData, u: number, derivatives = 2): Vec[] {
  const p = spline.degree;
  const closed = spline.periodic ? unrollClosed(spline, spline.poles.length) : null;
  const U = closed ? closed.U : expandKnots(spline.knots, spline.mults);
  const count = closed ? closed.pole.length : spline.poles.length;
  const [lo, hi] = parameterRange(spline);
  const t = closed && (u < lo || u > hi) ? lo + ((((u - lo) % (hi - lo)) + (hi - lo)) % (hi - lo)) : Math.min(hi, Math.max(lo, u));
  const span = findSpan(p, count, t, U);
  const du = Math.min(derivatives, p);
  const basis = basisDerivatives(span, t, p, U, du);
  const w = spline.weights;
  // Homogeneous derivatives: A (x * w, y * w) and the weight function W.
  const ax: number[] = [];
  const ay: number[] = [];
  const aw: number[] = [];
  for (let k = 0; k <= du; k += 1) {
    let x = 0;
    let y = 0;
    let weight = 0;
    for (let j = 0; j <= p; j += 1) {
      const index = closed ? closed.pole[span - p + j]! : span - p + j;
      const pole = spline.poles[index]!;
      const wj = w ? w[index]! : 1;
      const b = basis[k]![j]!;
      x += b * pole.x * wj;
      y += b * pole.y * wj;
      weight += b * wj;
    }
    ax.push(x);
    ay.push(y);
    aw.push(weight);
  }
  const out: Vec[] = [];
  for (let k = 0; k <= derivatives; k += 1) {
    if (k > du) {
      // Higher than the degree: the derivative of a polynomial piece is zero (of a rational one it is not, but a comb never asks for it).
      out.push({ x: 0, y: 0 });
      continue;
    }
    let x = ax[k]!;
    let y = ay[k]!;
    for (let i = 1; i <= k; i += 1) {
      const c = binomial(k, i) * aw[i]!;
      x -= c * out[k - i]!.x;
      y -= c * out[k - i]!.y;
    }
    out.push({ x: x / aw[0]!, y: y / aw[0]! });
  }
  return out;
}

function binomial(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i += 1) r = (r * (n - k + i)) / i;
  return r;
}

// ---------------------------------------------------------------------------------------------------- the banded system

/** One equation of the system: coefficients for the columns lo, lo + 1 ... and the right hand side for x and y. */
interface Row {
  lo: number;
  a: number[];
  bx: number;
  by: number;
}

/** target -= factor * pivot, over the columns both use (the window of the target grows when the pivot reaches further). */
function subtract(target: Row, factor: number, pivot: Row): void {
  const first = Math.min(target.lo, pivot.lo);
  const last = Math.max(target.lo + target.a.length, pivot.lo + pivot.a.length);
  if (first < target.lo || last > target.lo + target.a.length) {
    const wide = new Array<number>(last - first).fill(0);
    target.a.forEach((v, i) => (wide[target.lo - first + i] = v));
    target.a = wide;
    target.lo = first;
  }
  pivot.a.forEach((v, i) => (target.a[pivot.lo - target.lo + i]! -= factor * v));
  target.bx -= factor * pivot.bx;
  target.by -= factor * pivot.by;
}

const coefficient = (row: Row, column: number): number => (column >= row.lo && column < row.lo + row.a.length ? row.a[column - row.lo]! : 0);

/** Solves the square system by Gaussian elimination with partial pivoting over the windows of non-zero coefficients; throws RangeError when singular. */
function solveBanded(rows: Row[]): Vec[] {
  const n = rows.length;
  for (let k = 0; k < n; k += 1) {
    let best = k;
    for (let r = k + 1; r < n; r += 1) if (Math.abs(coefficient(rows[r]!, k)) > Math.abs(coefficient(rows[best]!, k))) best = r;
    const pivot = rows[best]!;
    const scale = Math.max(1, ...pivot.a.map(Math.abs));
    if (!(Math.abs(coefficient(pivot, k)) > 1e-12 * scale)) throw new RangeError("The fit points do not determine a spline (the system is singular).");
    [rows[k], rows[best]] = [rows[best]!, rows[k]!];
    for (let r = k + 1; r < n; r += 1) {
      const row = rows[r]!;
      const c = coefficient(row, k);
      if (c === 0) continue;
      subtract(row, c / coefficient(pivot, k), pivot);
      row.a[k - row.lo] = 0;
    }
  }
  const x: Vec[] = new Array<Vec>(n);
  for (let k = n - 1; k >= 0; k -= 1) {
    const row = rows[k]!;
    let sx = row.bx;
    let sy = row.by;
    for (let j = k + 1; j < row.lo + row.a.length; j += 1) {
      const c = coefficient(row, j);
      if (c === 0) continue;
      sx -= c * x[j]!.x;
      sy -= c * x[j]!.y;
    }
    const d = coefficient(row, k);
    x[k] = { x: sx / d, y: sy / d };
  }
  return x;
}

/** The held neighbour poles of the ends that are free: the pole next to the start and the one before the end, where they are now. */
export interface FreeEnds {
  start?: Vec;
  end?: Vec;
}

/**
 * The poles of the clamped cubic through `points` at `knots` (by default the chord lengths) with natural ends: the point at every knot, the
 * second derivative zero at both ends. m points give m + 2 poles; the first and the last pole are the first and the last point. An end
 * named in `free` has no natural condition: its pole next to the end is `free.start` / `free.end` instead. Throws RangeError when the
 * points are not usable (fewer than 2, two equal neighbours, knots not increasing).
 */
export function interpolateNatural(points: readonly Vec[], knots: readonly number[] = chordKnots(points), free: FreeEnds = {}): Vec[] {
  const m = points.length;
  if (m < 2) throw new RangeError("A fit point spline needs at least two fit points.");
  if (knots.length !== m) throw new RangeError(`A fit point spline with ${m} fit points has ${m} knots, not ${knots.length}.`);
  for (let i = 1; i < m; i += 1) if (!(knots[i]! > knots[i - 1]!)) throw new RangeError("The knots of a spline must increase strictly.");
  const U = expandKnots(knots, fitMults(m));
  const count = fitPoleCount(m);
  const rows: Row[] = [];
  const end = (span: number, u: number, held: Vec | undefined, heldPole: number): Row => {
    if (held) return { lo: heldPole, a: [1], bx: held.x, by: held.y };
    const b = basisDerivatives(span, u, FIT_DEGREE, U, 2)[2]!;
    return { lo: span - FIT_DEGREE, a: b, bx: 0, by: 0 };
  };
  rows.push(end(FIT_DEGREE, knots[0]!, free.start, 1));
  for (let i = 0; i < m; i += 1) {
    const span = findSpan(FIT_DEGREE, count, knots[i]!, U);
    const b = basisDerivatives(span, knots[i]!, FIT_DEGREE, U, 0)[0]!;
    rows.push({ lo: span - FIT_DEGREE, a: b, bx: points[i]!.x, by: points[i]!.y });
  }
  rows.push(end(count - 1, knots[m - 1]!, free.end, count - 2));
  return solveBanded(rows);
}

/**
 * The poles of the closed cubic through `points` at `knots` (by default the chord lengths round and back to the first point): as many poles as
 * points, the direction and the bending continuous at every point, the first one included. Pole i + 1 is the one that pulls the curve most at
 * point i. Throws RangeError when the points are not usable (fewer than 3, two equal neighbours, knots not increasing).
 */
export function interpolateClosed(points: readonly Vec[], knots: readonly number[] = closedKnots(points)): Vec[] {
  const m = points.length;
  if (m < MIN_CLOSED_POINTS) throw new RangeError("A closed spline needs at least three points.");
  if (knots.length !== m + 1) throw new RangeError(`A closed spline with ${m} fit points has ${m + 1} knots, not ${knots.length}.`);
  for (let i = 1; i <= m; i += 1) if (!(knots[i]! > knots[i - 1]!)) throw new RangeError("The knots of a spline must increase strictly.");
  const { U, pole } = unrollClosed({ degree: FIT_DEGREE, knots, mults: closedMults(m) }, m);
  const rows = points.map((at, i): Row => {
    const span = findSpan(FIT_DEGREE, pole.length, knots[i]!, U);
    const a = new Array<number>(m).fill(0);
    basisDerivatives(span, knots[i]!, FIT_DEGREE, U, 0)[0]!.forEach((b, j) => (a[pole[span - FIT_DEGREE + j]!]! += b));
    return { lo: 0, a, bx: at.x, by: at.y };
  });
  return solveBanded(rows);
}

/** How far a spline is from passing through its fit points at their knots: the largest distance in mm. */
export function fitResidual(spline: SplineData, fit: readonly { point: Vec; knot: number }[]): number {
  let worst = 0;
  for (const f of fit) {
    const at = evaluateSpline(spline, spline.knots[f.knot]!, 0)[0]!;
    worst = Math.max(worst, Math.hypot(at.x - f.point.x, at.y - f.point.y));
  }
  return worst;
}
