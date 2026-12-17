// A spline: either a fit point spline (the curve passes through points the user placed, with natural ends) or a control point spline (the
// points are the poles that pull the curve). Both are the document's SketchSpline: a clamped B-spline, not rational, or a closed one (periodic).
//
// Fit point spline: cubic, one knot per fit point at the running chord length in mm, one fit point per knot. Its poles are two more than its
// fit points; the first and the last pole are the first and the last fit point themselves (the same point ids), the others are inner
// points of the curve that the user neither sees nor picks. The start values of those inner poles come from the natural interpolation
// (spline-math.ts): the solver only keeps a spline where it is, so the first shape must already be the right one. An end that another
// curve holds tangent has no natural end condition (startTangent / endTangent "free", set by the normaliser below); its direction comes
// from that curve. A cut end (trim, break) has none either, for good: the piece keeps the bend it had there, so its mark is "cut" and no
// tangent has to hold it. There are no handles at inner fit points.
//
// Control point spline: the points are the poles; the curve starts at the first and ends at the last. Degree 2 to 5 (default 3, less when
// there are fewer poles); the knots are uniform, so they depend on no position.
//
// Closed spline: the curve runs on from the last point back to the first and is smooth there too (the same direction and the same bending on both
// sides), so it has no start and no end: no point is stored twice, nothing about it is natural, free or cut, and no tangent or curvature
// constraint can hold an end of it. A closed fit point spline has one knot more than fit points (the last one names the first point again, one
// round later) and exactly as many poles as fit points, all of them inner points of the curve. A closed control point spline has uniform knots.
//
// What deleting a point does to a spline (the removal hook below) and what the normaliser does after every change are part of the shape:
//   - A point that is an end of the spline takes the whole spline with it (a tangent or coincident constraint may hold that end).
//   - A control point or fit point inside the spline falls out of it and the spline goes on over the points left, as long as it keeps
//     enough of them (three poles, two fit points, three of either in a closed spline); a fit point spline then gets its inner poles re-interpolated by the normaliser.
//   - An inner pole of a fit point spline is no choice of the user: deleting one by id (a command) removes the spline.
//   - A spline that is tied to others as a mirror image or a pattern copy (the engine wants them all built the same) loses the point at the
//     same place in every one of them, whichever one the deletion started at; the copies keep their tie.
import { array, boolean, number, object, oneOf, optional, point } from "../../commands/params.ts";
import { curvePoints } from "../../document/sketch-elements.ts";
import { copyGroups } from "../sketch-relations.ts";
import { curveJoint, endPointsOf, JoinedPoints } from "../sketch-joints.ts";
import type { Fate, RemovalHook } from "../sketch-removal.ts";
import type { SketchData, SketchPoint, SketchSpline } from "../../document/types.ts";
import type { CurvePieceSpec, SplitResult } from "../curve-rewrite.ts";
import type { PointInput } from "../editors.ts";
import type { ModifyDraft } from "../sketch-modify.ts";
import type { Normalizer } from "../sketch-normalize.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";
import {
  chordKnots,
  closedControlDegree,
  closedControlKnots,
  closedKnots,
  closedMults,
  controlDegree,
  controlKnots,
  fitMults,
  fitPoleCount,
  fitResidual,
  FIT_DEGREE,
  interpolateClosed,
  interpolateNatural,
  MIN_CLOSED_POINTS,
  type FreeEnds,
  type Vec,
} from "../spline-math.ts";

/** The degrees a control point spline may have (the document allows 2 to 5). */
export const DEGREES: readonly [number, number] = [2, 5];
/** Fewest points: a fit point spline needs two, a control point spline three (degree 2). */
export const MIN_FIT_POINTS = 2;
export const MIN_CONTROL_POINTS = 3;
/** A fit point spline whose inner poles miss a fit point by more than this (mm) is re-interpolated by the normaliser. */
export const STALE_MM = 1e-5;

export type SplineShapeInput =
  | { kind: "fit"; points: PointInput[]; closed?: boolean; construction?: boolean }
  | { kind: "control"; points: PointInput[]; closed?: boolean; degree?: number; construction?: boolean };

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    spline: SplineShapeInput;
  }
}

// ---------------------------------------------------------------------------------------------------- the shape

function distinctIds(ids: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Invalid("The points of a spline must all be different points of the sketch.", "pointsSame");
    seen.add(id);
  }
}

/** A closed spline has at least three points, of either kind. */
function enoughToClose(points: readonly unknown[]): void {
  if (points.length < MIN_CLOSED_POINTS) throw new Invalid(`A closed spline needs at least ${MIN_CLOSED_POINTS} points, got ${points.length}.`, "splineFewClosed", { min: MIN_CLOSED_POINTS, got: points.length });
}

/** The fit entries of a closed spline through these points: one per knot, the last knot names the first point again. */
const closedFit = (ids: readonly string[]): { point: string; knot: number }[] => [...ids, ids[0]!].map((point, knot) => ({ point, knot }));

function buildFit(draft: Parameters<ShapeModule<"spline">["build"]>[0], points: PointInput[], closed: boolean, construction: boolean): void {
  if (closed) enoughToClose(points);
  if (points.length < MIN_FIT_POINTS) throw new Invalid(`A fit point spline needs at least ${MIN_FIT_POINTS} points, got ${points.length}.`, "splineFewFit", { min: MIN_FIT_POINTS, got: points.length });
  const ids = points.map((p) => draft.point(p));
  distinctIds(ids);
  const at = ids.map((id) => draft.position(id));
  let knots: number[];
  let solved: Vec[];
  try {
    knots = closed ? closedKnots(at) : chordKnots(at);
    solved = closed ? interpolateClosed(at, knots) : interpolateNatural(at, knots);
  } catch (e) {
    throw new Invalid(e instanceof RangeError ? e.message : "The fit points do not make a spline.", "splineNoFit");
  }
  if (closed) {
    draft.spline({ degree: FIT_DEGREE, poles: solved.map((p) => draft.newPoint(p.x, p.y)), knots, mults: closedMults(ids.length), periodic: true, fit: closedFit(ids) }, { construction });
    return;
  }
  // The inner poles are hidden points; the first and the last pole are the first and the last fit point.
  const inner = solved.slice(1, solved.length - 1).map((p) => draft.newPoint(p.x, p.y));
  draft.spline(
    { degree: FIT_DEGREE, poles: [ids[0]!, ...inner, ids[ids.length - 1]!], knots, mults: fitMults(ids.length), fit: ids.map((point, knot) => ({ point, knot })) },
    { construction },
  );
}

function buildControl(draft: Parameters<ShapeModule<"spline">["build"]>[0], points: PointInput[], closed: boolean, asked: number | undefined, construction: boolean): void {
  if (asked !== undefined && (!Number.isInteger(asked) || asked < DEGREES[0] || asked > DEGREES[1])) throw new Invalid(`The degree of a spline is a whole number from ${DEGREES[0]} to ${DEGREES[1]}, got ${asked}.`);
  if (closed) enoughToClose(points);
  if (points.length < MIN_CONTROL_POINTS) throw new Invalid(`A control point spline needs at least ${MIN_CONTROL_POINTS} points, got ${points.length}.`, "splineFewControl", { min: MIN_CONTROL_POINTS, got: points.length });
  const ids = points.map((p) => draft.point(p));
  distinctIds(ids);
  if (closed) {
    draft.spline({ degree: closedControlDegree(ids.length, asked), poles: ids, ...closedControlKnots(ids.length), periodic: true }, { construction });
    return;
  }
  const degree = controlDegree(ids.length, asked);
  const { knots, mults } = controlKnots(ids.length, degree);
  draft.spline({ degree, poles: ids, knots, mults }, { construction });
}

// ---------------------------------------------------------------------------------------------------- what a spline of this file is

/** A closed spline whose every knot is simple: one pole per knot of its round, so a point can fall out of it and it stays smooth. */
const isClosedSimple = (n: SketchSpline): boolean => n.periodic === true && n.mults.every((m) => m === 1);

/** A control point spline with the uniform knots this file gives it (a piece that was cut, a projected or an offset curve has others). */
export function isRegularControl(n: SketchSpline): boolean {
  if (n.fit) return false;
  const open = n.poles.length > n.degree ? controlKnots(n.poles.length, n.degree) : null;
  const made = n.periodic ? closedControlKnots(n.poles.length) : open;
  return made !== null && made.knots.length === n.knots.length && made.knots.every((k, i) => k === n.knots[i]) && made.mults.every((m, i) => m === n.mults[i]);
}

/** The different fit points of a fit point spline in order (a closed one names its first point twice). */
export const fitPointsOf = (n: SketchSpline): string[] => (n.fit ?? []).slice(0, n.periodic ? -1 : undefined).map((f) => f.point);

/**
 * A fit point spline of the shape this file makes: cubic, simple inner knots, one knot per fit point. Open: two inner poles more than fit points.
 * Closed: every knot simple, the last one names the first fit point again, as many poles as different fit points.
 */
export function isRegularFit(n: SketchSpline): boolean {
  const fit = n.fit;
  if (!fit || n.degree !== FIT_DEGREE || fit.length < MIN_FIT_POINTS) return false;
  if (n.periodic) {
    const points = fit.length - 1;
    return (
      points >= MIN_CLOSED_POINTS &&
      n.knots.length === points + 1 &&
      isClosedSimple(n) &&
      n.poles.length === points &&
      fit.every((f, i) => f.knot === i) &&
      fit[0]!.point === fit[points]!.point
    );
  }
  const m = fit.length;
  const mults = fitMults(m);
  return (
    n.knots.length === m &&
    n.mults.length === m &&
    n.mults.every((v, i) => v === mults[i]) &&
    n.poles.length === fitPoleCount(m) &&
    fit.every((f, i) => f.knot === i) &&
    n.poles[0] === fit[0]!.point &&
    n.poles[n.poles.length - 1] === fit[m - 1]!.point
  );
}

// ---------------------------------------------------------------------------------------------------- closed and open (sketch-modify/spline-close.ts)

/** A spline in its other form: the spline, the places of its inner poles (points it had already), and the inner poles it no longer needs. */
export interface Reformed {
  spline: SketchSpline;
  poles: { id: string; at: Vec }[];
  unused: string[];
}

/** The inner poles of a fit point spline: every pole that is none of its fit points. */
const innerPolesOf = (n: SketchSpline): string[] => {
  const fit = new Set(n.fit?.map((f) => f.point));
  return n.poles.filter((p) => !fit.has(p));
};

/**
 * The open spline `n` closed over `points` (its points in order, lying at `at`). Poles are reused: a closed fit point spline has as many as fit
 * points, an open one two more, its two ends among them, so closing needs no new point. A closed control point spline has the degree 3 at
 * least: with the degree 2 the bending would jump from piece to piece.
 */
export function closedSpline(n: SketchSpline, points: readonly string[], at: readonly Vec[]): Reformed {
  const { startTangent: _start, endTangent: _end, ...rest } = n;
  if (!n.fit) return { spline: { ...rest, degree: closedControlDegree(points.length, Math.max(FIT_DEGREE, n.degree)), poles: [...points], ...closedControlKnots(points.length), periodic: true }, poles: [], unused: [] };
  const inner = innerPolesOf(n);
  const poles = inner.slice(0, points.length);
  const knots = closedKnots(at);
  const solved = interpolateClosed(at, knots);
  return { spline: { ...rest, poles, knots, mults: closedMults(points.length), periodic: true, fit: closedFit(points) }, poles: poles.map((id, i) => ({ id, at: solved[i]! })), unused: inner.slice(points.length) };
}

/** The closed spline `n` opened: from the first to the last of `points` (its points in order, lying at `at`), with natural ends when it has fit points. */
export function openSpline(n: SketchSpline, points: readonly string[], at: readonly Vec[]): Reformed {
  const { periodic: _closed, ...rest } = n;
  if (!n.fit) {
    const degree = controlDegree(points.length, n.degree);
    return { spline: { ...rest, degree, poles: [...points], ...controlKnots(points.length, degree) }, poles: [], unused: [] };
  }
  const inner = innerPolesOf(n);
  const knots = chordKnots(at);
  const solved = interpolateNatural(at, knots);
  return {
    spline: { ...rest, poles: [points[0]!, ...inner, points[points.length - 1]!], knots, mults: fitMults(points.length), fit: points.map((point, knot) => ({ point, knot })) },
    poles: inner.map((id, i) => ({ id, at: solved[i + 1]! })),
    unused: [],
  };
}

// ---------------------------------------------------------------------------------------------------- removal

const gone = (removed: ReadonlySet<string>, id: string): boolean => removed.has(id);

/**
 * What the deleted points do to one spline: nothing, the whole curve goes, or the points at these places fall out and the curve goes on
 * (a fit point spline: indices into its fit points; a control point spline: indices into its poles).
 */
type Change = "keep" | "remove" | { readonly drop: ReadonlySet<number> };

function changeOf(n: SketchSpline, removed: ReadonlySet<string>): Change {
  if (!curvePoints.splines(n).some((p) => gone(removed, p))) return "keep";
  if (n.periodic) {
    // It has no end, so every point of it can fall out alike. An inner pole of a fit point spline is no choice of the user (see below).
    if (n.fit ? !isRegularFit(n) || n.poles.some((p) => gone(removed, p)) : !isClosedSimple(n)) return "remove";
    const points = n.fit ? fitPointsOf(n) : n.poles;
    const drop = new Set(points.flatMap((p, i) => (gone(removed, p) ? [i] : [])));
    return points.length - drop.size < MIN_CLOSED_POINTS ? "remove" : { drop };
  }
  const last = n.poles.length - 1;
  // An end holds tangent and coincident constraints and a curve that starts there; without it nothing is left to keep.
  if (gone(removed, n.poles[0]!) || gone(removed, n.poles[last]!)) return "remove";
  if (n.fit) {
    const fitIds = new Set(n.fit.map((f) => f.point));
    // An inner pole is no point the user can choose; a command that deletes one removes the curve.
    if (n.poles.some((p, i) => i > 0 && i < last && !fitIds.has(p) && gone(removed, p))) return "remove";
    if (!isRegularFit(n)) return "remove";
    const drop = new Set(n.fit.flatMap((f, i) => (gone(removed, f.point) ? [i] : [])));
    return n.fit.length - drop.size < MIN_FIT_POINTS ? "remove" : { drop };
  }
  const drop = new Set(n.poles.flatMap((p, i) => (gone(removed, p) ? [i] : [])));
  return n.poles.length - drop.size < MIN_CONTROL_POINTS ? "remove" : { drop };
}

/** The spline without the points at these places (see Change). */
function withoutPlaces(n: SketchSpline, drop: ReadonlySet<number>): SketchSpline {
  if (n.periodic) return closedWithoutPlaces(n, drop);
  if (n.fit) {
    const last = n.poles.length - 1;
    const kept = n.fit.filter((_, i) => !drop.has(i));
    // The knots of the fit points left stay (the chord from neighbour to neighbour is the sum of the two chords); the inner pole of every
    // dropped fit point goes with it, the rest stays where it is until the normaliser re-interpolates them.
    return {
      ...n,
      poles: n.poles.filter((_, j) => !(j >= 2 && j <= last - 1 && drop.has(j - 1))),
      knots: n.knots.filter((_, i) => !drop.has(i)),
      mults: fitMults(kept.length),
      fit: kept.map((f, knot) => ({ point: f.point, knot })),
    };
  }
  const poles = n.poles.filter((_, i) => !drop.has(i));
  const degree = controlDegree(poles.length, n.degree);
  const { knots, mults } = controlKnots(poles.length, degree);
  return { ...n, degree, poles, knots, mults };
}

function closedWithoutPlaces(n: SketchSpline, drop: ReadonlySet<number>): SketchSpline {
  if (!n.fit) {
    const poles = n.poles.filter((_, i) => !drop.has(i));
    return { ...n, degree: closedControlDegree(poles.length, n.degree), poles, ...closedControlKnots(poles.length) };
  }
  const count = n.poles.length;
  const ids = fitPointsOf(n);
  const kept = ids.map((_, i) => i).filter((i) => !drop.has(i));
  // The knots of the points left stay; the round starts at the first of them and ends there one period later. Pole i + 1 is the one at point i
  // (interpolateClosed), so each point left keeps its pole; the normaliser then re-interpolates them.
  const period = n.knots[count]! - n.knots[0]!;
  const poles = new Array<string>(kept.length);
  kept.forEach((i, k) => (poles[(k + 1) % kept.length] = n.poles[(i + 1) % count]!));
  return { ...n, poles, knots: [...kept.map((i) => n.knots[i]!), n.knots[kept[0]!]! + period], mults: closedMults(kept.length), fit: closedFit(kept.map((i) => ids[i]!)) };
}

/** The point at a place of the spline (see Change). */
const pointAt = (n: SketchSpline, place: number): string | undefined => (n.fit ? n.fit[place]?.point : n.poles[place]);

/** The shape of a spline as far as a place means the same in all of them: splines with one key can lose the same places. */
const structureKey = (n: SketchSpline): string => `${n.periodic ? "closed " : ""}${n.fit ? "fit" : "control"}/${n.degree}/${n.poles.length}/${n.fit?.length ?? 0}`;

const splineRemoval: RemovalHook<SketchSpline> = {
  fate(n, removed): Fate<SketchSpline> {
    const change = changeOf(n, removed);
    if (change === "keep" || change === "remove") return change;
    return { replace: withoutPlaces(n, change.drop) };
  },
  /**
   * A spline that is a mirror image or a pattern copy of another (or the source of one) stays tied to it, and the engine wants all of them
   * built the same: same poles, knots, multiplicities and fit points. So a point that falls out of one falls out of all of them at the same
   * place, whichever one the deletion started at; the point at that place in each of the others is deleted with it, and each spline then
   * loses it by the rule above. A spline that goes whole (an end deleted, too few points left) takes no other with it: its copies stay as
   * the plain splines they have become once the tie is gone.
   */
  together(sketch, removed): readonly string[] {
    const byId = new Map((sketch.splines ?? []).map((n) => [n.id, n] as const));
    const out: string[] = [];
    for (const ids of copyGroups(sketch)) {
      const members = ids.flatMap((id) => byId.get(id) ?? []);
      const byStructure = new Map<string, SketchSpline[]>();
      for (const n of members) byStructure.set(structureKey(n), [...(byStructure.get(structureKey(n)) ?? []), n]);
      for (const same of byStructure.values()) {
        const alive = same.filter((n) => changeOf(n, removed) !== "remove");
        const places = new Set<number>();
        for (const n of alive) {
          const change = changeOf(n, removed);
          if (typeof change === "object") for (const place of change.drop) places.add(place);
        }
        for (const n of alive) {
          for (const place of places) {
            const id = pointAt(n, place);
            if (id !== undefined && !removed.has(id)) out.push(id);
          }
        }
      }
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------------- normalisers

/**
 * Which ends of each spline another curve holds tangent. A tangent is held at ONE joint of the two curves (the engine's rule, model/sketch-joints.ts:
 * two curves that meet at both ends, a D-shape of an arc and a spline, are held at one of them), so only the spline's end at that joint is
 * marked; the other end keeps its natural end condition, as it does in the solver.
 */
export function tangentEnds(s: SketchData): Map<string, { start: boolean; end: boolean }> {
  const out = new Map<string, { start: boolean; end: boolean }>();
  const tangents = s.constraints.filter((c) => c.kind === "tangent" && c.refs.length === 2);
  if (tangents.length === 0 || !s.splines?.length) return out;
  const joined = new JoinedPoints(s);
  for (const c of tangents) {
    const [first, second] = [c.refs[0]!, c.refs[1]!];
    const joint = curveJoint(s, first, second, joined);
    if (!joint) continue;
    for (const [mine, end] of [[first, joint.first], [second, joint.second]] as const) {
      const spline = s.splines.find((n) => n.id === mine);
      const ends = spline ? endPointsOf(s, spline.id) : null;
      if (!spline || !ends) continue;
      const now = out.get(spline.id) ?? { start: false, end: false };
      if (end === ends[0]) now.start = true;
      else if (end === ends[1]) now.end = true;
      out.set(spline.id, now);
    }
  }
  return out;
}

/**
 * The source a spline is a copy of: the first reference of a symmetric constraint that names it second (a mirror of a curve), or the source
 * of the same place in a pattern instance it is a copy in. Null for a spline that is no copy.
 */
function sourceOf(s: SketchData, id: string): string | null {
  for (const c of s.constraints) {
    if (c.kind === "symmetric" && c.refs.length === 3 && c.refs[1] === id && s.splines?.some((n) => n.id === c.refs[0])) return c.refs[0]!;
  }
  for (const p of s.patterns ?? []) {
    for (const instance of p.instances) {
      const k = instance.copies.indexOf(id);
      if (k >= 0 && p.sources[k] !== undefined) return p.sources[k];
    }
  }
  return null;
}

/** How the natural end condition of an end is left out: held by a tangent ("free", comes and goes with the tangent) or cut ("cut", stays). */
export type EndMark = "free" | "cut";

/**
 * The mark each end of every spline has to carry, whatever its field says now. An end that was cut keeps "cut" (the bend it had there is its
 * shape; no tangent holds it and none may take it away), an end another curve holds tangent is "free" (and natural again when the tangent
 * goes), every other end has none. A copy (a mirror image or a pattern copy) has the marks of its source instead, whatever holds the copy
 * itself: the engine checks that the source and the copy have the same free ends (start stays start, the poles keep their order). A copy of
 * a copy follows the first source.
 */
export function endMarks(s: SketchData): Map<string, { start: EndMark | undefined; end: EndMark | undefined }> {
  const held = tangentEnds(s);
  const own = (n: SketchSpline): { start: EndMark | undefined; end: EndMark | undefined } => {
    const h = held.get(n.id);
    return { start: n.startTangent === "cut" ? "cut" : h?.start ? "free" : undefined, end: n.endTangent === "cut" ? "cut" : h?.end ? "free" : undefined };
  };
  const byId = new Map((s.splines ?? []).map((n) => [n.id, n] as const));
  const out = new Map<string, { start: EndMark | undefined; end: EndMark | undefined }>();
  const resolve = (id: string, seen: ReadonlySet<string>): { start: EndMark | undefined; end: EndMark | undefined } => {
    const source = sourceOf(s, id);
    if (source !== null && !seen.has(source)) return resolve(source, new Set([...seen, id]));
    const n = byId.get(id);
    return n ? own(n) : { start: undefined, end: undefined };
  };
  for (const n of s.splines ?? []) out.set(n.id, resolve(n.id, new Set()));
  return out;
}

/** Which ends of each spline are free of the natural end condition, for whatever reason (see endMarks). */
export function freeEnds(s: SketchData): Map<string, { start: boolean; end: boolean }> {
  return new Map([...endMarks(s)].map(([id, m]) => [id, { start: m.start !== undefined, end: m.end !== undefined }] as const));
}

/**
 * An end without its natural end condition says so: startTangent / endTangent "free" where another curve holds it tangent, "cut" where the
 * curve was cut (see endMarks). Every other end, and every spline that is no open fit point spline, has none of these fields. The same sketch
 * comes back when nothing has to change.
 */
const endsNormalizer: Normalizer = {
  id: "spline.ends",
  run(sketch) {
    if (!sketch.splines?.length) return sketch;
    const marks = endMarks(sketch);
    let changed = false;
    const splines = sketch.splines.map((n) => {
      const open = n.fit !== undefined && !n.periodic;
      const start = open ? marks.get(n.id)?.start : undefined;
      const end = open ? marks.get(n.id)?.end : undefined;
      if (n.startTangent === start && n.endTangent === end) return n;
      changed = true;
      const { startTangent: _start, endTangent: _end, ...rest } = n;
      return { ...rest, ...(start ? { startTangent: start } : {}), ...(end ? { endTangent: end } : {}) };
    });
    return changed ? { ...sketch, splines } : sketch;
  },
};

/**
 * The pieces of a cut curve and of every curve that changed with it (SplitResult), after splitCurve: the cut ends of a fit point spline are marked
 * "cut" instead of "free" (splitCurve writes "free", which the normaliser takes away again as soon as no tangent holds the end: the curve would
 * then bend to its natural end and change its form). Ends that are the curve's own old ends keep the mark they had.
 * `pieces` are the specs the cut was made with, in the order of the result.
 */
export function markCutEnds(draft: ModifyDraft, pieces: readonly CurvePieceSpec[], result: SplitResult): void {
  for (const ids of [result.pieces, ...result.copies.values()]) {
    ids.forEach((id, k) => {
      const spec = pieces[k];
      const n = draft.sketch.splines?.find((x) => x.id === id);
      if (!spec || !n?.fit || n.periodic) return;
      const startTangent = spec.from.at === "cut" ? ("cut" as const) : n.startTangent;
      const endTangent = spec.to.at === "cut" ? ("cut" as const) : n.endTangent;
      if (startTangent === n.startTangent && endTangent === n.endTangent) return;
      const { startTangent: _s, endTangent: _e, ...rest } = n;
      draft.replace({ ...rest, ...(startTangent ? { startTangent } : {}), ...(endTangent ? { endTangent } : {}) });
    });
  }
}

/**
 * A fit point spline whose inner poles no longer carry it through its fit points (a fit point was deleted, or the poles were made for other
 * knots) gets them again from the natural interpolation over its fit points (a closed one from the closed interpolation), with the knots it has. An end that is free keeps its pole
 * next to the end. A spline the solver has solved misses its fit points by no more than rounding, so it is left alone. The same sketch
 * comes back when nothing has to change.
 */
const refitNormalizer: Normalizer = {
  id: "spline.refit",
  run(sketch) {
    if (!sketch.splines?.some((n) => n.fit)) return sketch;
    const at = new Map<string, SketchPoint>(sketch.points.map((p) => [p.id, p]));
    const moved = new Map<string, Vec>();
    for (const n of sketch.splines) {
      if (!isRegularFit(n)) continue;
      const fit = n.fit!.map((f) => at.get(f.point));
      const poles = n.poles.map((id) => at.get(id));
      if (fit.some((p) => !p) || poles.some((p) => !p)) continue;
      const data = { degree: n.degree, poles: poles as Vec[], knots: n.knots, mults: n.mults, ...(n.periodic ? { periodic: true } : {}) };
      if (fitResidual(data, (fit as Vec[]).map((point, knot) => ({ point, knot }))) <= STALE_MM) continue;
      const free: FreeEnds = {};
      if (n.startTangent !== undefined) free.start = poles[1]!;
      if (n.endTangent !== undefined) free.end = poles[poles.length - 2]!;
      try {
        if (n.periodic) {
          interpolateClosed((fit as Vec[]).slice(0, -1), n.knots).forEach((p, i) => moved.set(n.poles[i]!, p));
          continue;
        }
        const solved = interpolateNatural(fit as Vec[], n.knots, free);
        for (let i = 1; i < solved.length - 1; i += 1) moved.set(n.poles[i]!, solved[i]!);
      } catch {
        // Fit points that cannot be interpolated (two on one place): the spline stays as it is and the engine says what is wrong.
      }
    }
    if (moved.size === 0) return sketch;
    return { ...sketch, points: sketch.points.map((p) => (moved.has(p.id) ? { ...p, x: moved.get(p.id)!.x, y: moved.get(p.id)!.y } : p)) };
  },
};

const spline: ShapeModule<"spline"> = {
  id: "spline",
  step: "spline",
  build(draft, input) {
    const construction = input.construction ?? false;
    const closed = input.closed ?? false;
    if (input.kind === "fit") buildFit(draft, input.points, closed, construction);
    else buildControl(draft, input.points, closed, input.degree, construction);
  },
  removal: { spline: splineRemoval },
  normalize: [endsNormalizer, refitNormalizer],
  command: defineShapeCommand({
    params: object({
      kind: oneOf(["fit", "control"], { description: "fit: the curve passes through the points, with natural ends (bending zero at the start and the end). control: the points are the poles that pull the curve; it starts at the first and ends at the last." }),
      points: array(point(), { minItems: MIN_FIT_POINTS, description: "The points in order along the curve: at least 2 for fit, at least 3 for control and for a closed spline (the first point is not repeated at the end)." }),
      closed: optional(boolean({ description: "The curve runs on from the last point back to the first and is smooth there too; it has no ends (default false)." })),
      degree: optional(number({ integer: true, min: DEGREES[0], max: DEGREES[1], description: "Control point spline only: the degree, 2 to 5 (default 3; less when there are fewer points)." })),
      construction: optional(boolean({ description: "A construction spline belongs to no profile (default false)." })),
    }),
    input: (p) =>
      p.kind === "fit"
        ? { kind: "fit", points: p.points, ...(p.closed ? { closed: true } : {}), ...(p.construction !== undefined ? { construction: p.construction } : {}) }
        : { kind: "control", points: p.points, ...(p.closed ? { closed: true } : {}), ...(p.degree !== undefined ? { degree: p.degree } : {}), ...(p.construction !== undefined ? { construction: p.construction } : {}) },
  }),
};

export default spline;
