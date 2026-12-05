// The circles that touch two or three curves (lines, circles and arcs): the start positions of the tangent circle shapes. Worked out
// here, in closed form, and not asked of the engine: for these curves it is the problem of Apollonius, small enough to solve directly,
// and the answer is needed while the pointer moves (a round trip per mouse move would be far too slow). The solver then holds the circle
// with ordinary tangent constraints; the numbers here only say where it starts.
//
// The method. A circle (centre x, y and radius r) touches
//   - a line with the unit normal n and offset d (n . p = d) when  n . (x, y) - d = s r,  s = +1 or -1 (the side it lies on),
//   - a circle (centre m, radius rho) when  |(x, y) - m|^2 = (r + s rho)^2,  s = +1 (outside) or -1 (inside either way round).
// Every choice of the signs makes a system in (x, y, r). Subtracting one circle equation from another cancels the squares, so each
// further target is a linear equation, and only the first circle stays quadratic: two linear equations and one quadratic give a line in
// (x, y, r) cut by a quadric (at most two points), three linear ones give one point. A given radius is one more linear equation
// (r = r0). All sign choices are tried, every real answer with r > 0 is kept and checked against the targets again, and the touch
// points are worked out for each. An arc is its circle, kept only where the touch point lies on the arc; a line is the whole line.
import type { Vec2 } from "../document/types.ts";

export type P = readonly [number, number];

/** A curve a circle can touch. Arcs run counter-clockwise from `from` to `to` (radians). */
export type TangentTarget =
  | { kind: "line"; a: P; b: P }
  | { kind: "circle"; center: P; radius: number }
  | { kind: "arc"; center: P; radius: number; from: number; to: number };

/** A circle that touches every target, with the point where it touches each (in the order of the targets). */
export interface TangentCircle {
  center: P;
  radius: number;
  touch: readonly P[];
}

/** What a circle of the sketch (or of a view of it) is made of; enough to read the targets of the ids it holds. */
export interface TangentSource {
  points: readonly { id: string; x: number; y: number }[];
  lines: readonly { id: string; p1: string; p2: string }[];
  circles: readonly { id: string; center: string; radius: number }[];
  arcs?: readonly { id: string; center: string; start: string; end: string }[];
}

/** The target the id of a line, circle or arc of the sketch stands for, or null when there is none (or it is degenerate). */
export function tangentTargetOf(source: TangentSource, id: string): TangentTarget | null {
  const at = (pid: string): P | null => {
    const p = source.points.find((q) => q.id === pid);
    return p ? [p.x, p.y] : null;
  };
  const line = source.lines.find((l) => l.id === id);
  if (line) {
    const a = at(line.p1);
    const b = at(line.p2);
    return a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0 ? { kind: "line", a, b } : null;
  }
  const circle = source.circles.find((c) => c.id === id);
  if (circle) {
    const center = at(circle.center);
    return center && circle.radius > 0 ? { kind: "circle", center, radius: circle.radius } : null;
  }
  const arc = source.arcs?.find((r) => r.id === id);
  if (arc) {
    const center = at(arc.center);
    const start = at(arc.start);
    const end = at(arc.end);
    if (!center || !start || !end) return null;
    const radius = Math.hypot(start[0] - center[0], start[1] - center[1]);
    if (!(radius > 0)) return null;
    return { kind: "arc", center, radius, from: Math.atan2(start[1] - center[1], start[0] - center[0]), to: Math.atan2(end[1] - center[1], end[0] - center[0]) };
  }
  return null;
}

const TWO_PI = 2 * Math.PI;
/** Whether the angle lies on the arc from `from` counter-clockwise to `to`, with a small slack at both ends. */
function onArc(angle: number, from: number, to: number): boolean {
  const mod = (a: number): number => ((a % TWO_PI) + TWO_PI) % TWO_PI;
  const span = mod(to - from);
  const at = mod(angle - from);
  const slack = 1e-9;
  return at <= span + slack || at >= TWO_PI - slack;
}

type Vec3 = readonly [number, number, number];
/** a x + b y + c r = d */
interface Linear {
  a: number;
  b: number;
  c: number;
  d: number;
}
/** (x - qx)^2 + (y - qy)^2 = (r + k)^2 */
interface Quadric {
  qx: number;
  qy: number;
  k: number;
}
/** The first circle target of a sign choice: its quadratic equation, and what the other circles' equations are subtracted from. */
interface FirstCircle extends Quadric {
  rho1: number;
  s1: number;
}

const cross = (u: Vec3, v: Vec3): Vec3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const norm3 = (u: Vec3): number => Math.hypot(u[0], u[1], u[2]);

/** Three linear equations in (x, y, r): Gaussian elimination with pivoting; null when they are (nearly) dependent. */
function solveLinear(rows: readonly Linear[]): Vec3 | null {
  const m = rows.map((r) => [r.a, r.b, r.c, r.d]);
  for (let col = 0; col < 3; col++) {
    let best = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[best]![col]!)) best = r;
    if (Math.abs(m[best]![col]!) < 1e-12) return null;
    [m[col], m[best]] = [m[best]!, m[col]!];
    for (let r = col + 1; r < 3; r++) {
      const f = m[r]![col]! / m[col]![col]!;
      for (let k = col; k < 4; k++) m[r]![k]! -= f * m[col]![k]!;
    }
  }
  const out: [number, number, number] = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let sum = m[r]![3]!;
    for (let k = r + 1; k < 3; k++) sum -= m[r]![k]! * out[k]!;
    out[r] = sum / m[r]![r]!;
  }
  return out;
}

/** The points (x, y, r) of two linear equations that also satisfy the quadric: zero, one or two. */
function solvePlanesAndQuadric(e1: Linear, e2: Linear, q: Quadric): Vec3[] {
  const n1: Vec3 = [e1.a, e1.b, e1.c];
  const n2: Vec3 = [e2.a, e2.b, e2.c];
  const u0 = cross(n1, n2);
  const len = norm3(u0);
  if (len < 1e-12 * norm3(n1) * norm3(n2)) return [];
  const u: Vec3 = [u0[0] / len, u0[1] / len, u0[2] / len];
  // The point of the line nearest to the origin, (d1 (n2 x w) + d2 (w x n1)) / |w|^2 with w = n1 x n2 = len * u, so with the unit u
  // the sum is divided by len.
  const a = cross(n2, u);
  const b = cross(u, n1);
  const p: Vec3 = [(e1.d * a[0] + e2.d * b[0]) / len, (e1.d * a[1] + e2.d * b[1]) / len, (e1.d * a[2] + e2.d * b[2]) / len];
  const dx = p[0] - q.qx;
  const dy = p[1] - q.qy;
  const dr = p[2] + q.k;
  const A = u[0] * u[0] + u[1] * u[1] - u[2] * u[2];
  const B = 2 * (dx * u[0] + dy * u[1] - dr * u[2]);
  const C = dx * dx + dy * dy - dr * dr;
  const at = (t: number): Vec3 => [p[0] + t * u[0], p[1] + t * u[1], p[2] + t * u[2]];
  const scale = Math.max(1, Math.abs(B), Math.abs(C));
  if (Math.abs(A) < 1e-12) return Math.abs(B) < 1e-12 * scale ? [] : [at(-C / B)];
  let disc = B * B - 4 * A * C;
  if (disc < 0) {
    // A double root (two circles that touch each other, say) can come out a hair below zero.
    if (disc < -1e-9 * (B * B + Math.abs(4 * A * C))) return [];
    disc = 0;
  }
  const root = Math.sqrt(disc);
  const qq = -0.5 * (B + (B < 0 ? -root : root));
  const t1 = qq / A;
  const t2 = Math.abs(qq) > 0 ? C / qq : t1;
  return Math.abs(t1 - t2) < 1e-12 * scale ? [at(t1)] : [at(t1), at(t2)];
}

interface Prepared {
  target: TangentTarget;
  /** line: unit normal and offset */
  nx: number;
  ny: number;
  d: number;
  /** circle, arc: centre and radius */
  mx: number;
  my: number;
  rho: number;
}

function prepare(target: TangentTarget): Prepared {
  if (target.kind === "line") {
    const dx = target.b[0] - target.a[0];
    const dy = target.b[1] - target.a[1];
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) throw new RangeError("A tangent line needs two different points.");
    const nx = -dy / len;
    const ny = dx / len;
    return { target, nx, ny, d: nx * target.a[0] + ny * target.a[1], mx: 0, my: 0, rho: 0 };
  }
  if (!(target.radius > 0)) throw new RangeError("A tangent circle or arc needs a radius greater than 0.");
  return { target, nx: 0, ny: 0, d: 0, mx: target.center[0], my: target.center[1], rho: target.radius };
}

/** The point where the circle (c, r) touches the prepared target, or null when it does not touch it on the target (an arc's span). */
function touchPoint(t: Prepared, cx: number, cy: number, r: number): P | null {
  if (t.target.kind === "line") {
    const side = t.nx * cx + t.ny * cy - t.d;
    return [cx - side * t.nx, cy - side * t.ny];
  }
  const vx = cx - t.mx;
  const vy = cy - t.my;
  const dist = Math.hypot(vx, vy);
  const ux = dist > 1e-12 ? vx / dist : 1;
  const uy = dist > 1e-12 ? vy / dist : 0;
  // The touch point lies on the line of the two centres, at distance rho from m on one side or the other: the one that is r from c.
  const plus: P = [t.mx + t.rho * ux, t.my + t.rho * uy];
  const minus: P = [t.mx - t.rho * ux, t.my - t.rho * uy];
  const miss = (p: P): number => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r);
  const touch = miss(plus) <= miss(minus) ? plus : minus;
  if (t.target.kind === "arc" && !onArc(Math.atan2(touch[1] - t.my, touch[0] - t.mx), t.target.from, t.target.to)) return null;
  return touch;
}

/** How far a circle is from touching a prepared target (mm). */
function tangentMiss(t: Prepared, cx: number, cy: number, r: number): number {
  if (t.target.kind === "line") return Math.abs(Math.abs(t.nx * cx + t.ny * cy - t.d) - r);
  const dist = Math.hypot(cx - t.mx, cy - t.my);
  return Math.min(Math.abs(dist - (r + t.rho)), Math.abs(dist - Math.abs(r - t.rho)));
}

/**
 * Every circle that touches all the targets: two targets with the radius, or three targets without. Sorted by radius (smallest first);
 * empty when there is none. Throws RangeError for a call that is no such problem (a wrong number of targets, a missing radius, a
 * degenerate target).
 */
export function tangentCircles(targets: readonly TangentTarget[], radius?: number): TangentCircle[] {
  const n = targets.length;
  if (n === 3 && radius !== undefined) throw new RangeError("Three tangent curves fix the circle; a radius is not needed.");
  if (n === 2 && !(radius !== undefined && radius > 0)) throw new RangeError("Two tangent curves need the radius of the circle (greater than 0).");
  if (n !== 2 && n !== 3) throw new RangeError(`A tangent circle touches two or three curves, got ${n}.`);
  const prepared = targets.map(prepare);
  // The size of the problem, for the tolerances below.
  const extent = Math.max(1, ...prepared.flatMap((t) => (t.target.kind === "line" ? [...t.target.a, ...t.target.b] : [t.mx, t.my, t.rho])).map(Math.abs), radius ?? 0);
  const found: TangentCircle[] = [];
  for (let signs = 0; signs < 1 << n; signs++) {
    const sign = prepared.map((_, i) => ((signs >> i) & 1 ? -1 : 1));
    const linear: Linear[] = [];
    let quadric: FirstCircle | null = null;
    for (let i = 0; i < n; i++) {
      const t = prepared[i]!;
      const s = sign[i]!;
      if (t.target.kind === "line") {
        linear.push({ a: t.nx, b: t.ny, c: -s, d: t.d });
      } else if (!quadric) {
        quadric = { qx: t.mx, qy: t.my, k: s * t.rho, rho1: t.rho, s1: s };
      } else {
        // This circle's equation minus the first one's: the squares of x, y and r cancel.
        const q: FirstCircle = quadric;
        linear.push({
          a: 2 * (q.qx - t.mx),
          b: 2 * (q.qy - t.my),
          c: 2 * (q.s1 * q.rho1 - s * t.rho),
          d: -(t.mx * t.mx + t.my * t.my - t.rho * t.rho) + (q.qx * q.qx + q.qy * q.qy - q.rho1 * q.rho1),
        });
      }
    }
    if (radius !== undefined) linear.push({ a: 0, b: 0, c: 1, d: radius });
    let candidates: Vec3[];
    if (quadric) {
      if (linear.length !== 2) continue;
      candidates = solvePlanesAndQuadric(linear[0]!, linear[1]!, quadric);
    } else {
      const point = solveLinear(linear);
      candidates = point ? [point] : [];
    }
    for (const [cx, cy, r] of candidates) {
      if (!(r > 1e-9 * extent) || !Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      if (prepared.some((t) => tangentMiss(t, cx, cy, r) > 1e-7 * Math.max(extent, r))) continue;
      const touch: P[] = [];
      for (const t of prepared) {
        const p = touchPoint(t, cx, cy, r);
        if (!p) break;
        touch.push(p);
      }
      if (touch.length !== n) continue;
      if (found.some((f) => Math.hypot(f.center[0] - cx, f.center[1] - cy) < 1e-7 * extent && Math.abs(f.radius - r) < 1e-7 * extent)) continue;
      found.push({ center: [cx, cy], radius: r, touch });
    }
  }
  return found.sort((x, y) => x.radius - y.radius);
}

/**
 * The circle whose touch points lie nearest to the points the user clicked (the sum of the distances, one click per target); the smaller
 * circle when two are equally near. Null when there is no circle.
 */
export function nearestTangentCircle(circles: readonly TangentCircle[], clicks: readonly (P | Vec2)[]): TangentCircle | null {
  const at = (c: P | Vec2): P => (Array.isArray(c) ? (c as P) : [(c as Vec2).x, (c as Vec2).y]);
  let best: TangentCircle | null = null;
  let bestCost = Infinity;
  for (const c of circles) {
    let cost = 0;
    c.touch.forEach((t, i) => {
      const click = clicks[i];
      if (click) {
        const p = at(click);
        cost += Math.hypot(t[0] - p[0], t[1] - p[1]);
      }
    });
    if (cost < bestCost - 1e-12 || (Math.abs(cost - bestCost) <= 1e-12 && best !== null && c.radius < best.radius)) {
      best = c;
      bestCost = cost;
    }
  }
  return best;
}

/** How far a point is from the curve a circle is to touch: from the line (the whole line), or from the rim of the circle or arc's circle. */
export function distanceToTarget(target: TangentTarget, p: P): number {
  if (target.kind === "line") {
    const dx = target.b[0] - target.a[0];
    const dy = target.b[1] - target.a[1];
    const len = Math.hypot(dx, dy);
    return len > 0 ? Math.abs((dx * (p[1] - target.a[1]) - dy * (p[0] - target.a[0])) / len) : Math.hypot(p[0] - target.a[0], p[1] - target.a[1]);
  }
  return Math.abs(Math.hypot(p[0] - target.center[0], p[1] - target.center[1]) - target.radius);
}
