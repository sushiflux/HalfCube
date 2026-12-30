// The curves of a view in the form the DXF writer works with: straight segments, pieces of circles and ellipses given by their parameter, and free curves as points
// along them. Everything is in mm of the model, y up. Pure functions.
import type { FlatCurve, FlatPoint, SplineCurve } from "../curves.ts";
import { bezierPieces } from "../pdf/spline.ts";

/** How far a polyline may lie from the curve it stands for. With JOIN_MM on top it stays within the 0.01 mm the file promises. */
export const FLATTEN_MM = 0.007;
/** Ends closer than this are one point; a line no longer than this is nothing. */
export const JOIN_MM = 0.002;
/** A free curve whose points are all this close to one straight line is written as that line. */
const STRAIGHT_MM = 0.002;
/** Larger coordinates are a broken view, not a part. */
export const MAX_COORDINATE_MM = 1e7;
/** Of all free curves and ellipses together. */
export const MAX_VERTICES = 2_000_000;
const MAX_HALVINGS = 24;
export const TURN = 2 * Math.PI;

export type DxfProblem = "badGeometry" | "tooLarge";

export class DxfError extends Error {
  readonly problem: DxfProblem;
  constructor(problem: DxfProblem) {
    super(`The view cannot be written as DXF: ${problem}.`);
    this.problem = problem;
  }
}

export interface Segment {
  readonly kind: "segment";
  readonly a: FlatPoint;
  readonly b: FlatPoint;
}

/**
 * A piece of a circle or ellipse: center + a cos(t) m + b sin(t) n for t from `from` over `sweep` counter-clockwise, with m = (mx, my) the direction of the long
 * axis and n a quarter turn further. A circle has a = b and m = (1, 0), so that t is the angle. A whole one has the sweep TURN and no ends.
 */
export interface Conic {
  readonly kind: "conic";
  readonly center: FlatPoint;
  readonly mx: number;
  readonly my: number;
  readonly a: number;
  readonly b: number;
  readonly from: number;
  readonly sweep: number;
}

export interface Free {
  readonly kind: "free";
  readonly points: readonly FlatPoint[];
}

export type Shape = Segment | Conic | Free;

export const distance = (p: FlatPoint, q: FlatPoint): number => Math.hypot(q.x - p.x, q.y - p.y);

/** The distance of p from the segment a to b. */
export function fromSegment(p: FlatPoint, a: FlatPoint, b: FlatPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const square = dx * dx + dy * dy;
  const t = square === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export const positive = (angle: number): number => ((angle % TURN) + TURN) % TURN;

export const conicPoint = (c: Conic, t: number): FlatPoint => {
  const u = c.a * Math.cos(t);
  const v = c.b * Math.sin(t);
  return { x: c.center.x + u * c.mx - v * c.my, y: c.center.y + u * c.my + v * c.mx };
};

export const conicParameter = (c: Conic, p: FlatPoint): number => {
  const dx = p.x - c.center.x;
  const dy = p.y - c.center.y;
  return Math.atan2((-dx * c.my + dy * c.mx) / c.b, (dx * c.mx + dy * c.my) / c.a);
};

/** The points of a conic within `tolerance`, its ends included; a whole one ends where it starts. */
export function conicPoints(c: Conic, tolerance: number): FlatPoint[] {
  // The ellipse is a circle of radius 1 stretched by at most a, so no chord is further from its arc than a (1 - cos(step / 2)).
  const step = tolerance < c.a ? 2 * Math.acos(1 - tolerance / c.a) : Math.PI / 2;
  const count = Math.max(Math.ceil(c.sweep / Math.min(step, Math.PI / 4)), 1);
  if (!(count <= MAX_VERTICES)) throw new DxfError("tooLarge");
  return Array.from({ length: count + 1 }, (_, i) => conicPoint(c, c.from + (c.sweep * i) / count));
}

function number(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_COORDINATE_MM) throw new DxfError("badGeometry");
  return value;
}

const point = (p: FlatPoint): FlatPoint => ({ x: number(p.x), y: number(p.y) });

function radius(value: number): number {
  if (number(value) < 0) throw new DxfError("badGeometry");
  return value;
}

/** A conic of the ends (or a whole one without them), or nothing when it has no length. */
function conic(center: FlatPoint, major: FlatPoint, longRadius: number, shortRadius: number, ends?: { readonly start: FlatPoint; readonly end: FlatPoint; readonly clockwise?: true }): Shape[] {
  const c = point(center);
  const a = radius(longRadius);
  let b = radius(shortRadius);
  if (a <= JOIN_MM) return [];
  let mx = 1;
  let my = 0;
  if (Math.abs(a - b) <= 1e-6) b = a;
  else {
    const length = number(Math.hypot(major.x, major.y));
    if (!(length > 0)) throw new DxfError("badGeometry");
    mx = major.x / length;
    my = major.y / length;
    // One direction of the axis only, so that pieces of the same ellipse are told apart by their parameter alone.
    if (mx < -1e-9 || (Math.abs(mx) <= 1e-9 && my < 0)) {
      mx = -mx;
      my = -my;
    }
  }
  const whole: Conic = { kind: "conic", center: c, mx, my, a, b: Math.max(b, 1e-12), from: 0, sweep: TURN };
  let piece = whole;
  if (ends) {
    const start = point(ends.start);
    const end = point(ends.end);
    // As on the sheet and in the PDF: an arc whose ends are one is that point, a whole circle is a "circle" of its own.
    if (distance(start, end) <= 1e-7) return [];
    const s = conicParameter(whole, start);
    const e = conicParameter(whole, end);
    const [from, to] = ends.clockwise ? [e, s] : [s, e];
    piece = { ...whole, from: positive(from), sweep: positive(to - from) };
  }
  if (b > JOIN_MM) return [piece];
  // An ellipse seen edge on: the straight line it covers along its long axis.
  const at = [piece.from, piece.from + piece.sweep, ...[0, Math.PI].filter((t) => positive(t - piece.from) <= piece.sweep)].map((t) => a * Math.cos(t));
  const along = (u: number): FlatPoint => ({ x: c.x + u * mx, y: c.y + u * my });
  return [{ kind: "segment", a: along(Math.min(...at)), b: along(Math.max(...at)) }];
}

type Pole = readonly [x: number, y: number, w: number];

/** The points of one rational Bezier piece, without its first. With positive weights the curve lies within the hull of its poles, so the bound holds everywhere. */
function flatten(piece: readonly Pole[], depth: number, out: FlatPoint[]): void {
  const poles = piece.map(([x, y, w]) => ({ x: x / w, y: y / w }));
  const first = poles[0]!;
  const last = poles[poles.length - 1]!;
  if (poles.every((p) => fromSegment(p, first, last) <= FLATTEN_MM)) {
    out.push(point(last));
    return;
  }
  if (depth >= MAX_HALVINGS) throw new DxfError("badGeometry");
  const left: Pole[] = [];
  const right: Pole[] = [];
  let row = piece.slice();
  for (;;) {
    left.push(row[0]!);
    right.push(row[row.length - 1]!);
    if (row.length === 1) break;
    row = row.slice(1).map((q, i): Pole => [(row[i]![0] + q[0]) / 2, (row[i]![1] + q[1]) / 2, (row[i]![2] + q[2]) / 2]);
  }
  flatten(left, depth + 1, out);
  flatten(right.reverse(), depth + 1, out);
  if (out.length > MAX_VERTICES) throw new DxfError("tooLarge");
}

function spline(curve: SplineCurve): Shape[] {
  curve.poles.forEach(point);
  let pieces: Pole[][];
  try {
    pieces = bezierPieces(curve);
  } catch {
    throw new DxfError("badGeometry");
  }
  const [x, y, w] = pieces[0]![0]!;
  const points: FlatPoint[] = [point({ x: x / w, y: y / w })];
  for (const piece of pieces) flatten(piece, 0, points);
  // A straight edge can come as a spline: as a line it takes part in the removal of doubled lines.
  const farthest = (from: FlatPoint): FlatPoint => points.reduce((far, p) => (distance(from, p) > distance(from, far) ? p : far), from);
  const one = farthest(points[0]!);
  const other = farthest(one);
  if (points.every((p) => fromSegment(p, one, other) <= STRAIGHT_MM)) return [{ kind: "segment", a: one, b: other }];
  return [{ kind: "free", points }];
}

/** What of a curve of a view has a length; nothing for a point. Throws DxfError for numbers that make no sense. */
export function shapesOf(curve: FlatCurve): Shape[] {
  switch (curve.kind) {
    case "point":
      return [];
    case "line":
      return [{ kind: "segment", a: point(curve.start), b: point(curve.end) }];
    case "circle":
      return conic(curve.center, { x: 1, y: 0 }, curve.radius, curve.radius);
    case "arc":
      return conic(curve.center, { x: 1, y: 0 }, curve.radius, curve.radius, curve);
    case "ellipse":
      return conic(curve.center, curve.major, curve.longRadius, curve.shortRadius);
    case "ellipseArc":
      return conic(curve.center, curve.major, curve.longRadius, curve.shortRadius, curve);
    case "spline":
      return spline(curve);
  }
}
