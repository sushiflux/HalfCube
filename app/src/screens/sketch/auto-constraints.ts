// Automatic constraints while a line is drawn: besides the horizontal and vertical direction (snap.ts) the free end of the rubber band
// can be taken onto the direction that is perpendicular or parallel to a line, or tangent to the curve the line starts on.
//
//   - Which lines count: the line (the newest) that ends where the new line starts (in a chain: the segment just drawn), and the reference
//     line, the one the pointer was over last while the tool is active. A parallel to a line that shares the start point is its continuation
//     (collinear), so it is only taken in the direction away from that line; every other case is taken on both sides.
//   - Tangent: the new line leaves an arc, an elliptical arc, an open spline or a conic where it ends, in the direction it runs on.
//   - Order of preference per segment: horizontal / vertical (snap.ts), then tangent, then perpendicular, then parallel. A point to snap to is
//     independent of all this (the end is only inferred while it is free).
//   - The threshold is the one of horizontal / vertical: the end may be this many SCREEN pixels from the ideal line. It is fixed in pixels, so
//     the same pointer distance decides the same way at every zoom; the scale is only used to turn pixels into mm, never to choose a limit.
//
// Pure functions on the sketch view; nothing here talks to the editor. The constraint itself is made by the tool after the line (draw/line.ts).
import { SKETCH_ORIGIN } from "../../document/types.ts";
import type { SketchView } from "../../model/index.ts";
import { dot, length, sub, type P } from "./geometry.ts";

/** How near (in screen px) the free end of the line must be to the ideal line to be taken onto it: horizontal, vertical and the kinds below. */
export const DIRECTION_TOLERANCE_PX = 7;

/** The constraint kinds that are made besides horizontal and vertical, from the strongest to the weakest. */
export const AUTO_KINDS = ["tangent", "perpendicular", "parallel"] as const;
export type AutoKind = (typeof AUTO_KINDS)[number];

/** A direction the new line could be taken onto: through the start point along `dir` (unit length). */
export interface DirectionCandidate {
  kind: AutoKind;
  /** The line or curve the constraint would name besides the new line. */
  ref: string;
  dir: P;
  /** Only the half-line that starts at the start point and runs along `dir` counts (the end lies ahead, not behind). */
  forwardOnly: boolean;
}

/** The candidate the free end is taken onto, and where the end lands on the ideal line. */
export interface DirectionMatch {
  kind: AutoKind;
  ref: string;
  end: P;
  /** How far the end was from the ideal line, in screen px. */
  deviationPx: number;
}

const EPS = 1e-9;

const unit = (v: P): P | null => {
  const l = length(v);
  return l > EPS ? [v[0] / l, v[1] / l] : null;
};
const turn = (v: P): P => [-v[1], v[0]];
const negate = (v: P): P => [-v[0], -v[1]];
/** The number in an id like "r12" (ids come from one counter, so a higher number is newer); ids without one (projected edges) are the oldest. */
const numberOf = (id: string): number => {
  const n = Number(id.slice(1));
  return Number.isFinite(n) ? n : -1;
};

function positionOf(view: SketchView, id: string): P | null {
  if (id === SKETCH_ORIGIN) return [0, 0];
  const p = view.points.find((q) => q.id === id) ?? view.projected?.points.find((q) => q.id === id);
  return p ? [p.x, p.y] : null;
}

// ---------------------------------------------------------------------------------------------------- lines

interface LineGeom {
  id: string;
  /** Unit vector along the line, from p1 to p2. */
  axis: P;
  /** When the line ends at the start point: the unit direction away from the line there (running on past its end). */
  onward: P | null;
}

function lineGeom(view: SketchView, id: string, startRef: string | undefined): LineGeom | null {
  const l = view.lines.find((q) => q.id === id) ?? view.projected?.lines.find((q) => q.id === id);
  if (!l) return null;
  const a = positionOf(view, l.p1);
  const b = positionOf(view, l.p2);
  const axis = a && b ? unit(sub(b, a)) : null;
  if (!axis) return null;
  const onward = startRef === undefined || l.p1 === l.p2 ? null : l.p2 === startRef ? axis : l.p1 === startRef ? negate(axis) : null;
  return { id: l.id, axis, onward };
}

/** The newest line of the sketch (an edge of the face too) that has the point as one of its end points. */
function lineEndingAt(view: SketchView, pointId: string): string | null {
  let best: string | null = null;
  for (const l of [...view.lines, ...(view.projected?.lines ?? [])]) {
    if (l.p1 !== pointId && l.p2 !== pointId) continue;
    if (best === null || numberOf(l.id) > numberOf(best)) best = l.id;
  }
  return best;
}

function lineCandidates(g: LineGeom): { perpendicular: DirectionCandidate; parallel: DirectionCandidate } {
  // Through the start point on the line's end: perpendicular to it goes to either side, parallel is only its continuation.
  return {
    perpendicular: { kind: "perpendicular", ref: g.id, dir: turn(g.onward ?? g.axis), forwardOnly: false },
    parallel: g.onward ? { kind: "parallel", ref: g.id, dir: g.onward, forwardOnly: true } : { kind: "parallel", ref: g.id, dir: g.axis, forwardOnly: false },
  };
}

// ---------------------------------------------------------------------------------------------------- tangents of curve ends

/** A curve the new line can be tangent to and the direction (unit length) it runs on past its end at the start point of the line. */
export interface CurveEnd {
  id: string;
  dir: P;
}

function arcEnds(view: SketchView, pointId: string): CurveEnd[] {
  const out: CurveEnd[] = [];
  const here = positionOf(view, pointId);
  if (!here) return out;
  for (const a of view.arcs) {
    if (a.start === a.end || (a.start !== pointId && a.end !== pointId)) continue;
    const c = positionOf(view, a.center);
    const radial = c ? unit(sub(here, c)) : null;
    if (!radial) continue;
    // Counter-clockwise from start to end: at the end the arc runs on counter-clockwise, at the start it is left clockwise.
    const ccw = turn(radial);
    out.push({ id: a.id, dir: a.end === pointId ? ccw : negate(ccw) });
  }
  return out;
}

function ellipseArcEnds(view: SketchView, pointId: string): CurveEnd[] {
  const out: CurveEnd[] = [];
  const here = positionOf(view, pointId);
  if (!here) return out;
  for (const e of view.ellipseArcs) {
    if (e.start === e.end || (e.start !== pointId && e.end !== pointId)) continue;
    const c = positionOf(view, e.center);
    const major = positionOf(view, e.majorEnd);
    const minor = positionOf(view, e.minorEnd);
    if (!c || !major || !minor) continue;
    const u = unit(sub(major, c));
    const a = length(sub(major, c));
    const b = length(sub(minor, c));
    if (!u || a < EPS || b < EPS) continue;
    const v = turn(u);
    // The ellipse as a, b along the axes u, v: P(t) = a cos t u + b sin t v. Its counter-clockwise derivative at P = (x, y) in that frame is
    // (-a/b y, b/a x).
    const d = sub(here, c);
    const x = dot(d, u);
    const y = dot(d, v);
    const along: P = [(-a / b) * y, (b / a) * x];
    const ccw = unit([u[0] * along[0] + v[0] * along[1], u[1] * along[0] + v[1] * along[1]]);
    if (!ccw) continue;
    out.push({ id: e.id, dir: e.end === pointId ? ccw : negate(ccw) });
  }
  return out;
}

function splineEnds(view: SketchView, pointId: string): CurveEnd[] {
  const out: CurveEnd[] = [];
  for (const s of view.splines) {
    if (s.periodic || s.poles.length < 2) continue;
    const first = s.poles[0]!;
    const last = s.poles[s.poles.length - 1]!;
    if (first === last || (first !== pointId && last !== pointId)) continue;
    const poles = s.poles.map((id) => positionOf(view, id));
    const atStart = first === pointId;
    const order = atStart ? poles : [...poles].reverse();
    const origin = order[0];
    if (!origin) continue;
    // The curve leaves the end along the first pole that is not the end itself; it runs on past the end the other way round at the start,
    // and along the same way at the end.
    const next = order.slice(1).find((q): q is P => q !== null && length(sub(q, origin)) > EPS);
    const away = next ? unit(sub(next, origin)) : null;
    if (!away) continue;
    out.push({ id: s.id, dir: negate(away) });
  }
  return out;
}

function conicEnds(view: SketchView, pointId: string): CurveEnd[] {
  const out: CurveEnd[] = [];
  for (const k of view.conics) {
    if (k.start === k.end || (k.start !== pointId && k.end !== pointId)) continue;
    const here = positionOf(view, pointId);
    const apex = positionOf(view, k.apex);
    const away = here && apex ? unit(sub(apex, here)) : null;
    if (!away) continue;
    // The conic leaves its start towards the apex and arrives at its end from the apex: it runs on past the start away from the apex and past
    // the end away from it too.
    out.push({ id: k.id, dir: negate(away) });
  }
  return out;
}

/**
 * The curve of the sketch (not a line) that ends at the point, with the direction it runs on there. When several end at the point the newest
 * counts, like the tangent arc of the line tool. A projected arc is no reference of constraints, so it is never looked at.
 */
export function curveEndAt(view: SketchView, pointId: string): CurveEnd | null {
  const found = [...arcEnds(view, pointId), ...ellipseArcEnds(view, pointId), ...splineEnds(view, pointId), ...conicEnds(view, pointId)];
  found.sort((x, y) => numberOf(y.id) - numberOf(x.id));
  return found[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------- candidates and match

/**
 * What a line that starts at `startRef` (a point of the sketch or the origin; undefined: the start is no existing point) could be taken onto:
 * the tangent of the curve that ends there, perpendicular and parallel to the line that ends there and to the reference line. In the order of
 * preference (tangent, then perpendicular, then parallel; for each the line that ends at the start before the reference line).
 */
export function directionCandidates(view: SketchView, startRef: string | undefined, referenceLine: string | null): DirectionCandidate[] {
  const out: DirectionCandidate[] = [];
  const curve = startRef !== undefined ? curveEndAt(view, startRef) : null;
  if (curve) out.push({ kind: "tangent", ref: curve.id, dir: curve.dir, forwardOnly: true });
  const previousId = startRef !== undefined ? lineEndingAt(view, startRef) : null;
  const previous = previousId !== null ? lineGeom(view, previousId, startRef) : null;
  const reference = referenceLine !== null && referenceLine !== previousId ? lineGeom(view, referenceLine, startRef) : null;
  const sets = [previous, reference].flatMap((g) => (g ? [lineCandidates(g)] : []));
  for (const s of sets) out.push(s.perpendicular);
  for (const s of sets) out.push(s.parallel);
  return out;
}

/**
 * Takes the free end onto the best candidate that the end is within `tolerancePx` of (perpendicular distance from the end to the ideal line
 * through the start), the strongest kind first and, within a kind, the nearest. Null when the segment is too short to have a direction (the rule
 * of horizontal / vertical) or nothing is near enough. The end is moved onto the ideal line.
 */
export function matchDirection(start: P, end: P, pxPerMm: number, candidates: readonly DirectionCandidate[], tolerancePx: number = DIRECTION_TOLERANCE_PX): DirectionMatch | null {
  const d = sub(end, start);
  if (length(d) * pxPerMm < 2 * tolerancePx) return null;
  const tol = tolerancePx / pxPerMm;
  for (const kind of AUTO_KINDS) {
    let best: { c: DirectionCandidate; off: number; along: number } | null = null;
    for (const c of candidates) {
      if (c.kind !== kind) continue;
      const off = Math.abs(c.dir[0] * d[1] - c.dir[1] * d[0]);
      const along = dot(d, c.dir);
      if (off > tol || (c.forwardOnly && along <= 0)) continue;
      if (best === null || off < best.off) best = { c, off, along };
    }
    if (best) {
      const { c, off, along } = best;
      return { kind, ref: c.ref, end: [start[0] + c.dir[0] * along, start[1] + c.dir[1] * along], deviationPx: off * pxPerMm };
    }
  }
  return null;
}
