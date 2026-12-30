// A spline of a scene as cubic Bezier pieces, the only curved thing PDF knows. A polynomial spline up to degree 3 comes out exactly. A rational one, or one of a
// higher degree, is cut until no piece is further than TOLERANCE_MM from the curve.
import type { SplineCurve } from "../curves.ts";
import { PdfError } from "./syntax.ts";

/** How far a written curve may lie from the true one, in mm of paper. */
export const TOLERANCE_MM = 0.001;
/** The check looks at points between the ends only, so it is held to half of the tolerance. */
const CHECKED_MM = TOLERANCE_MM / 2;
const CHECKS = 16;
const MAX_HALVINGS = 16;
/** More than the engine ever answers with; a larger one is a mistake and would only take time. */
const MAX_DEGREE = 25;

/** A control point in homogeneous coordinates: x and y already multiplied by the weight. */
type Pole = readonly [x: number, y: number, w: number];

/** One cubic: the start, two control points and the end. */
export type Cubic = readonly [x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number];

const bad = (what: string): PdfError => new PdfError("badScene", `A spline of the sheet is broken: ${what}.`);

/** The rational Bezier pieces of the spline, each with degree + 1 homogeneous poles. */
export function bezierPieces(spline: SplineCurve): Pole[][] {
  const { degree: p, periodic, poles, weights, knots, multiplicities: mults } = spline;
  if (!Number.isInteger(p) || p < 1 || p > MAX_DEGREE) throw bad(`degree ${p}`);
  if (poles.length < 2 || weights.length !== poles.length || knots.length < 2 || mults.length !== knots.length) throw bad("its lists do not fit together");
  if (!weights.every((w) => Number.isFinite(w) && w > 0)) throw bad("a weight is not positive");
  if (!knots.every((k, i) => Number.isFinite(k) && (i === 0 || k > knots[i - 1]!))) throw bad("its knots do not rise");
  if (!mults.every((m) => Number.isInteger(m) && m >= 1 && m <= p + 1)) throw bad("a multiplicity is out of range");

  const homogeneous = poles.map((pole, i): Pole => [pole.x * weights[i]!, pole.y * weights[i]!, weights[i]!]);
  let flat: number[];
  let control: Pole[];
  if (!periodic) {
    flat = knots.flatMap((k, i) => Array<number>(mults[i]!).fill(k));
    if (flat.length !== poles.length + p + 1) throw bad("the number of knots does not fit the poles");
    control = homogeneous;
  } else {
    // A periodic spline (as the kernel stores it): the poles of one period, the knots of one period with the first repeated at the end. Unrolled here into an
    // ordinary spline that runs over the same parameter range.
    const first = mults[0]!;
    const n = poles.length;
    const one = knots.slice(0, -1).flatMap((k, i) => Array<number>(mults[i]!).fill(k));
    if (one.length !== n || mults[mults.length - 1] !== first || first > p) throw bad("the periodic knots do not fit the poles");
    const period = knots[knots.length - 1]! - knots[0]!;
    const before = p + 1 - first;
    flat = Array.from({ length: n + 2 * p + 2 - first }, (_, i) => {
      const at = i - before;
      const turns = Math.floor(at / n);
      return one[at - turns * n]! + turns * period;
    });
    control = Array.from({ length: n + p + 1 - first }, (_, i) => homogeneous[i % n]!);
  }

  const pieces: Pole[][] = [];
  for (let k = p; k < control.length; k++) {
    const a = flat[k]!;
    const b = flat[k + 1]!;
    if (!(b > a)) continue;
    // The Bezier point j of a span is the blossom of the spline at p - j times its start and j times its end.
    const piece: Pole[] = [];
    for (let j = 0; j <= p; j++) {
      const d = control.slice(k - p, k + 1);
      for (let r = 1; r <= p; r++) {
        const u = r <= p - j ? a : b;
        for (let i = p; i >= r; i--) {
          const from = flat[k - p + i]!;
          const span = flat[k + i - r + 1]! - from;
          const t = span === 0 ? 0 : (u - from) / span;
          const [x0, y0, w0] = d[i - 1]!;
          const [x1, y1, w1] = d[i]!;
          d[i] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w0 + (w1 - w0) * t];
        }
      }
      piece.push(d[p]!);
    }
    pieces.push(piece);
  }
  if (pieces.length === 0) throw bad("it has no span");
  return pieces;
}

/** The point of a rational Bezier piece at t. */
function pointAt(piece: readonly Pole[], t: number): [number, number] {
  const d = piece.slice();
  for (let r = d.length - 1; r > 0; r--)
    for (let i = 0; i < r; i++) {
      const [x0, y0, w0] = d[i]!;
      const [x1, y1, w1] = d[i + 1]!;
      d[i] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w0 + (w1 - w0) * t];
    }
  const [x, y, w] = d[0]!;
  return [x / w, y / w];
}

function halves(piece: readonly Pole[]): [Pole[], Pole[]] {
  const left: Pole[] = [];
  const right: Pole[] = [];
  let row = piece.slice();
  for (;;) {
    left.push(row[0]!);
    right.push(row[row.length - 1]!);
    if (row.length === 1) break;
    row = row.slice(1).map((b, i): Pole => [(row[i]![0] + b[0]) / 2, (row[i]![1] + b[1]) / 2, (row[i]![2] + b[2]) / 2]);
  }
  return [left, right.reverse()];
}

/** The cubic that leaves and arrives like the piece does. */
function hermite(piece: readonly Pole[]): Cubic {
  const p = piece.length - 1;
  const at = (i: number): [number, number] => [piece[i]![0] / piece[i]![2], piece[i]![1] / piece[i]![2]];
  const [ax, ay] = at(0);
  const [bx, by] = at(p);
  const [sx, sy] = at(1);
  const [ex, ey] = at(p - 1);
  const out = (p * piece[1]![2]) / piece[0]![2] / 3;
  const into = (p * piece[p - 1]![2]) / piece[p]![2] / 3;
  return [ax, ay, ax + (sx - ax) * out, ay + (sy - ay) * out, bx - (bx - ex) * into, by - (by - ey) * into, bx, by];
}

function cubicAt(c: Cubic, t: number): [number, number] {
  const s = 1 - t;
  const a = s * s * s;
  const b = 3 * s * s * t;
  const d = 3 * s * t * t;
  const e = t * t * t;
  return [a * c[0] + b * c[2] + d * c[4] + e * c[6], a * c[1] + b * c[3] + d * c[5] + e * c[7]];
}

/** The pieces of a polynomial of degree 1 to 3, raised to degree 3. */
function raised(piece: readonly Pole[]): Cubic {
  const q = piece.map(([x, y, w]): [number, number] => [x / w, y / w]);
  const mix = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [a, b, c, d] =
    q.length === 4 ? (q as [[number, number], [number, number], [number, number], [number, number]]) : q.length === 3 ? [q[0]!, mix(q[0]!, q[1]!, 2 / 3), mix(q[2]!, q[1]!, 2 / 3), q[2]!] : [q[0]!, mix(q[0]!, q[1]!, 1 / 3), mix(q[0]!, q[1]!, 2 / 3), q[1]!];
  return [a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]];
}

function approximate(piece: readonly Pole[], depth: number, out: Cubic[]): void {
  const cubic = hermite(piece);
  let near = true;
  for (let i = 1; i < CHECKS && near; i++) {
    const [x, y] = pointAt(piece, i / CHECKS);
    const [u, v] = cubicAt(cubic, i / CHECKS);
    near = Math.hypot(x - u, y - v) <= CHECKED_MM;
  }
  if (near || depth >= MAX_HALVINGS) {
    out.push(cubic);
    return;
  }
  for (const half of halves(piece)) approximate(half, depth + 1, out);
}

/** The spline as cubics, each starting where the one before ends. */
export function splineCubics(spline: SplineCurve): Cubic[] {
  const out: Cubic[] = [];
  for (const piece of bezierPieces(spline)) {
    const w = piece[0]![2];
    if (piece.length <= 4 && piece.every((pole) => Math.abs(pole[2] - w) <= 1e-12 * w)) out.push(raised(piece));
    else approximate(piece, 0, out);
  }
  return out;
}
