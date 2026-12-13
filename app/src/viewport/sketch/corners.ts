// The imagined sharp corner of a rounded corner as an automatic snap point. Where an arc runs tangent into two other curves (a fillet between two
// lines, between a line and an arc, between two arcs), the two neighbours cross when they are thought of as extended (a line as its infinite line,
// an arc as its whole circle); that crossing is the corner the rounding took away. The drawing tools may snap onto it: the click makes an
// ordinary sketch point there with "point on curve" to both neighbours (the solver keeps it at the crossing), so a dimension to the corner
// survives a change of the radius. A chamfer needs nothing here: its corner point stays in the sketch (cornerPointRule) and is an existing point,
// which wins. Like every pick in the sketch the distances are fixed numbers of screen pixels, never worked out from the zoom. Pure functions.
import { arcSweep, type SceneCurve, type SketchScene, type UV } from "./scene.ts";
import { FRACTION_REVEAL_PX, FRACTION_SNAP_PX, pointTakenTest, type FractionContext } from "./fractions.ts";

/** One imagined sharp corner of the sketch. */
export interface CornerMark {
  /** The crossing of the extended neighbours (sketch coordinates, mm). */
  u: number;
  v: number;
  /** The two neighbour curves the corner point is bound to ("point on curve"). */
  curves: [string, string];
  /** The rounding arc and the two places where it meets the neighbours; the dashed hints run from there to the corner. */
  arc: string;
  hints: [UV, UV];
}

/** The corner the pointer is near: shown quietly, `active` when a click would take it (within `FRACTION_SNAP_PX`). */
export interface CornerSnap extends CornerMark {
  active: boolean;
}

/** How near the radius of the arc and the direction of a neighbour must be to the radius at the joint to count as tangent (sine of the angle). */
const TANGENT_TOLERANCE = 1e-3;
/** Positions closer than this relative to the size of the sketch are one place (as in model/fillet-math.ts). */
const JOINT_REL = 1e-6;

export type Geo =
  | { kind: "line"; a: UV; d: UV }                    // d: unit direction
  | { kind: "circle"; c: UV; r: number };

interface Candidate {
  curve: SceneCurve;
  geo: Geo;
  ends: readonly [UV, UV];
}

const sub = (p: UV, q: UV): UV => [p[0] - q[0], p[1] - q[1]];
const cross = (p: UV, q: UV): number => p[0] * q[1] - p[1] * q[0];
const dot = (p: UV, q: UV): number => p[0] * q[0] + p[1] * q[1];
const dist = (p: UV, q: UV): number => Math.hypot(p[0] - q[0], p[1] - q[1]);

const arcAt = (c: UV, r: number, angle: number): UV => [c[0] + r * Math.cos(angle), c[1] + r * Math.sin(angle)];

/**
 * The curves that can be a neighbour of the rounding: lines and arcs, own or projected (a projected arc is a fixed reference the new corner point
 * is bound to with "point on curve", like an own one). Projected ellipses, elliptical arcs and splines are left out on purpose: the corner is the
 * crossing of a straight line or a whole circle, and the tangency test and the crossing maths here know only those two shapes.
 */
function candidateOf(c: SceneCurve): Candidate | null {
  if (c.type === "line") {
    const len = dist(c.a, c.b);
    if (len < 1e-12) return null;
    return { curve: c, geo: { kind: "line", a: c.a, d: [(c.b[0] - c.a[0]) / len, (c.b[1] - c.a[1]) / len] }, ends: [c.a, c.b] };
  }
  if (c.type === "arc") return { curve: c, geo: { kind: "circle", c: c.c, r: c.r }, ends: [arcAt(c.c, c.r, c.start), arcAt(c.c, c.r, c.end)] };
  return null;
}

/** The crossings of two extended curves (none when parallel or concentric). */
export function intersections(a: Geo, b: Geo, tol: number): UV[] {
  if (a.kind === "line" && b.kind === "line") {
    const den = cross(a.d, b.d);
    // Parallel (or the same line): no corner.
    if (Math.abs(den) < 1e-9) return [];
    const t = cross(sub(b.a, a.a), b.d) / den;
    return [[a.a[0] + a.d[0] * t, a.a[1] + a.d[1] * t]];
  }
  if (a.kind === "line" && b.kind === "circle") return lineCircle(a, b);
  if (a.kind === "circle" && b.kind === "line") return lineCircle(b, a);
  if (a.kind === "circle" && b.kind === "circle") {
    const d = dist(a.c, b.c);
    // Concentric: the same circle or none; no corner either way.
    if (d <= tol) return [];
    if (d > a.r + b.r + tol || d < Math.abs(a.r - b.r) - tol) return [];
    const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d);
    const h = Math.sqrt(Math.max(0, a.r * a.r - x * x));
    const ux = (b.c[0] - a.c[0]) / d, uy = (b.c[1] - a.c[1]) / d;
    const m: UV = [a.c[0] + ux * x, a.c[1] + uy * x];
    return h <= tol ? [m] : [[m[0] - uy * h, m[1] + ux * h], [m[0] + uy * h, m[1] - ux * h]];
  }
  return [];
}

function lineCircle(l: Extract<Geo, { kind: "line" }>, c: Extract<Geo, { kind: "circle" }>): UV[] {
  const rel = sub(l.a, c.c);
  const t0 = -dot(rel, l.d);
  const foot: UV = [l.a[0] + l.d[0] * t0, l.a[1] + l.d[1] * t0];
  const off = dist(foot, c.c);
  if (off > c.r) return [];
  const h = Math.sqrt(c.r * c.r - off * off);
  return h < 1e-9 * Math.max(1, c.r) ? [foot] : [[foot[0] - l.d[0] * h, foot[1] - l.d[1] * h], [foot[0] + l.d[0] * h, foot[1] + l.d[1] * h]];
}

/** Whether the curve of `n` runs tangent to the arc (centre `c`, radius `r`) at `p`, where it has an end. */
function tangentAt(geo: Geo, c: UV, r: number, p: UV): boolean {
  const radial: UV = [(p[0] - c[0]) / r, (p[1] - c[1]) / r];
  if (geo.kind === "line") return Math.abs(dot(geo.d, radial)) <= TANGENT_TOLERANCE;
  const other: UV = [(p[0] - geo.c[0]) / geo.r, (p[1] - geo.c[1]) / geo.r];
  return Math.abs(cross(radial, other)) <= TANGENT_TOLERANCE;
}

/** The sketch's size for the joint tolerance: its largest coordinate or radius, at least 1. */
function sizeOf(scene: SketchScene): number {
  let size = 1;
  for (const c of scene.curves) {
    if (c.type === "line") size = Math.max(size, Math.abs(c.a[0]), Math.abs(c.a[1]), Math.abs(c.b[0]), Math.abs(c.b[1]));
    else if (c.type === "arc") size = Math.max(size, Math.abs(c.c[0]) + c.r, Math.abs(c.c[1]) + c.r);
  }
  return size;
}

const cache = new WeakMap<readonly SceneCurve[], readonly CornerMark[]>();

/**
 * The imagined sharp corners of a scene: one per rounding arc whose two ends each meet a line or an arc of the sketch tangentially, the two
 * being different curves that cross when extended. Of two crossings (a neighbour that is an arc) the one nearer to the rounding is meant. The arc may
 * be projected (the rounded corner of the face a sketch lies on); its neighbours are lines or arcs, own or projected.
 */
export function cornerMarks(scene: SketchScene): readonly CornerMark[] {
  const known = cache.get(scene.curves);
  if (known) return known;
  const tol = JOINT_REL * sizeOf(scene);
  const candidates: Candidate[] = [];
  for (const c of scene.curves) {
    const cand = candidateOf(c);
    if (cand) candidates.push(cand);
  }
  const out: CornerMark[] = [];
  for (const arc of scene.curves) {
    if (arc.type !== "arc" || arc.r < 1e-9) continue;
    const ends: readonly [UV, UV] = [arcAt(arc.c, arc.r, arc.start), arcAt(arc.c, arc.r, arc.end)];
    const neighbours = ends.map((p) => candidates.find((n) => n.curve.id !== arc.id && n.ends.some((q) => dist(p, q) <= tol) && tangentAt(n.geo, arc.c, arc.r, p)));
    const [first, second] = neighbours;
    if (!first || !second || first.curve.id === second.curve.id) continue;
    const middle = arcAt(arc.c, arc.r, arc.start + arcSweep(arc.start, arc.end) / 2);
    let best: UV | null = null;
    for (const p of intersections(first.geo, second.geo, tol)) if (!best || dist(p, middle) < dist(best, middle)) best = p;
    // A corner on the rounding's own end is no corner (a neighbour that touches the other one right there).
    if (!best || ends.some((p) => dist(p, best) <= tol)) continue;
    if (out.some((m) => Math.hypot(m.u - best[0], m.v - best[1]) <= tol && m.curves.includes(first.curve.id) && m.curves.includes(second.curve.id))) continue;
    out.push({ u: best[0], v: best[1], curves: [first.curve.id, second.curve.id], arc: arc.id, hints: [ends[0], ends[1]] });
  }
  cache.set(scene.curves, out);
  return out;
}

/**
 * The imagined corner the pointer at the pixel (x, y) is near: the nearest one within `FRACTION_REVEAL_PX`, `active` when it is within
 * `FRACTION_SNAP_PX` (the place a click takes). Null when an existing point or the origin is under the pointer, and a corner that lies within the
 * tolerance of an existing point or the origin is not offered at all (that point wins; a chamfer's corner point is one).
 */
export function snapCorner(ctx: FractionContext, x: number, y: number): CornerSnap | null {
  const marks = cornerMarks(ctx.scene);
  if (marks.length === 0) return null;
  const taken = pointTakenTest(ctx);
  if (taken(x, y)) return null;
  let best: { mark: CornerMark; d: number } | null = null;
  for (const mark of marks) {
    const s = ctx.projector.toScreen(mark.u, mark.v);
    if (!s || taken(s.x, s.y)) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d <= FRACTION_REVEAL_PX && (!best || d < best.d)) best = { mark, d };
  }
  return best ? { ...best.mark, active: best.d <= FRACTION_SNAP_PX } : null;
}
