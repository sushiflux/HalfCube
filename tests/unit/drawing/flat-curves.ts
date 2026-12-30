// What the tests of cut curves share: random curves of every kind, and points along a curve worked out independently of the program (splines with de Boor's rule on the
// knots, not through Bezier pieces). Test help only.
import type { FlatCurve, FlatPoint, SplineCurve } from "../../../app/src/drawing/curves.ts";

export const TURN = 2 * Math.PI;

/** The same numbers from 0 to 1 for the same seed. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The knots of a spline one by one, and its poles so that each span has its own; a periodic one unrolled over the ends. */
function unrolled(s: SplineCurve): { knots: number[]; poles: (readonly [number, number, number])[]; from: number; to: number } {
  const poles = s.poles.map((p, i) => [p.x * s.weights[i]!, p.y * s.weights[i]!, s.weights[i]!] as const);
  const [from, to] = [s.knots[0]!, s.knots.at(-1)!];
  if (!s.periodic) return { knots: s.knots.flatMap((k, i) => Array<number>(s.multiplicities[i]!).fill(k)), poles, from, to };
  // Knot number 0 is the last one of the multiple first knot; the poles begin at the one that belongs to it.
  const one = s.knots.slice(0, -1).flatMap((k, i) => Array<number>(s.multiplicities[i]!).fill(k));
  const n = poles.length, p = s.degree, before = p + 1 - s.multiplicities[0]!;
  const at = (i: number) => one[((i % n) + n) % n]! + Math.floor(i / n) * (to - from);
  return { knots: Array.from({ length: n + 3 * p + 3 }, (_, i) => at(i - before)), poles: Array.from({ length: n + 2 * p + 2 }, (_, i) => poles[i % n]!), from, to };
}

export function splinePoint(s: SplineCurve, t: number, whole = unrolled(s)): FlatPoint {
  const { knots, poles } = whole, p = s.degree;
  let k = p;
  while (k + 1 < poles.length && knots[k + 1]! <= t && t < whole.to) k++;
  if (t >= whole.to) {
    k = p;
    while (knots[k + 1]! < whole.to) k++;
  }
  const d = Array.from({ length: p + 1 }, (_, j) => poles[k - p + j]!);
  for (let r = 1; r <= p; r++)
    for (let j = p; j >= r; j--) {
      const low = knots[j + k - p]!, span = knots[j + 1 + k - r]! - low, f = span === 0 ? 0 : (t - low) / span;
      d[j] = [0, 1, 2].map((i) => d[j - 1]![i]! * (1 - f) + d[j]![i]! * f) as [number, number, number];
    }
  const [x, y, w] = d[p]!;
  return { x: x / w, y: y / w };
}

const sweepOf = (from: number, to: number, clockwise: boolean | undefined): number => {
  const ccw = (((to - from) % TURN) + TURN) % TURN || TURN;
  return clockwise ? ccw - TURN || -TURN : ccw;
};

/** At least `count` + 1 points along a curve, evenly in its own parameter; the corners of a spline are among them. */
export function along(c: FlatCurve, count: number): FlatPoint[] {
  const steps = Array.from({ length: count + 1 }, (_, i) => i / count);
  switch (c.kind) {
    case "point":
      return [c.at];
    case "line":
      return steps.map((t) => ({ x: c.start.x * (1 - t) + c.end.x * t, y: c.start.y * (1 - t) + c.end.y * t }));
    case "circle":
      return steps.map((t) => ({ x: c.center.x + c.radius * Math.cos(t * TURN), y: c.center.y + c.radius * Math.sin(t * TURN) }));
    case "arc": {
      const a = Math.atan2(c.start.y - c.center.y, c.start.x - c.center.x), b = Math.atan2(c.end.y - c.center.y, c.end.x - c.center.x), sweep = sweepOf(a, b, c.clockwise);
      return steps.map((t) => ({ x: c.center.x + c.radius * Math.cos(a + sweep * t), y: c.center.y + c.radius * Math.sin(a + sweep * t) }));
    }
    case "ellipse":
    case "ellipseArc": {
      const { x: mx, y: my } = c.major;
      const angle = (p: FlatPoint) => Math.atan2((-(p.x - c.center.x) * my + (p.y - c.center.y) * mx) / c.shortRadius, ((p.x - c.center.x) * mx + (p.y - c.center.y) * my) / c.longRadius);
      const from = c.kind === "ellipse" ? 0 : angle(c.start), sweep = c.kind === "ellipse" ? TURN : sweepOf(from, angle(c.end), c.clockwise);
      return steps.map((t) => {
        const u = c.longRadius * Math.cos(from + sweep * t), v = c.shortRadius * Math.sin(from + sweep * t);
        return { x: c.center.x + u * mx - v * my, y: c.center.y + u * my + v * mx };
      });
    }
    case "spline": {
      const whole = unrolled(c);
      const each = Math.ceil(count / (c.knots.length - 1));
      return [splinePoint(c, whole.from, whole), ...c.knots.slice(1).flatMap((to, i) => Array.from({ length: each }, (_, k) => splinePoint(c, k + 1 === each ? to : c.knots[i]! + ((to - c.knots[i]!) * (k + 1)) / each, whole)))];
    }
  }
}

export const lengthOf = (points: readonly FlatPoint[]): number => points.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - points[i]!.x, q.y - points[i]!.y), 0);

export const endsOf = (c: FlatCurve): FlatPoint[] => {
  if (c.kind === "point" || c.kind === "circle" || c.kind === "ellipse") return [];
  if (c.kind === "spline") return c.periodic ? [] : [along(c, 1)[0]!, along(c, 1).at(-1)!];
  return [c.start, c.end];
};

export const KINDS = ["line", "circle", "arc", "ellipse", "ellipseArc", "spline", "rational spline", "periodic spline"] as const;
export type RandomKind = (typeof KINDS)[number];

/** A curve somewhere in a square of 200 mm around the origin. */
export function randomCurve(kind: RandomKind, next: () => number): FlatCurve {
  const n = (low: number, high: number) => low + (high - low) * next();
  const point = (reach = 100): FlatPoint => ({ x: n(-reach, reach), y: n(-reach, reach) });
  const center = point(60), radius = n(2, 90), turn = n(0, TURN), major = { x: Math.cos(turn), y: Math.sin(turn) }, longRadius = radius, shortRadius = radius * n(0.02, 1);
  const flip = next() < 0.3 ? { clockwise: true as const } : {};
  switch (kind) {
    case "line":
      return { kind, start: point(), end: point() };
    case "circle":
      return { kind, center, radius };
    case "arc": {
      const [a, b] = [n(0, TURN), n(0, TURN)];
      return { kind, center, radius, start: { x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) }, end: { x: center.x + radius * Math.cos(b), y: center.y + radius * Math.sin(b) }, ...flip };
    }
    case "ellipse":
      return { kind, center, major, longRadius, shortRadius };
    case "ellipseArc": {
      const at = (t: number): FlatPoint => {
        const u = longRadius * Math.cos(t), v = shortRadius * Math.sin(t);
        return { x: center.x + u * major.x - v * major.y, y: center.y + u * major.y + v * major.x };
      };
      return { kind, center, major, longRadius, shortRadius, start: at(n(0, TURN)), end: at(n(0, TURN)), ...flip };
    }
    case "spline":
    case "rational spline":
    case "periodic spline": {
      const degree = 1 + Math.floor(next() * 5), rational = kind === "rational spline", periodic = kind === "periodic spline";
      const knots = [n(-3, 3)];
      for (let i = 0; i < 2 + Math.floor(next() * 5); i++) knots.push(knots.at(-1)! + n(0.2, 2));
      const inner = knots.slice(1, -1).map(() => 1 + Math.floor(next() * degree));
      const multiplicities = periodic ? [1, ...inner, 1] : [degree + 1, ...inner, degree + 1];
      const count = multiplicities.reduce((a, b) => a + b, 0) - (periodic ? 1 : degree + 1);
      // A periodic one needs more poles than its degree, or its spans would meet themselves.
      if (periodic && count <= degree + 1) return randomCurve(kind, next);
      return { kind: "spline", degree, periodic, poles: Array.from({ length: count }, () => point()), weights: Array.from({ length: count }, () => (rational ? n(0.2, 5) : 1)), knots, multiplicities };
    }
  }
}
