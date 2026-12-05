// The plane geometry behind the arc, polygon and slot tools: the circle through three points, an arc that leaves a point tangent to a
// direction, the vertices of regular polygons and the points of a slot. Pure functions on [u, v] pairs in mm; the sketch itself is solved by
// the engine, this only computes where the tools put their first points and what the rubber band shows.
//
// An arc is stored counter-clockwise from its start to its end (SketchArc), so every function that finds an arc says which of the two end
// points is the start.
export type Pt = readonly [number, number];

export const TAU = Math.PI * 2;

/** The largest radius an arc or helper circle made by a tool may have (100 m): the centre stays inside the model extent of 500 m. */
export const MAX_ARC_RADIUS_MM = 100_000;

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
const len = (a: Pt): number => Math.hypot(a[0], a[1]);
const unit = (a: Pt): Pt => {
  const l = len(a);
  return l === 0 ? [0, 0] : [a[0] / l, a[1] / l];
};
const left = (a: Pt): Pt => [-a[1], a[0]];
/** The point at the angle (radians) and distance from a centre. */
export const around = (c: Pt, angle: number, distance: number): Pt => [c[0] + distance * Math.cos(angle), c[1] + distance * Math.sin(angle)];

/** The angle (radians, (-pi, pi]) of a point seen from a centre. */
export const angleAt = (c: Pt, p: Pt): number => Math.atan2(p[1] - c[1], p[0] - c[0]);

/** A turn wrapped into (-pi, pi]. */
export function wrapTurn(angle: number): number {
  let a = angle % TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}

/** The counter-clockwise sweep from the angle `from` to the angle `to`, in [0, 2 pi). */
export function ccwSweep(from: number, to: number): number {
  const s = (to - from) % TAU;
  return s < 0 ? s + TAU : s;
}

export interface Circle2 {
  center: Pt;
  radius: number;
}

/** The circle through three points; null when they lie on a line (or the circle would be larger than MAX_ARC_RADIUS_MM) or two of them coincide. */
export function circleThrough(a: Pt, b: Pt, c: Pt): Circle2 | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const scale = Math.max(len(sub(a, b)), len(sub(b, c)), len(sub(c, a)));
  if (!(scale > 0) || Math.abs(d) <= 1e-9 * scale * scale) return null;
  const a2 = dot(a, a);
  const b2 = dot(b, b);
  const c2 = dot(c, c);
  const center: Pt = [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
  const radius = len(sub(a, center));
  return radius > MAX_ARC_RADIUS_MM ? null : { center, radius };
}

/** An arc as the sketch stores it: around `center`, counter-clockwise from `startAngle` through `sweep` (radians). */
export interface ArcShape extends Circle2 {
  startAngle: number;
  sweep: number;
}

/** Which of the user's points is the start of the stored (counter-clockwise) arc. */
export interface ThreePointArc extends ArcShape {
  /** "first": the arc starts at the first point the user gave; "second": it starts at the second one (the user drew it clockwise). */
  startsAt: "first" | "second";
}

/**
 * The arc from `first` through `via` to `second`. The sketch stores arcs counter-clockwise, so an arc the user went round clockwise starts
 * at `second` (startsAt "second"). Null when the three points lie on a line.
 */
export function arcThrough(first: Pt, second: Pt, via: Pt): ThreePointArc | null {
  const circle = circleThrough(first, via, second);
  if (!circle) return null;
  // Going first -> via -> second turns left exactly when the arc is counter-clockwise.
  const counterClockwise = cross(sub(via, first), sub(second, via)) > 0;
  const from = counterClockwise ? first : second;
  const to = counterClockwise ? second : first;
  const startAngle = angleAt(circle.center, from);
  return { ...circle, startAngle, sweep: ccwSweep(startAngle, angleAt(circle.center, to)), startsAt: counterClockwise ? "first" : "second" };
}

/** A tangent arc: the circle through the start `s` that touches the direction `t` there and passes the end `e`. */
export interface TangentArc extends Circle2 {
  /** The arc leaves `s` in the direction `t` counter-clockwise around the centre (the centre lies to the left of the direction). */
  counterClockwise: boolean;
}

/**
 * The arc that starts at `s` going in the direction `t` (any length, not zero) and ends at `e`. The centre lies on the normal of `t` through
 * `s`, on the side `e` is on. Null when `e` lies on the line through `s` along `t` (no arc, a straight line) or the radius would be larger
 * than MAX_ARC_RADIUS_MM.
 */
export function tangentArc(s: Pt, t: Pt, e: Pt): TangentArc | null {
  const dir = unit(t);
  if (dir[0] === 0 && dir[1] === 0) return null;
  const n = left(dir);
  const d = sub(e, s);
  const along = dot(n, d);
  const d2 = dot(d, d);
  if (!(d2 > 0) || Math.abs(along) <= 1e-9 * Math.sqrt(d2)) return null;
  // |c - e| = |c - s| with c = s + n r gives r = |d|^2 / (2 n.d), signed: positive when the centre is on the left.
  const r = d2 / (2 * along);
  if (Math.abs(r) > MAX_ARC_RADIUS_MM) return null;
  return { center: add(s, mul(n, r)), radius: Math.abs(r), counterClockwise: r > 0 };
}

/** The arc as stored for a tangent arc from `s` to `e`: which end is the counter-clockwise start, its start angle and its sweep. */
export function tangentArcShape(s: Pt, e: Pt, arc: TangentArc): ArcShape & { startsAt: "first" | "second" } {
  const from = arc.counterClockwise ? s : e;
  const to = arc.counterClockwise ? e : s;
  const startAngle = angleAt(arc.center, from);
  return { center: arc.center, radius: arc.radius, startAngle, sweep: ccwSweep(startAngle, angleAt(arc.center, to)), startsAt: arc.counterClockwise ? "first" : "second" };
}

/**
 * Follows the pointer round a centre and remembers how far it has gone and in which direction, so an arc can be swept past half a turn in
 * either direction (the angle between the start and the pointer alone cannot tell 270 degrees one way from 90 degrees the other). The sweep is
 * signed: positive counter-clockwise, limited to less than one full turn.
 */
export class SweepTracker {
  private last = 0;
  private total = 0;

  /** Starts a new sweep at `angle` (the angle of the start point). */
  start(angle: number): void {
    this.last = angle;
    this.total = 0;
  }

  /** The pointer is now at `angle`; returns the signed sweep so far. */
  follow(angle: number): number {
    this.total += wrapTurn(angle - this.last);
    this.last = angle;
    const limit = TAU - 1e-6;
    this.total = Math.max(-limit, Math.min(limit, this.total));
    return this.total;
  }

  get sweep(): number {
    return this.total;
  }
}

/** The stored arc for a sweep of the given sign from `startAngle`: counter-clockwise sweeps start at the start angle, clockwise ones at the end. */
export function sweptArc(center: Pt, radius: number, startAngle: number, signedSweep: number): ArcShape & { startsAt: "first" | "second" } {
  if (signedSweep >= 0) return { center, radius, startAngle, sweep: signedSweep, startsAt: "first" };
  return { center, radius, startAngle: startAngle + signedSweep, sweep: -signedSweep, startsAt: "second" };
}

// ------------------------------------------------------------------------------------------------ polygons

export const MIN_POLYGON_SIDES = 3;
/** Most sides a polygon tool makes: 100 lines with their 199 constraints stay far below the sketch limits and the solver stays fast. */
export const MAX_POLYGON_SIDES = 100;
export const DEFAULT_POLYGON_SIDES = 6;

/** A whole number of sides the tools accept. */
export const isSideCount = (n: number): boolean => Number.isInteger(n) && n >= MIN_POLYGON_SIDES && n <= MAX_POLYGON_SIDES;

export interface RegularPolygon {
  center: Pt;
  /** The corners in counter-clockwise order; side i joins corner i to corner i + 1 (the last side closes to corner 0). */
  vertices: Pt[];
  /** Distance from the centre to a corner. */
  circumRadius: number;
  /** Distance from the centre to the middle of a side. */
  apothem: number;
}

const circumOfApothem = (apothem: number, n: number): number => apothem / Math.cos(Math.PI / n);
const apothemOfCircum = (circum: number, n: number): number => circum * Math.cos(Math.PI / n);

/** A regular polygon whose first corner lies at `angle` from the centre, on the circle of the given radius (the "inscribed" polygon). */
export function polygonInCircle(center: Pt, circumRadius: number, angle: number, n: number): RegularPolygon {
  const vertices = Array.from({ length: n }, (_, k) => around(center, angle + (TAU * k) / n, circumRadius));
  return { center, vertices, circumRadius, apothem: apothemOfCircum(circumRadius, n) };
}

/**
 * A regular polygon whose sides touch the circle of the given radius (the "circumscribed" polygon); the middle of the first side (the one
 * from corner n - 1 to corner 0) lies at `angle` from the centre.
 */
export function polygonAroundCircle(center: Pt, apothem: number, angle: number, n: number): RegularPolygon {
  const circumRadius = circumOfApothem(apothem, n);
  const vertices = Array.from({ length: n }, (_, k) => around(center, angle + (Math.PI * (2 * k + 1)) / n, circumRadius));
  return { center, vertices, circumRadius, apothem };
}

/** A regular polygon on the edge from `s` to `e`: corners 0 and 1, the polygon on the left of the direction s -> e. Null for a zero edge. */
export function polygonOnEdge(s: Pt, e: Pt, n: number): RegularPolygon | null {
  const side = len(sub(e, s));
  if (!(side > 0)) return null;
  const circumRadius = side / (2 * Math.sin(Math.PI / n));
  const apothem = side / (2 * Math.tan(Math.PI / n));
  const dir = unit(sub(e, s));
  const center = add(mul(add(s, e), 0.5), mul(left(dir), apothem));
  const first = angleAt(center, s);
  const vertices = Array.from({ length: n }, (_, k) => around(center, first + (TAU * k) / n, circumRadius));
  return { center, vertices, circumRadius, apothem };
}

// ------------------------------------------------------------------------------------------------ slots

export interface StraightSlot {
  /** The corner points where the straight sides meet the end arcs, see slotStraight. */
  a: Pt;
  b: Pt;
  c: Pt;
  d: Pt;
}

/**
 * The tangent points of a straight slot of half-width r around the axis from c1 to c2: a and b at c1 (on the left and the right of the
 * direction c1 -> c2), c and d at c2 (right and left). The end arc at c1 runs counter-clockwise from a to b, the one at c2 from c to d; the
 * left side joins a to d, the right side b to c. Null when the centres coincide.
 */
export function slotStraight(c1: Pt, c2: Pt, r: number): StraightSlot | null {
  const dir = unit(sub(c2, c1));
  if (dir[0] === 0 && dir[1] === 0) return null;
  const n = mul(left(dir), r);
  return { a: add(c1, n), b: sub(c1, n), c: sub(c2, n), d: add(c2, n) };
}

export interface ArcSlot {
  /** The outer corner points at the two cap centres (distance radius + r from the slot's centre). */
  outer1: Pt;
  outer2: Pt;
  /** The inner ones (radius - r). */
  inner1: Pt;
  inner2: Pt;
}

/**
 * The corner points of an arc slot of half-width r whose centre arc runs counter-clockwise from the cap centre k1 to the cap centre k2 around
 * `center`. The caps are round: the end arc at k1 runs from inner1 to outer1, the one at k2 from outer2 to inner2. Null when the centre arc is
 * not larger than r (the inner arc would vanish) or a cap centre lies on the centre.
 */
export function slotAroundArc(center: Pt, k1: Pt, k2: Pt, r: number): ArcSlot | null {
  const rc = len(sub(k1, center));
  if (!(rc > r) || !(r > 0)) return null;
  const u1 = unit(sub(k1, center));
  const u2 = unit(sub(k2, center));
  return {
    outer1: add(center, mul(u1, rc + r)),
    outer2: add(center, mul(u2, rc + r)),
    inner1: add(center, mul(u1, rc - r)),
    inner2: add(center, mul(u2, rc - r)),
  };
}

/** The distance from a point to the infinite line through a and b (0 for a = b: the distance to the point). */
export function distanceToLine(p: Pt, a: Pt, b: Pt): number {
  const l = len(sub(b, a));
  return l === 0 ? len(sub(p, a)) : Math.abs(cross(sub(b, a), sub(p, a))) / l;
}

/** The foot of the perpendicular from a point onto the line through a and b. */
export function footOnLine(p: Pt, a: Pt, b: Pt): Pt {
  const d = sub(b, a);
  const l2 = dot(d, d);
  return l2 === 0 ? a : add(a, mul(d, dot(sub(p, a), d) / l2));
}
