// The geometry of rounding and chamfering a corner and of the blend curve between two curve ends. Pure maths in
// sketch coordinates (mm), worked out here and not asked of the engine: the start positions are needed while the pointer moves, and the solver then
// holds the result with ordinary constraints (the arc is tangent to both curves, the radius is a dimension), so the numbers here only say where the
// pieces start. Nothing in this file knows constraints, ids of the document or the editor.
//
// A corner is two curves and where the user pointed at each of them. The fillet is the circle of the radius that touches both curves; it is found
//   - in closed form for lines, circles and arcs (tangent-circles.ts: the problem of Apollonius), where an arc counts as its whole circle, so a
//     curve that ends a little short of the corner is extended to it (a gap, like a line that does not reach);
//   - by Newton's method for every other pair (ellipse, elliptical arc, spline, conic): the centre of the circle lies on the offset curve of each
//     curve at the distance of the radius, so the circle is where two offset curves cross; the crossings of the sampled offset curves start the
//     iteration. (The kernel's fillet function finds no spline-spline corner at all.)
// Which of the up to eight circles is meant, and which part of each curve stays, is decided without a corner point: the path
// "kept part of A, fillet arc, kept part of B" has to be smooth, so the kept part leaves the touch point in the direction the arc is moving there
// (towards the touch point on A, away from the other one on B), and the pointer picks the circle whose touch points lie nearest to where the user
// pointed (of two that are equally near, the one that needs no curve made longer). The fillet arc is always the short one (less than half a turn).
//
// Nothing here stores where a rounding lies relative to the curves it joins: the result is an ordinary arc with two tangent constraints and a radius
// (patent rule of the fillet).
import { ccwAngle, curveEnds, curveGeometry, curvePiece, derivativesAt, parameterRange, pointAt, type CurveGeom, type GeometrySource, type Pt } from "./curve-pieces.ts";
import type { CurvePieceSpec } from "./curve-rewrite.ts";
import { Invalid } from "./sketch-shape.ts";
import { tangentCircles, type TangentTarget } from "./tangent-circles.ts";

const TAU = Math.PI * 2;

/** The shortest length (mm) a curve may keep beyond the touch point of a fillet or the end of a chamfer. */
export const MIN_LEG_MM = 1e-6;
/** How close (mm, relative to the size of the sketch) two curve ends must be to count as one corner. */
const JOINT_REL = 1e-6;
/** What a curve that has to be made longer costs a circle in the choice between circles (mm): only a tie-breaker. */
const TIE_MM = 1e-6;
/** The sine of the angle below which two directions count as parallel. */
const PARALLEL = 1e-9;
/** The sine of the angle below which two curves meeting at a point count as tangent there. */
const TANGENT_SINE = 1e-6;

// ---------------------------------------------------------------------------------------------------------------------
// Small vector helpers

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
const len = (a: Pt): number => Math.hypot(a[0], a[1]);
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rot90 = (a: Pt): Pt => [-a[1], a[0]];
const unit = (a: Pt): Pt => {
  const l = len(a);
  return l > 0 ? [a[0] / l, a[1] / l] : [0, 0];
};
const mod = (x: number, m: number): number => ((x % m) + m) % m;

/** The unit direction of the curve at t (the way t grows). */
function tangentAt(g: CurveGeom, t: number): Pt {
  return unit(derivativesAt(g, t)[1]);
}

// ---------------------------------------------------------------------------------------------------------------------
// What a corner is made of

/** One of the two curves of a corner and where the user pointed at it (a point of the sketch plane, near the curve). */
export interface CornerSide {
  readonly id: string;
  readonly geom: CurveGeom;
  readonly pick: Pt;
}

/** Which end of the curve a piece starts at: "after" keeps the part from t to the end of the curve, "before" the part from its start to t. */
export type Keep = "after" | "before";

/** What happens to one of the two curves at a fillet or chamfer. */
export interface CornerCut {
  /** The parameter of the new end of the curve (the touch point of a fillet, the end of a chamfer) on the curve itself (CurveCut.t). */
  readonly t: number;
  readonly at: Pt;
  readonly keep: Keep;
  /** The new end lies beyond the end the curve has now: the curve is made longer to reach it. */
  readonly extended: boolean;
  /** The piece that stays, for splitCurve (curve-rewrite.ts). */
  readonly piece: CurvePieceSpec;
  /** Which end of that piece is the new one. */
  readonly newEnd: "from" | "to";
  /** The end the curve loses: "start" when the kept part runs from t to the end. */
  readonly goneEnd: "start" | "end";
}

function cutOf(t: number, at: Pt, keep: Keep, extended: boolean): CornerCut {
  return keep === "after"
    ? { t, at, keep, extended, piece: { from: { at: "cut", t }, to: { at: "end" } }, newEnd: "from", goneEnd: "start" }
    : { t, at, keep, extended, piece: { from: { at: "start" }, to: { at: "cut", t } }, newEnd: "to", goneEnd: "end" };
}

/** The curve as it is after the cut (what a later corner on the same curve sees). */
export function keptGeometry(g: CurveGeom, cut: CornerCut): CurveGeom {
  const r = parameterRange(g);
  return curvePiece(g, cut.keep === "after" ? cut.t : r.lo, cut.keep === "after" ? r.hi : cut.t);
}

/** Whether a curve can be made longer at its ends (a line, an arc as its circle, an elliptical arc as its ellipse); a spline or a conic cannot. */
function extendable(g: CurveGeom): boolean {
  return g.kind === "line" || g.kind === "arc" || g.kind === "ellipseArc";
}

/** The parameter of a point on the curve's extension: an arc or elliptical arc wraps round, so the representation depends on the side that stays. */
function placeOn(g: CurveGeom, t: number, dir: 1 | -1): number {
  if (g.kind !== "arc" && g.kind !== "ellipseArc") return t;
  const r = parameterRange(g);
  const u = r.lo + mod(t - r.lo, TAU);
  const slack = 1e-9 * Math.max(1, r.hi - r.lo);
  if (u <= r.hi + slack) return u;
  // Outside the arc: before its start when the part from t to the end stays, behind its end when the part from the start to t stays.
  return dir > 0 ? u - TAU : u;
}

// ---------------------------------------------------------------------------------------------------------------------
// The ends of a curve in a sketch

/** The names of the end points of an open curve (a line's p1 and p2, an arc's start and end ...); null for a curve without ends. */
export function endIds(s: GeometrySource, id: string): { start: string; end: string } | null {
  const line = s.lines?.find((l) => l.id === id);
  if (line) return { start: line.p1, end: line.p2 };
  const arc = s.arcs?.find((a) => a.id === id);
  if (arc) return { start: arc.start, end: arc.end };
  const ea = s.ellipseArcs?.find((e) => e.id === id);
  if (ea) return { start: ea.start, end: ea.end };
  const spline = s.splines?.find((n) => n.id === id);
  if (spline) return spline.periodic ? null : { start: spline.poles[0]!, end: spline.poles[spline.poles.length - 1]! };
  const conic = s.conics?.find((o) => o.id === id);
  if (conic) return { start: conic.start, end: conic.end };
  return null;
}

const ownCurveIds = (s: GeometrySource): string[] => [
  ...(s.lines ?? []).map((l) => l.id),
  ...(s.arcs ?? []).map((a) => a.id),
  ...(s.ellipseArcs ?? []).map((e) => e.id),
  ...(s.splines ?? []).map((n) => n.id),
  ...(s.conics ?? []).map((o) => o.id),
];

/** The size of the sketch, for the tolerances: the largest coordinate or 1. */
export function sketchScale(s: GeometrySource): number {
  return Math.max(1, ...s.points.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
}

/** The ends of the curve (their point ids) that lie within `tol` mm of `at`. */
export function endsAt(s: GeometrySource, id: string, at: Pt, tol: number): string[] {
  const ends = endIds(s, id);
  if (!ends) return [];
  return [ends.start, ends.end].filter((pid) => {
    const p = s.points.find((q) => q.id === pid);
    return p !== undefined && Math.hypot(p.x - at[0], p.y - at[1]) <= tol;
  });
}

/**
 * The two curves that meet at a point of the sketch: the curves that have an end at it (the same point, or one at the same place), when there are exactly
 * two different ones. Null for any other number: a point with one curve is no corner, and one with three is not asked which two are meant.
 */
export function cornerAtPoint(s: GeometrySource, pointId: string): [string, string] | null {
  const p = s.points.find((q) => q.id === pointId);
  if (!p) return null;
  const tol = JOINT_REL * sketchScale(s);
  const here = ownCurveIds(s).filter((id) => {
    const ends = endIds(s, id);
    if (!ends) return false;
    return [ends.start, ends.end].some((pid) => {
      if (pid === pointId) return true;
      const q = s.points.find((o) => o.id === pid);
      return q !== undefined && Math.hypot(q.x - p.x, q.y - p.y) <= tol;
    });
  });
  return here.length === 2 ? [here[0]!, here[1]!] : null;
}

/**
 * Where to point on each of two curves when only the corner is known (a click on the point where they meet, or a command): the end of each curve that
 * lies farther from the other curve's nearest end, so the corner is the place the two ends share.
 */
export function farPicks(ga: CurveGeom, gb: CurveGeom): [Pt, Pt] {
  const ea = curveEnds(ga);
  const eb = curveEnds(gb);
  if (!ea || !eb) return [pointAt(ga, parameterRange(ga).lo), pointAt(gb, parameterRange(gb).lo)];
  let best = { d: Infinity, ia: 0, ib: 0 };
  for (const ia of [0, 1]) for (const ib of [0, 1]) {
    const d = dist(ea[ia]!, eb[ib]!);
    if (d < best.d) best = { d, ia, ib };
  }
  return [ea[1 - best.ia]!, eb[1 - best.ib]!];
}

// ---------------------------------------------------------------------------------------------------------------------
// Meeting tangentially

/** Whether two curves meet at an end of each, at one place, with the same direction there (or the opposite): no corner is left to round. */
function tangentJoint(ga: CurveGeom, gb: CurveGeom): boolean {
  const ra = parameterRange(ga);
  const rb = parameterRange(gb);
  const scale = Math.max(1, ...[ga, gb].flatMap((g) => (curveEnds(g) ?? []).map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])))));
  for (const ta of [ra.lo, ra.hi]) {
    for (const tb of [rb.lo, rb.hi]) {
      if (dist(pointAt(ga, ta), pointAt(gb, tb)) > JOINT_REL * scale) continue;
      const ua = tangentAt(ga, ta);
      const ub = tangentAt(gb, tb);
      if (Math.abs(cross(ua, ub)) < TANGENT_SINE) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fillet: the circles that touch both curves

interface Candidate {
  center: Pt;
  tA: number;
  tB: number;
  atA: Pt;
  atB: Pt;
}

function targetOf(g: CurveGeom): TangentTarget | null {
  if (g.kind === "line") return len(sub(g.p2, g.p1)) > 0 ? { kind: "line", a: g.p1, b: g.p2 } : null;
  if (g.kind === "arc" || g.kind === "circle") return g.radius > 0 ? { kind: "circle", center: g.center, radius: g.radius } : null;
  return null;
}

/** The parameter of a point that lies on a line (its extension too) or on an arc's circle. */
function paramOf(g: CurveGeom, p: Pt): number {
  if (g.kind === "line") {
    const d = sub(g.p2, g.p1);
    return dot(sub(p, g.p1), d) / dot(d, d);
  }
  if (g.kind === "arc") return ccwAngle(g.startAngle, Math.atan2(p[1] - g.center[1], p[0] - g.center[0]));
  throw new Error("paramOf reads lines and arcs.");
}

/** The circles of the radius that touch two lines, circles or arcs (arcs as their whole circle): closed form. */
function closedForm(ga: CurveGeom, gb: CurveGeom, radius: number): Candidate[] | null {
  const ta = targetOf(ga);
  const tb = targetOf(gb);
  if (!ta || !tb) return null;
  return tangentCircles([ta, tb], radius).map((c) => ({
    center: c.center,
    atA: c.touch[0]!,
    atB: c.touch[1]!,
    tA: paramOf(ga, c.touch[0]!),
    tB: paramOf(gb, c.touch[1]!),
  }));
}

/** The range a curve is searched over for a touching circle: a line far beyond its ends, a circle or an ellipse all the way round, a spline or a conic as it is. */
function searchRange(g: CurveGeom, radius: number): { lo: number; hi: number } {
  switch (g.kind) {
    case "line": {
      const l = len(sub(g.p2, g.p1));
      const e = 1 + (6 * radius) / Math.max(l, 1e-9);
      return { lo: -e, hi: 1 + e };
    }
    case "arc":
    case "circle":
    case "ellipse":
      return { lo: 0, hi: TAU };
    case "ellipseArc":
      return { lo: 0, hi: TAU };
    case "spline":
    case "conic": {
      const r = parameterRange(g);
      return { lo: r.lo, hi: r.hi };
    }
  }
}

/** The centre of a circle of `radius` on the side `sign` (+1 left of the curve's direction) at t, with its derivative by t. */
function offsetPoint(g: CurveGeom, t: number, sign: number, radius: number): { q: Pt; dq: Pt; p: Pt } | null {
  const [p, d1, d2] = derivativesAt(g, t);
  const l = len(d1);
  if (!(l > 1e-12)) return null;
  const n = mul(rot90(d1), 1 / l);
  // dn/dt = rot(d2) / |d1| - rot(d1) (d1 . d2) / |d1|^3
  const dn = sub(mul(rot90(d2), 1 / l), mul(rot90(d1), dot(d1, d2) / (l * l * l)));
  return { p, q: add(p, mul(n, sign * radius)), dq: add(d1, mul(dn, sign * radius)) };
}

/** Samples of a curve and its offset on one side, for finding where two offset curves cross. */
function offsetPolyline(g: CurveGeom, sign: number, radius: number): { ts: number[]; q: Pt[] } {
  const { lo, hi } = searchRange(g, radius);
  const n = g.kind === "line" ? 24 : g.kind === "spline" ? Math.max(120, 24 * g.knots.length) : 160;
  const ts: number[] = [];
  const q: Pt[] = [];
  for (let i = 0; i <= n; i += 1) {
    const t = lo + ((hi - lo) * i) / n;
    const o = offsetPoint(g, t, sign, radius);
    if (!o) continue;
    ts.push(t);
    q.push(o.q);
  }
  return { ts, q };
}

/** The circles of the radius that touch two curves of any kind, by Newton's method from the crossings of the sampled offset curves. */
function byNewton(ga: CurveGeom, gb: CurveGeom, radius: number): Candidate[] {
  const out: Candidate[] = [];
  const scale = Math.max(1, radius, ...[ga, gb].flatMap((g) => (curveEnds(g) ?? [[0, 0] as Pt]).map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])))));
  for (const sa of [1, -1]) {
    for (const sb of [1, -1]) {
      const A = offsetPolyline(ga, sa, radius);
      const B = offsetPolyline(gb, sb, radius);
      for (let i = 0; i + 1 < A.q.length; i += 1) {
        const a0 = A.q[i]!;
        const da = sub(A.q[i + 1]!, a0);
        for (let j = 0; j + 1 < B.q.length; j += 1) {
          const b0 = B.q[j]!;
          const db = sub(B.q[j + 1]!, b0);
          const denom = cross(da, db);
          if (Math.abs(denom) < 1e-15 * (len(da) * len(db) + 1e-300)) continue;
          const u = cross(sub(b0, a0), db) / denom;
          const v = cross(sub(b0, a0), da) / denom;
          if (u < -1e-9 || u > 1 + 1e-9 || v < -1e-9 || v > 1 + 1e-9) continue;
          let tA = A.ts[i]! + u * (A.ts[i + 1]! - A.ts[i]!);
          let tB = B.ts[j]! + v * (B.ts[j + 1]! - B.ts[j]!);
          let ok = false;
          for (let k = 0; k < 40; k += 1) {
            const oa = offsetPoint(ga, tA, sa, radius);
            const ob = offsetPoint(gb, tB, sb, radius);
            if (!oa || !ob) break;
            const f = sub(oa.q, ob.q);
            if (len(f) < 1e-11 * scale) {
              ok = true;
              break;
            }
            // Solve [dqA, -dqB] [dtA, dtB]^T = -f.
            const det = cross(oa.dq, mul(ob.dq, -1));
            if (Math.abs(det) < 1e-18) break;
            const dtA = cross(mul(f, -1), mul(ob.dq, -1)) / det;
            const dtB = cross(oa.dq, mul(f, -1)) / det;
            tA += dtA;
            tB += dtB;
          }
          if (!ok) continue;
          const oa = offsetPoint(ga, tA, sa, radius);
          const ob = offsetPoint(gb, tB, sb, radius);
          if (!oa || !ob || len(sub(oa.q, ob.q)) > 1e-8 * scale) continue;
          if (out.some((c) => dist(c.center, oa.q) < 1e-6 * scale && Math.abs(c.tA - tA) < 1e-6 && Math.abs(c.tB - tB) < 1e-6)) continue;
          out.push({ center: oa.q, tA, tB, atA: oa.p, atB: ob.p });
        }
      }
    }
  }
  return out;
}

/** Every circle of the radius that touches both curves (curves as far as they can be extended). */
function candidates(ga: CurveGeom, gb: CurveGeom, radius: number): Candidate[] {
  return closedForm(ga, gb, radius) ?? byNewton(ga, gb, radius);
}

// ---------------------------------------------------------------------------------------------------------------------
// Fillet: which circle, which parts stay

/** One side of a candidate: where its curve is cut and whether the part that stays has any length. */
interface Judge {
  t: number;
  at: Pt;
  keep: Keep;
  extended: boolean;
  fits: boolean;
}

/** Judges the touch point on a curve: the kept part leaves it in `kept` (a unit vector, the way the path goes on). Null when the curve does not run that way. */
function judgeSide(g: CurveGeom, tRaw: number, at: Pt, kept: Pt): Judge | null {
  const d1 = derivativesAt(g, tRaw)[1];
  const l = len(d1);
  if (!(l > 1e-12)) return null;
  const c = dot(d1, kept) / l;
  if (Math.abs(c) < 0.9) return null;
  const dir: 1 | -1 = c > 0 ? 1 : -1;
  const r = parameterRange(g);
  const t = placeOn(g, tRaw, dir);
  const eps = 1e-9 * Math.max(1, r.hi - r.lo);
  let extended: boolean;
  let fits: boolean;
  if (dir > 0) {
    extended = t < r.lo - eps;
    fits = r.hi - t > eps && dist(pointAt(g, r.hi), at) > MIN_LEG_MM;
  } else {
    extended = t > r.hi + eps;
    fits = t - r.lo > eps && dist(pointAt(g, r.lo), at) > MIN_LEG_MM;
  }
  if (extended && !extendable(g)) fits = false;
  return { t, at, keep: dir > 0 ? "after" : "before", extended, fits };
}

interface Judged {
  cand: Candidate;
  a: Judge;
  b: Judge;
  /** The arc runs counter-clockwise from A's touch point to B's (else from B's to A's). */
  ccwFromA: boolean;
  startAngle: number;
  sweep: number;
  extensions: number;
  pickDistance: number;
}

function judge(a: CornerSide, b: CornerSide, c: Candidate): Judged | null {
  const aA = Math.atan2(c.atA[1] - c.center[1], c.atA[0] - c.center[0]);
  const aB = Math.atan2(c.atB[1] - c.center[1], c.atB[0] - c.center[0]);
  const s = ccwAngle(aA, aB);
  // The two touch points on one place, or opposite each other: no short arc between them.
  if (s < 1e-9 || s > TAU - 1e-9 || Math.abs(s - Math.PI) < 1e-6) return null;
  const sense = s < Math.PI ? 1 : -1;
  const moving = (angle: number): Pt => [-Math.sin(angle) * sense, Math.cos(angle) * sense];
  // The path "kept part of A, arc, kept part of B" is smooth: A's part leaves its touch point against the arc's motion, B's part along it.
  const sa = judgeSide(a.geom, c.tA, c.atA, mul(moving(aA), -1));
  const sb = judgeSide(b.geom, c.tB, c.atB, moving(aB));
  if (!sa || !sb) return null;
  return {
    cand: c,
    a: sa,
    b: sb,
    ccwFromA: sense > 0,
    startAngle: sense > 0 ? aA : aB,
    sweep: sense > 0 ? s : TAU - s,
    extensions: (sa.extended ? 1 : 0) + (sb.extended ? 1 : 0),
    pickDistance: dist(c.atA, a.pick) + dist(c.atB, b.pick),
  };
}

/** The parameter of the end a curve loses when the part `keep` stays. */
function goneParameter(g: CurveGeom, keep: Keep): number {
  const r = parameterRange(g);
  return keep === "after" ? r.lo : r.hi;
}

/**
 * Where the two curves (extended as far as they go) cross, found by Newton's method from the ends they lose, so the crossing nearest the corner is the
 * one. Null when the iteration finds none (curves that never cross: the corner is then taken as it is).
 */
function crossingNear(ga: CurveGeom, gb: CurveGeom, t0a: number, t0b: number): { tA: number; tB: number; at: Pt } | null {
  const scale = Math.max(1, ...[pointAt(ga, t0a), pointAt(gb, t0b)].map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1]))));
  let tA = t0a;
  let tB = t0b;
  for (let k = 0; k < 60; k += 1) {
    const [pa, da] = derivativesAt(ga, tA);
    const [pb, db] = derivativesAt(gb, tB);
    const f = sub(pa, pb);
    if (len(f) < 1e-12 * scale) return { tA, tB, at: pa };
    const det = cross(da, mul(db, -1));
    if (Math.abs(det) < 1e-14 * len(da) * len(db)) return null;
    tA += cross(mul(f, -1), mul(db, -1)) / det;
    tB += cross(da, mul(f, -1)) / det;
    if (!Number.isFinite(tA) || !Number.isFinite(tB)) return null;
  }
  return null;
}

/** Whether the curve goes on past the corner `at` (at parameter tX) on the side of the end it loses, by more than the tolerance of a joint. */
function overshoots(g: CurveGeom, keep: Keep, tX: number, at: Pt): boolean {
  const dir: 1 | -1 = keep === "after" ? 1 : -1;
  const r = parameterRange(g);
  const t = placeOn(g, tX, dir);
  const behind = dir > 0 ? t - r.lo : r.hi - t;
  if (!(behind > 0)) return false;
  return dist(pointAt(g, dir > 0 ? r.lo : r.hi), at) > JOINT_REL * Math.max(1, Math.abs(at[0]), Math.abs(at[1]));
}

export interface FilletPlan {
  readonly radius: number;
  readonly center: Pt;
  readonly a: CornerCut;
  readonly b: CornerCut;
  /** The fillet arc, counter-clockwise: from A's touch point to B's, or the other way round. */
  readonly arcStartsAt: "a" | "b";
  readonly startAngle: number;
  readonly sweep: number;
}

/**
 * The fillet of a corner: the circle of the radius that touches both curves, which part of each stays, and the arc between the touch points. Throws
 * Invalid with the reason: the radius is no length (dimensionNotPositive), the two curves are no corner (cornerNoCorner: the same curve twice, a curve
 * without ends, parallel lines), they meet tangentially already (filletTangent), or the radius does not fit (filletTooLarge: no such circle, or a curve
 * too short to hold the touch point).
 */
export function planFillet(a: CornerSide, b: CornerSide, radius: number): FilletPlan {
  if (!Number.isFinite(radius) || !(radius > 0)) throw new Invalid("A fillet needs a radius greater than 0.", "dimensionNotPositive");
  corner(a, b);
  const found = candidates(a.geom, b.geom, radius);
  const judged = found.flatMap((c) => judge(a, b, c) ?? []);
  if (judged.length === 0) {
    if (found.length === 0) throw new Invalid("No circle of this radius touches both curves: the radius does not fit this corner.", "filletTooLarge");
    throw new Invalid("The two curves make no corner a short arc can round.", "cornerNoCorner");
  }
  // The circle whose touch points lie nearest to where the user pointed; of two that are equally near (a click on the corner itself) the one that
  // needs no curve made longer.
  judged.sort((x, y) => x.pickDistance + x.extensions * TIE_MM - (y.pickDistance + y.extensions * TIE_MM));
  const best = judged[0]!;
  if (!best.a.fits || !best.b.fits) {
    throw new Invalid("The radius is too large for this corner: a curve is not long enough to hold the touch point.", "filletTooLarge");
  }
  // The part of a curve that goes ends at the corner. A curve that goes on past the corner (two curves that cross, or one that ends on the other)
  // would lose the part beyond it as well, which nobody asked for: those are trimmed first.
  const crossing = crossingNear(a.geom, b.geom, goneParameter(a.geom, best.a.keep), goneParameter(b.geom, best.b.keep));
  if (crossing && (overshoots(a.geom, best.a.keep, crossing.tA, crossing.at) || overshoots(b.geom, best.b.keep, crossing.tB, crossing.at))) {
    throw new Invalid("The two curves cross at the corner: the curve goes on past it, and rounding would remove that part as well.", "cornerNoCorner");
  }
  return {
    radius,
    center: best.cand.center,
    a: cutOf(best.a.t, best.a.at, best.a.keep, best.a.extended),
    b: cutOf(best.b.t, best.b.at, best.b.keep, best.b.extended),
    arcStartsAt: best.ccwFromA ? "a" : "b",
    startAngle: best.startAngle,
    sweep: best.sweep,
  };
}

/** The checks both corner tools make before looking at the geometry. */
function corner(a: CornerSide, b: CornerSide): void {
  if (a.id === b.id) throw new Invalid("A corner is made of two different curves.", "cornerNoCorner");
  for (const s of [a, b]) {
    if (parameterRange(s.geom).closed) {
      throw new Invalid(`"${s.id}" has no ends: a circle, an ellipse or a closed spline has no corner to round or chamfer.`, "cornerNoCorner");
    }
  }
  if (a.geom.kind === "line" && b.geom.kind === "line") {
    if (Math.abs(cross(unit(sub(a.geom.p2, a.geom.p1)), unit(sub(b.geom.p2, b.geom.p1)))) < PARALLEL) {
      throw new Invalid("The two lines run parallel: they make no corner.", "cornerNoCorner");
    }
  }
  if (tangentJoint(a.geom, b.geom)) throw new Invalid("The two curves meet tangentially already: there is no corner to round.", "filletTangent");
}

// ---------------------------------------------------------------------------------------------------------------------
// Several corners in one go

/** One corner as the tool asks for it. */
export interface CornerRequest {
  readonly a: string;
  readonly b: string;
  readonly pickA: Pt;
  readonly pickB: Pt;
}

/**
 * Plans the corners one after the other on the geometry as the earlier ones leave it (a line that two corners of one rectangle share is cut twice, and
 * the second cut sees the first). `geometry` looks a curve up by id; the result has one entry per corner, a plan or the refusal. The corners after a
 * refused one are planned too, on the geometry before it.
 */
export function planFillets(geometry: (id: string) => CurveGeom | null, corners: readonly CornerRequest[], radius: number): (FilletPlan | Invalid)[] {
  const now = new Map<string, CurveGeom>();
  const geomOf = (id: string): CurveGeom | null => now.get(id) ?? geometry(id);
  return corners.map((c) => {
    const ga = geomOf(c.a);
    const gb = geomOf(c.b);
    if (!ga || !gb) return new Invalid(`The sketch has no curve "${!ga ? c.a : c.b}".`);
    try {
      const plan = planFillet({ id: c.a, geom: ga, pick: c.pickA }, { id: c.b, geom: gb, pick: c.pickB }, radius);
      now.set(c.a, keptGeometry(ga, plan.a));
      now.set(c.b, keptGeometry(gb, plan.b));
      return plan;
    } catch (e) {
      if (e instanceof Invalid) return e;
      throw e;
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The largest radius

/** What the search for the largest radius of the chosen corners found (the sketch has no engine round trip: the plans above are the check). */
export type LargestFillet =
  /** `valid` is the largest radius found that every corner takes, `invalid` one at most the tolerance above it that a corner refuses; `corner`: the first corner (0-based) that refuses it. */
  | { readonly state: "found"; readonly valid: number; readonly invalid: number; readonly corner: number }
  /** Every corner takes every radius up to `bound`. */
  | { readonly state: "unbounded"; readonly bound: number }
  /** A corner refuses every radius for another reason than its size (two parallel lines, a tangent joint): there is nothing to search. */
  | { readonly state: "none"; readonly corner: number; readonly refusal: Invalid }
  /** The time or the tries ran out. */
  | { readonly state: "unknown" };

/** The most checks of one search and the time they may take (ms): a spline corner is solved by Newton's method, so a search is cut off rather than allowed to stall the sketch. */
const LARGEST_TRIES = 48;
const LARGEST_TIME_MS = 80;

/** The largest distance between two points of the curves (sampled), for the upper end of the search. */
function extentOf(geoms: readonly CurveGeom[]): number {
  let lo: Pt = [Infinity, Infinity];
  let hi: Pt = [-Infinity, -Infinity];
  for (const g of geoms) {
    const r = parameterRange(g);
    for (let i = 0; i <= 16; i++) {
      const p = pointAt(g, r.lo + ((r.hi - r.lo) * i) / 16);
      lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])];
      hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])];
    }
  }
  return Number.isFinite(lo[0]) ? Math.max(1, dist(lo, hi)) : 1;
}

/**
 * The largest radius at which every chosen corner is rounded, found by halving between a radius that works and one that does not (the same plans as
 * the tool makes, so "works" is exactly what Enter would do). The upper end is a thousand times the extent of the curves of the corners (a corner
 * of two lines at 179 degrees takes a radius of 115 times the length of the shorter line). Never wrong in the direction of "too small": a corner
 * whose radii that work are not one stretch from 0 (none found with arcs and lines, see the test) would end the search at the edge of a gap.
 * `tolerance`: how close the two ends get (mm).
 */
export function largestFilletRadius(geometry: (id: string) => CurveGeom | null, corners: readonly CornerRequest[], tolerance: number, now: () => number = () => performance.now()): LargestFillet {
  const geoms = corners.flatMap((c) => [geometry(c.a), geometry(c.b)]).filter((g): g is CurveGeom => g !== null);
  const bound = 1000 * extentOf(geoms);
  const started = now();
  let tries = 0;
  const refused = (radius: number): { corner: number; refusal: Invalid } | null => {
    tries++;
    const plans = planFillets(geometry, corners, radius);
    const corner = plans.findIndex((p) => p instanceof Invalid);
    return corner < 0 ? null : { corner, refusal: plans[corner] as Invalid };
  };
  // A radius so small that its size cannot be what a corner refuses: what it refuses is the corner itself.
  const smallest = Math.min(bound, Math.max(tolerance, 1e-6 * bound));
  const atSmallest = refused(smallest);
  if (atSmallest) return { state: "none", ...atSmallest };
  const atBound = refused(bound);
  if (!atBound) return { state: "unbounded", bound };
  let lo = smallest;
  let hi = bound;
  let corner = atBound.corner;
  while (hi - lo > tolerance) {
    if (tries >= LARGEST_TRIES || now() - started > LARGEST_TIME_MS) return { state: "unknown" };
    const mid = (lo + hi) / 2;
    const r = refused(mid);
    if (r) {
      hi = mid;
      corner = r.corner;
    } else lo = mid;
  }
  return { state: "found", valid: lo, invalid: hi, corner };
}

// ---------------------------------------------------------------------------------------------------------------------
// Chamfer: lines only

export type ChamferSpec =
  /** Both legs the same length. */
  | { mode: "equal"; distance: number }
  /** The length of the first leg from the corner, and the angle (degrees, inside the triangle) the chamfer makes with the first line at its end. */
  | { mode: "distAngle"; distance: number; angleDeg: number }
  /** The length of each leg from the corner. */
  | { mode: "twoDist"; distance: number; distance2: number };

/** Which value of a chamfer a refusal is about: the first length, the second length or the angle. */
export type ChamferField = "first" | "second" | "angle";

export interface ChamferPlan {
  /** Where the two lines cross (their extensions included): the corner. */
  readonly corner: Pt;
  readonly a: CornerCut;
  readonly b: CornerCut;
  /** The lengths of the two legs of the chamfer's triangle, from the corner. */
  readonly legA: number;
  readonly legB: number;
  /** The unit directions from the corner along the kept part of each line. */
  readonly outA: Pt;
  readonly outB: Pt;
  /** The angle (rad) at the first chamfer end between the leg towards the corner and the chamfer. */
  readonly angleRad: number;
}

export type ChamferResult = { readonly ok: true; readonly plan: ChamferPlan } | { readonly ok: false; readonly error: Invalid; readonly field: ChamferField | null };

const noFit = (what: string, field: ChamferField | null): ChamferResult => ({
  ok: false,
  error: new Invalid(`The chamfer does not fit this corner: ${what}.`, "chamferNoFit"),
  field,
});

/**
 * The chamfer of two lines: the corner is where their (extended) lines cross; each line keeps the part on the side the user pointed at; the ends of the
 * chamfer lie on the kept parts at the lengths of the spec from the corner. A refusal names the value it is about, so the tool shows it at that field.
 * Anything but two non-parallel lines is no chamfer (chamferNotLines, cornerNoCorner).
 */
export function planChamfer(a: CornerSide, b: CornerSide, spec: ChamferSpec): ChamferResult {
  if (a.geom.kind !== "line" || b.geom.kind !== "line") {
    return { ok: false, error: new Invalid("A chamfer joins two lines; use a fillet for other curves.", "chamferNotLines"), field: null };
  }
  try {
    corner(a, b);
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: e, field: null };
    throw e;
  }
  const [d1, d2] = spec.mode === "twoDist" ? [spec.distance, spec.distance2] : [spec.distance, spec.distance];
  if (!(d1 > 0) || !Number.isFinite(d1)) return { ok: false, error: new Invalid("A chamfer needs a length greater than 0.", "dimensionNotPositive"), field: "first" };
  if (spec.mode === "twoDist" && (!(d2 > 0) || !Number.isFinite(d2))) {
    return { ok: false, error: new Invalid("A chamfer needs a length greater than 0.", "dimensionNotPositive"), field: "second" };
  }
  if (spec.mode === "distAngle" && !(spec.angleDeg > 0 && spec.angleDeg < 180)) {
    return { ok: false, error: new Invalid(`The angle of a chamfer is greater than 0 and less than 180 degrees, got ${spec.angleDeg}.`, "angleRange"), field: "angle" };
  }
  const ga = a.geom;
  const gb = b.geom;
  const da = sub(ga.p2, ga.p1);
  const db = sub(gb.p2, gb.p1);
  const lenA = len(da);
  const lenB = len(db);
  // The crossing, as a parameter on each line: p1a + ta da = p1b + tb db.
  const w = sub(gb.p1, ga.p1);
  const den = cross(da, db);
  const tA = cross(w, db) / den;
  const tB = cross(w, da) / den;
  const X = add(ga.p1, mul(da, tA));
  // The part of each line that stays: the side the user pointed at (the longer side when the click is on the corner).
  const side = (t: number, pick: Pt, g: typeof ga): 1 | -1 => {
    const d = sub(g.p2, g.p1);
    const along = dot(sub(pick, X), d) / len(d);
    if (Math.abs(along) > 1e-9) return along > 0 ? 1 : -1;
    return 1 - t >= t ? 1 : -1;
  };
  const sA = side(tA, a.pick, ga);
  const sB = side(tB, b.pick, gb);
  // A line that goes on past the corner on the side that goes would lose that part as well (crossing lines, a line that ends on another): refused.
  const joint = JOINT_REL * Math.max(1, Math.abs(X[0]), Math.abs(X[1]));
  if ((sA > 0 ? tA : 1 - tA) * lenA > joint || (sB > 0 ? tB : 1 - tB) * lenB > joint) {
    return { ok: false, error: new Invalid("The two lines cross at the corner: a line goes on past it, and the chamfer would remove that part as well.", "cornerNoCorner"), field: null };
  }
  const outA = mul(da, sA / lenA);
  const outB = mul(db, sB / lenB);
  // How long each line's kept part is, from the corner to its far end (a gap before the corner counts: the line is extended across it).
  const legMaxA = (sA > 0 ? 1 - tA : tA) * lenA;
  const legMaxB = (sB > 0 ? 1 - tB : tB) * lenB;
  if (!(legMaxA > MIN_LEG_MM)) return noFit(`line "${a.id}" does not reach beyond the corner on the side you pointed at`, "first");
  if (!(legMaxB > MIN_LEG_MM)) return noFit(`line "${b.id}" does not reach beyond the corner on the side you pointed at`, "second");

  const theta = Math.acos(Math.max(-1, Math.min(1, dot(outA, outB))));
  const legA = d1;
  let legB = d2;
  let angleRad = 0;
  if (spec.mode === "distAngle") {
    angleRad = (spec.angleDeg * Math.PI) / 180;
    // The triangle corner, first end, second end has the angles theta, alpha and pi - theta - alpha (law of sines).
    if (theta + angleRad >= Math.PI - 1e-9) {
      return noFit("the angle leads away from the second line (the angle and the angle of the corner must be less than 180 degrees together)", "angle");
    }
    legB = (legA * Math.sin(angleRad)) / Math.sin(theta + angleRad);
  } else {
    const T1 = add(X, mul(outA, legA));
    const T2 = add(X, mul(outB, legB));
    const u = unit(sub(X, T1));
    const v = unit(sub(T2, T1));
    angleRad = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
  }
  const mark = 1e-9 * Math.max(1, legMaxA, legMaxB);
  if (!(legA < legMaxA - mark)) return noFit(`the first length is not shorter than the part of line "${a.id}" that stays`, "first");
  if (!(legB < legMaxB - mark)) return noFit(`the second length is not shorter than the part of line "${b.id}" that stays`, spec.mode === "twoDist" ? "second" : spec.mode === "distAngle" ? "angle" : "first");

  const atA = add(X, mul(outA, legA));
  const atB = add(X, mul(outB, legB));
  const newA = tA + (sA * legA) / lenA;
  const newB = tB + (sB * legB) / lenB;
  return {
    ok: true,
    plan: {
      corner: X,
      a: cutOf(newA, atA, sA > 0 ? "after" : "before", sA > 0 ? newA < 0 : newA > 1),
      b: cutOf(newB, atB, sB > 0 ? "after" : "before", sB > 0 ? newB < 0 : newB > 1),
      legA,
      legB,
      outA,
      outB,
      angleRad,
    },
  };
}

/** The chamfers of several corners, one after the other on the geometry the earlier ones leave (see planFillets). */
export function planChamfers(
  geometry: (id: string) => CurveGeom | null,
  corners: readonly CornerRequest[],
  spec: ChamferSpec,
): ChamferResult[] {
  const now = new Map<string, CurveGeom>();
  const geomOf = (id: string): CurveGeom | null => now.get(id) ?? geometry(id);
  return corners.map((c) => {
    const ga = geomOf(c.a);
    const gb = geomOf(c.b);
    if (!ga || !gb) return { ok: false as const, error: new Invalid(`The sketch has no curve "${!ga ? c.a : c.b}".`), field: null };
    const result = planChamfer({ id: c.a, geom: ga, pick: c.pickA }, { id: c.b, geom: gb, pick: c.pickB }, spec);
    if (result.ok) {
      now.set(c.a, keptGeometry(ga, result.plan.a));
      now.set(c.b, keptGeometry(gb, result.plan.b));
    }
    return result;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Blend curve between two ends

export interface BlendEnd {
  readonly geom: CurveGeom;
  readonly end: "start" | "end";
}

export interface BlendPlan {
  /** The four poles of the cubic curve, first and last at the two ends. */
  readonly poles: readonly [Pt, Pt, Pt, Pt];
  /** The unit direction each curve leaves its end in, going on past it (the way the blend curve starts). */
  readonly outA: Pt;
  readonly outB: Pt;
}

/** The point and the outward direction (going on past the end) of a curve at one of its ends. */
export function endOutward(g: CurveGeom, end: "start" | "end"): { at: Pt; out: Pt } {
  const r = parameterRange(g);
  const t = end === "start" ? r.lo : r.hi;
  const d = tangentAt(g, t);
  return { at: pointAt(g, t), out: end === "start" ? mul(d, -1) : d };
}

/**
 * The blend curve between two curve ends with the tangent direction of each curve at its end (G1): a cubic with four poles, the first and last at
 * the ends, the two between on the tangents at a third of the distance between the ends. Two degrees of freedom stay (how far each pole is out).
 * The poles are set by the tangents and the distance of the ends alone, never by a bisector and never by a surface (patent rule of the blend curve).
 * Throws Invalid when the two ends lie at one place (pointsSame).
 */
export function planBlend(a: BlendEnd, b: BlendEnd): BlendPlan {
  const ea = endOutward(a.geom, a.end);
  const eb = endOutward(b.geom, b.end);
  const chord = dist(ea.at, eb.at);
  if (!(chord > MIN_LEG_MM)) throw new Invalid("The two ends lie at one place: there is nothing to blend between them.", "pointsSame");
  const third = chord / 3;
  return {
    poles: [ea.at, add(ea.at, mul(ea.out, third)), add(eb.at, mul(eb.out, third)), eb.at],
    outA: ea.out,
    outB: eb.out,
  };
}

/** Samples of the cubic of a blend plan, for the preview. */
export function blendSamples(plan: BlendPlan, n = 48): Pt[] {
  const [p0, p1, p2, p3] = plan.poles;
  const out: Pt[] = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const s = 1 - t;
    out.push([
      s * s * s * p0[0] + 3 * s * s * t * p1[0] + 3 * s * t * t * p2[0] + t * t * t * p3[0],
      s * s * s * p0[1] + 3 * s * s * t * p1[1] + 3 * s * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

/** The geometry of a curve of the sketch for the tools and modules: own curves and the fixed ones of a face. */
export const geometryReader = (s: GeometrySource) => (id: string): CurveGeom | null => curveGeometry(s, id);
