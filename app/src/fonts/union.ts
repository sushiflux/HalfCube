// The outline of the area that closed outlines fill by the nonzero rule, as curves: what a font renderer shows of a glyph.
//
// The variable fonts of the program (Geist, Geist Mono) build many letters from outlines that overlap or cross themselves: the stem and
// the foot of an "L" share a small triangle, the crossbar of a "t" lies across its stem, the strokes of a "+" are two rectangles. A font
// renderer fills them by the nonzero rule, so the overlaps never show; a sketch draws every outline as a curve, so it would show them as
// lines inside the letter. This file computes the boundary of the filled area instead:
//
//   1. every segment is cut where it meets another one (crossings, a corner lying on another segment, overlapping straight segments);
//   2. a piece is kept when the filled area lies on exactly one of its sides (winding numbers of the original outlines just left and
//      right of its middle), and turned so the filled area lies on its right, the direction of TrueType outlines;
//   3. the kept pieces are chained into closed outlines; pieces of one segment that stay neighbours are joined again.
//
// The pieces are exact parts of the original segments (de Casteljau), so a line stays a line and a quadratic or cubic Bezier segment stays
// one of the same degree; nothing becomes a polyline. Outlines that nothing touches come out unchanged: same start, same segments, same
// direction. When the computation cannot close its outlines (numbers it cannot resolve), it returns the outlines as they came in, which
// the engine still merges by its own nonzero rule for the regions (protocol, Region).
//
// Pure functions on plain numbers, in the code format of TextContour.path: 0 x y start, 1 x y line, 2 cx cy x y quadratic, 3 c1x c1y c2x
// c2y x y cubic.

type Pt = readonly [number, number];

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** One segment of an input outline: its control points (2 a line, 3 a quadratic, 4 a cubic). */
interface Segment {
  pts: Pt[];
  box: Box;
  contour: number;
  index: number;
  /** Index in the flat list of all segments. */
  id: number;
}

interface Contour {
  segments: Segment[];
  box: Box;
  /** Index in the list of outlines read. */
  index: number;
}

/** A place where a segment is cut: its parameter and the point both segments that meet there share. */
interface Cut {
  t: number;
  p: Pt;
}

/** A piece of a segment between two cuts. */
interface Piece {
  pts: Pt[];
  seg: Segment;
  t0: number;
  t1: number;
  /** The vertices at its two ends (after it is turned, start and end of the turned piece). */
  from: number;
  to: number;
  reversed: boolean;
}

const SIZE: Readonly<Record<number, number>> = { 0: 2, 1: 2, 2: 4, 3: 6 };

/** Parameters closer than this to 0 or 1 are the end of a segment. */
const PARAM_EPS = 1e-9;

// ------------------------------------------------------------------------------------------------ small geometry

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
const crs = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
const len = (a: Pt): number => Math.hypot(a[0], a[1]);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const same = (a: Pt, b: Pt): boolean => a[0] === b[0] && a[1] === b[1];

function boxOf(pts: readonly Pt[]): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of pts) {
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (y < b.minY) b.minY = y;
    if (y > b.maxY) b.maxY = y;
  }
  return b;
}

const overlap = (a: Box, b: Box, tol: number): boolean =>
  a.minX <= b.maxX + tol && b.minX <= a.maxX + tol && a.minY <= b.maxY + tol && b.minY <= a.maxY + tol;

/** The point of a Bezier segment at t (de Casteljau). */
function at(pts: readonly Pt[], t: number): Pt {
  if (pts.length === 2) return lerp(pts[0]!, pts[1]!, t);
  let q: Pt[] = [...pts];
  while (q.length > 1) {
    const next: Pt[] = [];
    for (let i = 0; i + 1 < q.length; i++) next.push(lerp(q[i]!, q[i + 1]!, t));
    q = next;
  }
  return q[0]!;
}

/** The derivative of a Bezier segment at t. */
function derivative(pts: readonly Pt[], t: number): Pt {
  const n = pts.length - 1;
  const d: Pt[] = [];
  for (let i = 0; i < n; i++) d.push(mul(sub(pts[i + 1]!, pts[i]!), n));
  return d.length === 1 ? d[0]! : at(d, t);
}

/** The direction a segment leaves its start (or arrives at its end): the first control point that differs from that end. */
function endTangent(pts: readonly Pt[], atEnd: boolean): Pt {
  const n = pts.length - 1;
  if (atEnd) {
    for (let i = n - 1; i >= 0; i--) if (!same(pts[i]!, pts[n]!)) return sub(pts[n]!, pts[i]!);
  } else {
    for (let i = 1; i <= n; i++) if (!same(pts[i]!, pts[0]!)) return sub(pts[i]!, pts[0]!);
  }
  return [0, 0];
}

/** The part of a Bezier segment from t0 to t1 (t0 < t1): a Bezier segment of the same degree. */
function part(pts: readonly Pt[], t0: number, t1: number): Pt[] {
  const left = (q: readonly Pt[], t: number): Pt[] => {
    // The control points of the part from 0 to t.
    const out: Pt[] = [q[0]!];
    let row: Pt[] = [...q];
    while (row.length > 1) {
      const next: Pt[] = [];
      for (let i = 0; i + 1 < row.length; i++) next.push(lerp(row[i]!, row[i + 1]!, t));
      out.push(next[0]!);
      row = next;
    }
    return out;
  };
  const right = (q: readonly Pt[], t: number): Pt[] => left([...q].reverse(), 1 - t).reverse();
  const upper = t1 >= 1 ? [...pts] : left(pts, t1);
  return t0 <= 0 ? upper : right(upper, t0 / t1);
}

/** The length of the control polygon: never shorter than the segment. */
function hullLength(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) s += len(sub(pts[i + 1]!, pts[i]!));
  return s;
}

/** How far the inner control points lie from the chord: 0 for a straight segment. */
function flatness(pts: readonly Pt[]): number {
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const d = sub(b, a);
  const l = len(d);
  let f = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const v = sub(pts[i]!, a);
    f = Math.max(f, l > 0 ? Math.abs(crs(d, v)) / l : len(v));
  }
  return f;
}

// ------------------------------------------------------------------------------------------------ roots

/** The real roots of c0 + c1 t + c2 t^2 (+ c3 t^3) in [lo, hi], each found by bisection on an interval where the polynomial is monotone. */
function roots(c: readonly number[], lo: number, hi: number): number[] {
  const f = (t: number) => {
    let v = 0;
    for (let i = c.length - 1; i >= 0; i--) v = v * t + c[i]!;
    return v;
  };
  // The places where the derivative is zero split [lo, hi] into monotone intervals.
  const d = c.slice(1).map((v, i) => v * (i + 1));
  const breaks = [lo];
  for (const r of quadraticRoots(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0)) if (r > lo && r < hi) breaks.push(r);
  breaks.push(hi);
  breaks.sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i + 1 < breaks.length; i++) {
    let a = breaks[i]!;
    let b = breaks[i + 1]!;
    let fa = f(a);
    const fb = f(b);
    if (fa === 0) {
      out.push(a);
      continue;
    }
    if (i + 2 === breaks.length && fb === 0) {
      out.push(b);
      continue;
    }
    if (Math.sign(fa) === Math.sign(fb)) continue;
    for (let k = 0; k < 80 && b - a > 0; k++) {
      const m = 0.5 * (a + b);
      if (m <= a || m >= b) break;
      const fm = f(m);
      if (fm === 0) {
        a = b = m;
        break;
      }
      if (Math.sign(fm) === Math.sign(fa)) {
        a = m;
        fa = fm;
      } else {
        b = m;
      }
    }
    out.push(0.5 * (a + b));
  }
  return out;
}

/** The real roots of c0 + c1 t + c2 t^2 (any of them may be zero). */
function quadraticRoots(c0: number, c1: number, c2: number): number[] {
  const scale = Math.max(Math.abs(c0), Math.abs(c1), Math.abs(c2));
  if (scale === 0) return [];
  if (Math.abs(c2) <= 1e-14 * scale) return Math.abs(c1) <= 1e-14 * scale ? [] : [-c0 / c1];
  const disc = c1 * c1 - 4 * c2 * c0;
  if (disc < 0) return [];
  const q = -0.5 * (c1 + Math.sign(c1 || 1) * Math.sqrt(disc));
  const out = [q / c2];
  if (q !== 0) out.push(c0 / q);
  return out;
}

/** The power-basis coefficients of a Bezier function of one variable (values at its control points). */
function powerBasis(b: readonly number[]): number[] {
  if (b.length === 2) return [b[0]!, b[1]! - b[0]!];
  if (b.length === 3) return [b[0]!, 2 * (b[1]! - b[0]!), b[0]! - 2 * b[1]! + b[2]!];
  return [b[0]!, 3 * (b[1]! - b[0]!), 3 * (b[0]! - 2 * b[1]! + b[2]!), -b[0]! + 3 * b[1]! - 3 * b[2]! + b[3]!];
}

// ------------------------------------------------------------------------------------------------ meeting places of two segments

interface Hit {
  s: number;
  t: number;
}

/** The parameter on `pts` closest to `p`, and its distance (a line exactly; a curve by sampling and Newton steps). */
function project(pts: readonly Pt[], p: Pt): { t: number; d: number } {
  if (pts.length === 2) {
    const d = sub(pts[1]!, pts[0]!);
    const l2 = dot(d, d);
    const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, pts[0]!), d) / l2)) : 0;
    return { t, d: len(sub(at(pts, t), p)) };
  }
  let best = 0;
  let bestD = Infinity;
  const N = 32;
  for (let i = 0; i <= N; i++) {
    const d = len(sub(at(pts, i / N), p));
    if (d < bestD) {
      bestD = d;
      best = i / N;
    }
  }
  let t = best;
  for (let k = 0; k < 30; k++) {
    // Newton on (C(t) - p) . C'(t) = 0.
    const c = sub(at(pts, t), p);
    const d1 = derivative(pts, t);
    const d2 = pts.length === 3 ? mul(add(sub(pts[0]!, mul(pts[1]!, 2)), pts[2]!), 2) : secondDerivative(pts, t);
    const g = dot(c, d1);
    const h = dot(d1, d1) + dot(c, d2);
    if (!(Math.abs(h) > 0)) break;
    const next = Math.min(1, Math.max(0, t - g / h));
    if (Math.abs(next - t) < 1e-15) {
      t = next;
      break;
    }
    t = next;
  }
  return { t, d: len(sub(at(pts, t), p)) };
}

function secondDerivative(pts: readonly Pt[], t: number): Pt {
  // Cubic only (lines and quadratics are handled by the caller).
  const a = add(sub(pts[2]!, mul(pts[1]!, 2)), pts[0]!);
  const b = add(sub(pts[3]!, mul(pts[2]!, 2)), pts[1]!);
  return mul(lerp(a, b, t), 6);
}

/** Where two straight segments meet: one crossing, or the ends of either lying on the other when they run on one line. */
function lineLine(a: readonly Pt[], b: readonly Pt[], tol: number, out: Hit[]): void {
  const r = sub(a[1]!, a[0]!);
  const q = sub(b[1]!, b[0]!);
  const den = crs(r, q);
  const w = sub(b[0]!, a[0]!);
  const lr = len(r);
  const lq = len(q);
  // Parallel: they meet only when they run on one line, and then at the ends of each that lie on the other (found by projection).
  if (Math.abs(den) <= 1e-12 * lr * lq) return;
  const s = crs(w, q) / den;
  const t = crs(w, r) / den;
  const es = tol / lr;
  const et = tol / lq;
  if (s < -es || s > 1 + es || t < -et || t > 1 + et) return;
  out.push({ s: Math.min(1, Math.max(0, s)), t: Math.min(1, Math.max(0, t)) });
}

/** Where a straight segment `a` meets a curve `b`: the roots of the curve's distance from the line. */
function lineCurve(a: readonly Pt[], b: readonly Pt[], tol: number, out: Hit[]): void {
  const r = sub(a[1]!, a[0]!);
  const lr = len(r);
  const dist = b.map((p) => crs(r, sub(p, a[0]!)) / lr);
  if (dist.every((v) => Math.abs(v) <= tol)) return; // a straight curve on the line: its ends are found by projection
  const es = tol / lr;
  for (const t of roots(powerBasis(dist), 0, 1)) {
    const p = at(b, t);
    const s = dot(sub(p, a[0]!), r) / (lr * lr);
    if (s < -es || s > 1 + es) continue;
    out.push({ s: Math.min(1, Math.max(0, s)), t });
  }
}

/**
 * Where two curves meet: both are halved until the halves are flat (their boxes overlapping), the chords of the flat halves are crossed,
 * and each crossing is refined with Newton steps on the curves themselves. Two curves that lie on top of each other would give endless
 * crossings; after a bound the search stops and their meeting places are only the ends of each lying on the other (found by projection).
 */
function curveCurve(a: readonly Pt[], b: readonly Pt[], tol: number, out: Hit[]): void {
  const flat = tol * 100;
  const stack: { a: Pt[]; a0: number; a1: number; b: Pt[]; b0: number; b1: number; depth: number }[] = [{ a: [...a], a0: 0, a1: 1, b: [...b], b0: 0, b1: 1, depth: 0 }];
  const found: Hit[] = [];
  let leaves = 0;
  // Ends the two curves share (neighbours in an outline): near such a joint the halves always touch, so halving alone would go down to
  // the flat limit there. A pair of halves that both reach the joint is left out when each lies in a narrow cone from the joint and the
  // two cones are apart: the hull of each half lies in its cone, so the halves meet only at the joint itself.
  const joints: { p: Pt; aAt: 0 | 1; bAt: 0 | 1 }[] = [];
  for (const aAt of [0, 1] as const) for (const bAt of [0, 1] as const) {
    const p = aAt === 0 ? a[0]! : a[a.length - 1]!;
    if (same(p, bAt === 0 ? b[0]! : b[b.length - 1]!)) joints.push({ p, aAt, bAt });
  }
  const reaches = (at: 0 | 1, t0: number, t1: number) => (at === 0 ? t0 === 0 : t1 === 1);
  while (stack.length > 0) {
    const c = stack.pop()!;
    if (!overlap(boxOf(c.a), boxOf(c.b), tol)) continue;
    if (joints.some((j) => reaches(j.aAt, c.a0, c.a1) && reaches(j.bAt, c.b0, c.b1) && apartAt(j.p, c.a, c.b))) continue;
    const fa = flatness(c.a);
    const fb = flatness(c.b);
    if ((fa <= flat && fb <= flat) || c.depth >= 48) {
      if (++leaves > 512) return; // on top of each other
      const ca = [c.a[0]!, c.a[c.a.length - 1]!];
      const cb = [c.b[0]!, c.b[c.b.length - 1]!];
      const r = sub(ca[1]!, ca[0]!);
      const q = sub(cb[1]!, cb[0]!);
      const den = crs(r, q);
      if (den === 0) continue;
      const w = sub(cb[0]!, ca[0]!);
      const s = crs(w, q) / den;
      const t = crs(w, r) / den;
      if (s < -0.05 || s > 1.05 || t < -0.05 || t > 1.05) continue;
      found.push({ s: c.a0 + s * (c.a1 - c.a0), t: c.b0 + t * (c.b1 - c.b0) });
      continue;
    }
    const am = 0.5 * (c.a0 + c.a1);
    const bm = 0.5 * (c.b0 + c.b1);
    const splitA = fa >= fb;
    if (splitA) {
      stack.push({ ...c, a: part(c.a, 0, 0.5), a1: am, depth: c.depth + 1 });
      stack.push({ ...c, a: part(c.a, 0.5, 1), a0: am, depth: c.depth + 1 });
    } else {
      stack.push({ ...c, b: part(c.b, 0, 0.5), b1: bm, depth: c.depth + 1 });
      stack.push({ ...c, b: part(c.b, 0.5, 1), b0: bm, depth: c.depth + 1 });
    }
  }
  for (const h of found) {
    let { s, t } = h;
    for (let k = 0; k < 30; k++) {
      const f = sub(at(a, s), at(b, t));
      if (len(f) <= tol * 1e-3) break;
      const da = derivative(a, s);
      const db = derivative(b, t);
      // The Newton step solves da * ds - db * dt = -f (Cramer's rule).
      const det = -crs(da, db);
      if (det === 0) break;
      const ds = crs(f, db) / det;
      const dt = -crs(da, f) / det;
      s = Math.min(1, Math.max(0, s + ds));
      t = Math.min(1, Math.max(0, t + dt));
      if (Math.abs(ds) < 1e-16 && Math.abs(dt) < 1e-16) break;
    }
    if (len(sub(at(a, s), at(b, t))) <= tol * 10) out.push({ s, t });
  }
}

/**
 * Whether two curves that both start or end at p lie in separate cones from p: the directions from p to the control points of each
 * spread less than a right angle around their mean, and the two spreads do not reach each other.
 */
function apartAt(p: Pt, a: readonly Pt[], b: readonly Pt[]): boolean {
  const cone = (pts: readonly Pt[]): { dir: Pt; half: number } | null => {
    const dirs: Pt[] = [];
    for (const q of pts) {
      const d = sub(q, p);
      const l = len(d);
      if (l > 0) dirs.push(mul(d, 1 / l));
    }
    if (dirs.length === 0) return null;
    const sum = dirs.reduce((s, d) => add(s, d), [0, 0] as Pt);
    const l = len(sum);
    if (!(l > 1e-12)) return null;
    const dir = mul(sum, 1 / l);
    let half = 0;
    for (const d of dirs) half = Math.max(half, Math.acos(Math.min(1, Math.max(-1, dot(d, dir)))));
    return half < Math.PI / 2 ? { dir, half } : null;
  };
  const ca = cone(a);
  const cb = cone(b);
  if (!ca || !cb) return false;
  return Math.acos(Math.min(1, Math.max(-1, dot(ca.dir, cb.dir)))) > ca.half + cb.half + 1e-9;
}

// ------------------------------------------------------------------------------------------------ the winding number

/**
 * The outlines sorted into columns along x (a line of text is long and low): `near(x0, x1)` gives every outline whose box reaches from x0
 * to x1, each once, in input order, without looking at the others; so the work for a long text grows with its length, not its square.
 */
function columns(contours: readonly Contour[]): (x0: number, x1: number) => readonly Contour[] {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const c of contours) {
    minX = Math.min(minX, c.box.minX);
    maxX = Math.max(maxX, c.box.maxX);
  }
  const count = Math.max(1, Math.min(4096, Math.ceil(contours.length / 2)));
  const width = (maxX - minX) / count || 1;
  const column = (x: number) => Math.min(count - 1, Math.max(0, Math.floor((x - minX) / width)));
  const lists: Contour[][] = Array.from({ length: count }, () => []);
  for (const c of contours) for (let k = column(c.box.minX); k <= column(c.box.maxX); k++) lists[k]!.push(c);
  const order = new Map(contours.map((c, i) => [c, i]));
  return (x0, x1) => {
    const k0 = column(x0);
    const k1 = column(x1);
    if (k0 === k1) return lists[k0]!;
    const found = new Set<Contour>();
    for (let k = k0; k <= k1; k++) for (const c of lists[k]!) found.add(c);
    return [...found].sort((a, b) => order.get(a)! - order.get(b)!);
  };
}

/** The nonzero winding number of the outlines around p (p not on an outline), counted along the ray from p in +x, half-open in y. */
function winding(near: (x0: number, x1: number) => readonly Contour[], p: Pt): number {
  let w = 0;
  for (const c of near(p[0], p[0])) {
    // A closed outline winds around no point outside its box (and the ray from such a point crosses it as often each way).
    if (p[1] < c.box.minY || p[1] > c.box.maxY || p[0] < c.box.minX || p[0] > c.box.maxX) continue;
    for (const s of c.segments) {
      if (p[1] < s.box.minY || p[1] > s.box.maxY || p[0] > s.box.maxX) continue;
      w += crossingsOf(s.pts, p);
    }
  }
  return w;
}

/** The signed crossings of one segment with the ray from p in +x: the segment is cut where it turns in y, each part counts [low, high). */
function crossingsOf(pts: readonly Pt[], p: Pt): number {
  const ys = pts.map((q) => q[1]);
  const breaks = [0];
  if (pts.length > 2) {
    const c = powerBasis(ys);
    for (const r of quadraticRoots(c[1]!, 2 * (c[2] ?? 0), 3 * (c[3] ?? 0))) if (r > 0 && r < 1) breaks.push(r);
  }
  breaks.push(1);
  breaks.sort((a, b) => a - b);
  const allRight = pts.every((q) => q[0] > p[0]);
  let w = 0;
  for (let i = 0; i + 1 < breaks.length; i++) {
    const ta = breaks[i]!;
    const tb = breaks[i + 1]!;
    const ya = i === 0 ? pts[0]![1] : at(pts, ta)[1];
    const yb = i + 2 === breaks.length ? pts[pts.length - 1]![1] : at(pts, tb)[1];
    if (ya === yb) continue;
    const up = yb > ya;
    const lo = up ? ya : yb;
    const hi = up ? yb : ya;
    if (p[1] < lo || p[1] >= hi) continue;
    let x: number;
    if (allRight) {
      x = Infinity;
    } else {
      // The parameter where the part reaches p's height (monotone in y): bisection.
      let a = ta;
      let b = tb;
      for (let k = 0; k < 64; k++) {
        const m = 0.5 * (a + b);
        if ((at(pts, m)[1] < p[1]) === up) a = m;
        else b = m;
      }
      x = at(pts, 0.5 * (a + b))[0];
    }
    if (x > p[0]) w += up ? 1 : -1;
  }
  return w;
}

// ------------------------------------------------------------------------------------------------ the union

/** Reads outlines in the code format; a missing straight closing segment is added, segments without length are left out. */
function parse(paths: readonly (readonly number[])[]): Contour[] {
  const out: Contour[] = [];
  let id = 0;
  for (const path of paths) {
    if (path.length < 3 || path[0] !== 0) continue;
    const start: Pt = [path[1]!, path[2]!];
    let cur = start;
    const pts: Pt[][] = [];
    for (let i = 3; i < path.length; ) {
      const code = path[i]!;
      const n = SIZE[code];
      if (n === undefined || code === 0) break;
      const seg: Pt[] = [cur];
      for (let k = 1; k <= n; k += 2) seg.push([path[i + k]!, path[i + k + 1]!]);
      cur = seg[seg.length - 1]!;
      if (seg.some((q) => !same(q, seg[0]!))) pts.push(seg);
      i += n + 1;
    }
    if (!same(cur, start)) pts.push([cur, start]);
    if (pts.length === 0) continue;
    const contour = out.length;
    const segments = pts.map((p, index): Segment => ({ pts: p, box: boxOf(p), contour, index, id: id++ }));
    out.push({ segments, box: boxOf(segments.flatMap((s) => s.pts)), index: contour });
  }
  return out;
}

/** Writes one closed outline in the code format: its start, then every piece (the last one ends at the start). */
function write(pieces: readonly Pt[][]): number[] {
  const path = [0, pieces[0]![0]![0], pieces[0]![0]![1]];
  for (const p of pieces) {
    path.push(p.length - 1);
    for (let i = 1; i < p.length; i++) path.push(p[i]![0], p[i]![1]);
  }
  return path;
}

/**
 * The outlines of the area the given outlines fill by the nonzero rule. Each returned outline is closed by its last segment (which ends
 * exactly at its start) and has the filled area on its right; holes (the counter of an "o") are outlines of their own, running the other
 * way. Outlines nothing meets come out as they went in (with an explicit closing line when they had none). See the head of this file.
 */
export function unionOutlines(paths: readonly (readonly number[])[]): number[][] {
  const contours = parse(paths);
  if (contours.length === 0) return [];
  try {
    const result = union(contours);
    if (result) return result;
  } catch {
    // Fall through: the outlines as they came in.
  }
  return contours.map((c) => write(c.segments.map((s) => s.pts)));
}

function union(contours: readonly Contour[]): number[][] | null {
  const segments = contours.flatMap((c) => c.segments);
  let size = 1;
  for (const c of contours) size = Math.max(size, Math.abs(c.box.minX), Math.abs(c.box.maxX), Math.abs(c.box.minY), Math.abs(c.box.maxY));
  // The distance below which two points are one: far below anything a font draws, far above the rounding of the numbers.
  const tol = 1e-9 * size;

  // 1. Cuts: every pair of segments whose boxes overlap.
  const cuts: Cut[][] = segments.map(() => []);
  const meet = (a: Segment, b: Segment) => {
    const hits: Hit[] = [];
    const la = a.pts.length === 2;
    const lb = b.pts.length === 2;
    if (la && lb) lineLine(a.pts, b.pts, tol, hits);
    else if (la) lineCurve(a.pts, b.pts, tol, hits);
    else if (lb) {
      const swapped: Hit[] = [];
      lineCurve(b.pts, a.pts, tol, swapped);
      for (const h of swapped) hits.push({ s: h.t, t: h.s });
    } else curveCurve(a.pts, b.pts, tol, hits);
    // The ends of each segment lying on the other (a corner on a stem, overlapping straight segments, curves on top of each other).
    // An end that is an end of the other segment too (neighbours in an outline) or lies outside its box cannot lie inside it.
    const onOther = (end: Pt, other: Segment): boolean =>
      !same(end, other.pts[0]!) && !same(end, other.pts[other.pts.length - 1]!) && overlap({ minX: end[0], maxX: end[0], minY: end[1], maxY: end[1] }, other.box, tol);
    for (const [end, t] of [[a.pts[0]!, 0], [a.pts[a.pts.length - 1]!, 1]] as const) {
      if (!onOther(end, b)) continue;
      const pr = project(b.pts, end);
      if (pr.d <= tol) hits.push({ s: t, t: pr.t });
    }
    for (const [end, t] of [[b.pts[0]!, 0], [b.pts[b.pts.length - 1]!, 1]] as const) {
      if (!onOther(end, a)) continue;
      const pr = project(a.pts, end);
      if (pr.d <= tol) hits.push({ s: pr.t, t });
    }
    for (const h of hits) {
      const endA = h.s <= PARAM_EPS || h.s >= 1 - PARAM_EPS;
      const endB = h.t <= PARAM_EPS || h.t >= 1 - PARAM_EPS;
      if (endA && endB) continue; // two corners on one place: nothing to cut
      const p: Pt = endA ? (h.s < 0.5 ? a.pts[0]! : a.pts[a.pts.length - 1]!) : endB ? (h.t < 0.5 ? b.pts[0]! : b.pts[b.pts.length - 1]!) : lerp(at(a.pts, h.s), at(b.pts, h.t), 0.5);
      if (!endA) cuts[a.id]!.push({ t: h.s, p });
      if (!endB) cuts[b.id]!.push({ t: h.t, p });
    }
  };
  const near = columns(contours);
  for (const ci of contours) {
    for (const cj of near(ci.box.minX - tol, ci.box.maxX + tol)) {
      if (cj.index < ci.index || !overlap(ci.box, cj.box, tol)) continue;
      for (let a = 0; a < ci.segments.length; a++) {
        for (let b = ci === cj ? a + 1 : 0; b < cj.segments.length; b++) {
          const sa = ci.segments[a]!;
          const sb = cj.segments[b]!;
          if (overlap(sa.box, sb.box, tol)) meet(sa, sb);
        }
      }
    }
  }

  // 2. Vertices: points closer than tol are one vertex (a grid of cells at least tol wide, the neighbouring cells searched too; the
  // cells are wide enough for a whole number key).
  const vertices: Pt[] = [];
  const original: boolean[] = [];
  const grid = new Map<number, number[]>();
  const cell = size * 1e-6;
  const ROW = 4e6;
  const vertex = (p: Pt, isOriginal: boolean): number => {
    const gx = Math.floor(p[0] / cell);
    const gy = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const v of grid.get((gx + dx) * ROW + gy + dy) ?? []) {
          if (len(sub(vertices[v]!, p)) <= tol) {
            if (isOriginal) original[v] = true;
            return v;
          }
        }
      }
    }
    const v = vertices.length;
    vertices.push(p);
    original.push(isOriginal);
    const key = gx * ROW + gy;
    const list = grid.get(key);
    if (list) list.push(v);
    else grid.set(key, [v]);
    return v;
  };
  // The corners of the outlines first, so a vertex at a corner keeps the corner's exact point.
  for (const s of segments) {
    vertex(s.pts[0]!, true);
    vertex(s.pts[s.pts.length - 1]!, true);
  }

  // 3. Pieces between the cuts.
  const pieces: Piece[] = [];
  for (const s of segments) {
    const list = cuts[s.id]!.sort((x, y) => x.t - y.t);
    const ts: Cut[] = [{ t: 0, p: s.pts[0]! }];
    for (const c of list) {
      const last = ts[ts.length - 1]!;
      if (c.t - last.t <= PARAM_EPS || len(sub(c.p, last.p)) <= tol) continue;
      ts.push(c);
    }
    const end = s.pts[s.pts.length - 1]!;
    while (ts.length > 1 && (1 - ts[ts.length - 1]!.t <= PARAM_EPS || len(sub(ts[ts.length - 1]!.p, end)) <= tol)) ts.pop();
    ts.push({ t: 1, p: end });
    for (let k = 0; k + 1 < ts.length; k++) {
      const c0 = ts[k]!;
      const c1 = ts[k + 1]!;
      const from = vertex(c0.p, false);
      const to = vertex(c1.p, false);
      const pts = part(s.pts, c0.t, c1.t);
      pts[0] = vertices[from]!;
      pts[pts.length - 1] = vertices[to]!;
      if (from === to && hullLength(pts) <= tol * 10) continue;
      pieces.push({ pts, seg: s, t0: c0.t, t1: c1.t, from, to, reversed: false });
    }
  }

  // 4. Keep the pieces with the filled area on exactly one side, turned so it lies on their right.
  const kept: Piece[] = [];
  for (const piece of pieces) {
    let t = 0.5;
    let d = derivative(piece.pts, t);
    if (len(d) === 0) {
      t = 0.37;
      d = derivative(piece.pts, t);
    }
    const ld = len(d);
    if (ld === 0) continue;
    const m = at(piece.pts, t);
    const n: Pt = [-d[1] / ld, d[0] / ld];
    const eps = Math.min(Math.max(0.01 * hullLength(piece.pts), tol * 100), size * 1e-6);
    const left = winding(near, add(m, mul(n, eps))) !== 0;
    const right = winding(near, sub(m, mul(n, eps))) !== 0;
    if (left === right) continue;
    if (left) {
      piece.pts.reverse();
      [piece.from, piece.to] = [piece.to, piece.from];
      piece.reversed = true;
    }
    kept.push(piece);
  }

  // Pieces on top of each other (two outlines sharing an edge in the same direction) count once.
  const unique: Piece[] = [];
  const byEnds = new Map<string, Piece[]>();
  for (const piece of kept) {
    const key = `${piece.from}:${piece.to}`;
    const others = byEnds.get(key) ?? [];
    const mid = at(piece.pts, 0.5);
    if (others.some((o) => project(o.pts, mid).d <= tol * 100)) continue;
    others.push(piece);
    byEnds.set(key, others);
    unique.push(piece);
  }

  // 5. Chains: from each vertex the pieces leaving it; where several leave one vertex, the one turning furthest right (touching
  // outlines stay apart).
  const order = (p: Piece) => [p.seg.contour, p.seg.index, Math.min(p.t0, p.t1)] as const;
  const before = (x: Piece, y: Piece) => {
    const a = order(x);
    const b = order(y);
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  };
  unique.sort(before);
  const leaving = new Map<number, Piece[]>();
  for (const p of unique) {
    const list = leaving.get(p.from);
    if (list) list.push(p);
    else leaving.set(p.from, [p]);
  }
  const used = new Set<Piece>();
  const loops: Piece[][] = [];
  for (const first of unique) {
    if (used.has(first)) continue;
    const loop = [first];
    used.add(first);
    let current = first;
    while (current.to !== first.from) {
      const options = (leaving.get(current.to) ?? []).filter((p) => !used.has(p));
      if (options.length === 0) return null;
      const arriving = endTangent(current.pts, true);
      let best = options[0]!;
      let bestTurn = Infinity;
      for (const o of options) {
        const leave = endTangent(o.pts, false);
        const turn = Math.atan2(crs(arriving, leave), dot(arriving, leave));
        if (turn < bestTurn - 1e-12) {
          bestTurn = turn;
          best = o;
        }
      }
      loop.push(best);
      used.add(best);
      current = best;
      if (loop.length > unique.length) return null;
    }
    loops.push(loop);
  }

  // 6. Join neighbouring pieces of one segment again, and straight pieces that continue each other across a cut; start every outline
  // at its piece that comes first in the input, so an outline nothing met keeps its start.
  const out: { key: Piece; path: number[] }[] = [];
  for (const loop of loops) {
    const joined = join(loop, original);
    if (joined.length === 0) continue;
    let start = 0;
    for (let i = 1; i < joined.length; i++) if (before(joined[i]!, joined[start]!) < 0) start = i;
    const rotated = [...joined.slice(start), ...joined.slice(0, start)];
    if (Math.abs(loopArea(rotated.map((p) => p.pts))) <= tol * tol * 1e6) continue;
    out.push({ key: rotated[0]!, path: write(rotated.map((p) => p.pts)) });
  }
  out.sort((x, y) => before(x.key, y.key));
  return out.map((o) => o.path);
}

/** Joins neighbours in a closed chain: two pieces of one segment that meet where it was cut, two lines on one line meeting at a cut. */
function join(loop: readonly Piece[], original: readonly boolean[]): Piece[] {
  // A piece made of two straight pieces of different segments is no part of one segment any more.
  const mixed = new Set<Piece>();
  const canJoin = (p: Piece, q: Piece): Piece | null => {
    if (p.seg === q.seg && p.reversed === q.reversed && !mixed.has(p) && !mixed.has(q) && (p.reversed ? p.t0 === q.t1 : p.t1 === q.t0)) {
      const t0 = Math.min(p.t0, q.t0);
      const t1 = Math.max(p.t1, q.t1);
      const pts = part(p.seg.pts, t0, t1);
      if (p.reversed) pts.reverse();
      pts[0] = p.pts[0]!;
      pts[pts.length - 1] = q.pts[q.pts.length - 1]!;
      return { ...p, pts, t0, t1, to: q.to };
    }
    // Two straight pieces running on in one direction across a cut (never across a corner of the input outlines).
    if (!original[p.to] && p.pts.length === 2 && q.pts.length === 2) {
      const a = sub(p.pts[1]!, p.pts[0]!);
      const b = sub(q.pts[1]!, q.pts[0]!);
      if (Math.abs(crs(a, b)) <= 1e-10 * len(a) * len(b) && dot(a, b) > 0) {
        const merged: Piece = { ...p, pts: [p.pts[0]!, q.pts[1]!], to: q.to };
        mixed.add(merged);
        return merged;
      }
    }
    return null;
  };
  const list = [...loop];
  let changed = true;
  while (changed && list.length > 1) {
    changed = false;
    for (let i = 0; i < list.length && list.length > 1; i++) {
      const j = (i + 1) % list.length;
      const merged = canJoin(list[i]!, list[j]!);
      if (!merged) continue;
      list[i] = merged;
      list.splice(j, 1);
      if (j < i) i--;
      changed = true;
    }
  }
  return list;
}

/** The signed area of a closed chain of Bezier pieces (positive counter-clockwise), by Green's theorem with Gauss points. */
function loopArea(pieces: readonly Pt[][]): number {
  const g = [-0.9061798459386640, -0.5384693101056831, 0, 0.5384693101056831, 0.9061798459386640];
  const w = [0.2369268850561891, 0.4786286704993665, 0.5688888888888889, 0.4786286704993665, 0.2369268850561891];
  let s = 0;
  for (const p of pieces) {
    for (let i = 0; i < g.length; i++) {
      const t = 0.5 + 0.5 * g[i]!;
      s += 0.5 * w[i]! * crs(at(p, t), derivative(p, t));
    }
  }
  return 0.5 * s;
}
