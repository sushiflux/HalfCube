// Broken-out places of a view: inside an outline the parts are opened down to a depth, and the rest of the view stays as it is. Here a drawn line becomes an outline, outline
// and depth follow the part, and what the engine is asked and what it found is checked, so that nothing is shown that was not cut. Coordinates are mm of the model in the
// picture of the view, u to the right and v up; a depth counts along the sight, towards the eye. Pure functions.
import type { PlainViewKind } from "../document/drawings.ts";
import { linesMeet, outlineIssue } from "../document/outline.ts";
import type { DrawingBrokenOut, DrawingViewPoint, Vec3 } from "../document/types.ts";
import { MAX_DRAWING_OUTLINE_POINTS, type DrawingAnchorResult, type DrawingShape } from "../engine/generated/protocol.ts";
import { pointsAlong } from "./clip.ts";
import type { FlatCurve, FlatPoint, SectionLines } from "./curves.ts";
import { PdfError } from "./pdf/syntax.ts";
import { viewRequestOf } from "./requests.ts";
import { follow, heldPoint, type HoldState, type SectionRequest } from "./section.ts";
import { basisOf, toView, type ViewBasis } from "./viewspace.ts";

// ------------------------------------------------------------------------------------------------ the outline

/** How far the outline may leave the line that was drawn, in mm of paper. */
const OUTLINE_NEAR = 0.3;
/** Two corners nearer than this, in mm of the model, are one. */
const SAME = 1e-6;

/** How far a point lies from the line between two others. */
function distance(p: DrawingViewPoint, a: DrawingViewPoint, b: DrawingViewPoint): number {
  const du = b.u - a.u, dv = b.v - a.v, long = du * du + dv * dv;
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((p.u - a.u) * du + (p.v - a.v) * dv) / long));
  return Math.hypot(p.u - a.u - t * du, p.v - a.v - t * dv);
}

/** The points of a closed line that are needed so that no other one lies further than `near` from it. */
function fewer(points: readonly DrawingViewPoint[], near: number): DrawingViewPoint[] {
  const n = points.length, at = (i: number): DrawingViewPoint => points[i % n]!, keep = new Set([0]);
  let far = 0;
  points.forEach((p, i) => {
    if (Math.hypot(p.u - at(0).u, p.v - at(0).v) > Math.hypot(at(far).u - at(0).u, at(far).v - at(0).v)) far = i;
  });
  keep.add(far);
  const open: [number, number][] = [[0, far], [far, n]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [from, to] = next;
    let worst = from, off = near;
    for (let i = from + 1; i < to; i++) {
      const d = distance(at(i), at(from), at(to));
      if (d > off) [worst, off] = [i, d];
    }
    if (worst === from) continue;
    keep.add(worst);
    open.push([from, worst], [worst, to]);
  }
  return points.filter((_, i) => keep.has(i));
}

export type OutlineResult = { readonly outline: DrawingViewPoint[] } | { readonly issue: "crosses" | "flat" };

/**
 * The outline of a drawn line, or of points put down one by one: with as few corners as the line allows on paper and never more than a drawing holds. This very outline is
 * cut and drawn. `factor`: mm of paper per mm of the model.
 */
export function outlineOf(drawn: readonly DrawingViewPoint[], factor: number): OutlineResult {
  const points = drawn.filter((p, i) => i === 0 || Math.hypot(p.u - drawn[i - 1]!.u, p.v - drawn[i - 1]!.v) > SAME);
  while (points.length > 1 && Math.hypot(points[0]!.u - points.at(-1)!.u, points[0]!.v - points.at(-1)!.v) <= SAME) points.pop();
  if (points.length < 3) return { issue: "flat" };
  let near = OUTLINE_NEAR / factor, outline = fewer(points, near);
  while (outline.length > MAX_DRAWING_OUTLINE_POINTS) outline = fewer(points, (near *= 1.25));
  let issue = outline.length < 3 ? "flat" : outlineIssue(outline);
  // Leaving corners out can make a narrow place cross itself: then more of them stay, as long as there is room.
  for (let i = 0; issue !== null && i < 6; i++) {
    const finer = fewer(points, (near /= 2));
    if (finer.length > MAX_DRAWING_OUTLINE_POINTS) break;
    if (finer.length < 3) continue;
    outline = finer;
    issue = outlineIssue(outline);
  }
  return issue === null ? { outline: outline.map(({ u, v }) => ({ u, v })) } : { issue };
}

/** Whether a point that lies on no line of the outline lies in it. */
export const isIn = (outline: readonly DrawingViewPoint[], p: DrawingViewPoint): boolean =>
  outline.reduce((inside, a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return a.v > p.v !== b.v > p.v && p.u < a.u + ((p.v - a.v) / (b.v - a.v)) * (b.u - a.u) ? !inside : inside;
  }, false);

/** Whether two outlines overlap or touch, with the same steps as the engine (outlinesMeet in engine/src/drawing/outline.cpp). */
export function outlinesMeet(a: readonly DrawingViewPoint[], b: readonly DrawingViewPoint[]): boolean {
  if (a.some((p, i) => b.some((q, k) => linesMeet(p, a[(i + 1) % a.length]!, q, b[(k + 1) % b.length]!)))) return true;
  return isIn(a, b[0]!) || isIn(b, a[0]!);
}

// ------------------------------------------------------------------------------------------------ following the part

/**
 * How deep a corner, an edge or a face lies, for the bottom to go through it: the middle of a straight edge, the centre of a round one, the axis of a hole that runs across
 * the sight, a flat face seen straight on. Null for anything that lies at no one depth.
 */
export function depthOn(basis: ViewBasis, shape: DrawingShape): number | null {
  const deep = (p: Vec3): number => toView(basis, p).w;
  switch (shape.kind) {
    case "point":
      return deep(shape.at);
    case "line":
      return (deep(shape.start) + deep(shape.end)) / 2;
    case "circle":
      return deep(shape.center);
    case "cylinder":
      return Math.abs(deep(shape.axis)) < 1e-6 ? deep(shape.at) : null;
    case "plane":
      return Math.abs(Math.abs(deep(shape.normal)) - 1) < 1e-6 ? deep(shape.at) : null;
    case "range":
    case "other":
      return null;
  }
}

export interface FollowedBrokenOut {
  /** The place as it lies now; what hangs on something that is gone stays as it was last. */
  readonly brokenOut: DrawingBrokenOut;
  readonly outline: HoldState;
  readonly depth: HoldState;
}

/** The broken-out places after the model changed. `basis`: of their view. `answers`: one per anchor of the view, in the order of anchorsOfView. */
export function followBrokenOuts(list: readonly DrawingBrokenOut[], basis: ViewBasis, answers: readonly (DrawingAnchorResult | undefined)[]): FollowedBrokenOut[] {
  let held = 0, deep = list.filter((b) => b.hold).length;
  return list.map((b) => {
    const { hold, depthHold } = b, first = b.outline[0]!;
    const corner = hold ? follow(answers[held++], first, (shape) => heldPoint(basis, shape, hold, first)) : { at: first, state: "ok" as const };
    const depth = depthHold ? follow(answers[deep++], b.depth, (shape) => depthOn(basis, shape)) : { at: b.depth, state: "ok" as const };
    const du = corner.at.u - first.u, dv = corner.at.v - first.v;
    const moved = du === 0 && dv === 0 ? b : { ...b, outline: b.outline.map((p) => ({ u: p.u + du, v: p.v + dv })) };
    return { brokenOut: depth.at === b.depth ? moved : { ...moved, depth: depth.at }, outline: corner.state, depth: depth.state };
  });
}

// ------------------------------------------------------------------------------------------------ what the engine is asked, and what it found

/** From where to where all bodies together reach along the sight of one of the six sides. `low`, `high`: how far they reach along the axes of the model. */
export function sightReach(kind: PlainViewKind, low: Vec3, high: Vec3): [number, number] {
  const { towards } = basisOf(kind), ends = [low, high].map((p) => p.x * towards.x + p.y * towards.y + p.z * towards.z);
  return [Math.min(...ends), Math.max(...ends)];
}

/** overlap: it meets one before it in the list; noDepth: its bottom lies in front of or behind all parts. */
export interface BrokenOutIssue {
  readonly index: number;
  readonly issue: "overlap" | "noDepth";
}

/** What speaks against asking the engine for these places, as they lie now. Empty: nothing. `reach`: sightReach. */
export function brokenOutIssues(list: readonly DrawingBrokenOut[], reach: readonly [number, number]): BrokenOutIssue[] {
  return list.flatMap((b, index): BrokenOutIssue[] => [
    ...(list.slice(0, index).some((other) => outlinesMeet(other.outline, b.outline)) ? [{ index, issue: "overlap" as const }] : []),
    ...(b.depth > reach[0] + SAME && b.depth < reach[1] - SAME ? [] : [{ index, issue: "noDepth" as const }]),
  ]);
}

/** A broken-out place as it lies now; `issue`: why it is not opened. */
export interface PlacedBrokenOut extends FollowedBrokenOut {
  readonly issue?: BrokenOutIssue["issue"];
}

/** The broken-out places of a view as they are asked for and shown. `extent`: how far all bodies reach; without it nothing is said about the depths. */
export function placedBrokenOuts(list: readonly DrawingBrokenOut[], kind: PlainViewKind, answers: readonly (DrawingAnchorResult | undefined)[], extent: { readonly low: Vec3; readonly high: Vec3 } | undefined): PlacedBrokenOut[] {
  const followed = followBrokenOuts(list, basisOf(kind), answers);
  const issues = brokenOutIssues(followed.map((f) => f.brokenOut), extent ? sightReach(kind, extent.low, extent.high) : [-Infinity, Infinity]);
  return followed.map((f, i) => {
    const issue = issues.find((x) => x.index === i)?.issue;
    return issue ? { ...f, issue } : f;
  });
}

/** The part of the request that opens the bodies of a view at these places. `whole`: the bodies that stay whole, by their place in the list. */
export const brokenOutRequest = (kind: PlainViewKind, list: readonly DrawingBrokenOut[], whole: readonly number[] = []): SectionRequest => ({
  view: viewRequestOf(kind),
  along: basisOf(kind).right,
  legs: [],
  pockets: list.map((b) => ({ outline: b.outline.map(({ u, v }) => ({ u, v })), at: b.depth })),
  ...(whole.length ? { whole: [...whole] } : {}),
});

/** How far from an outline a line that was made along it can lie, in mm of the model. */
const ON_OUTLINE = 1e-3;

/** A point in the middle of a curve; null when it cannot be read. */
function middleOf(curve: FlatCurve): FlatPoint | null {
  if (curve.kind === "point") return curve.at;
  if (curve.kind === "line") return { x: (curve.start.x + curve.end.x) / 2, y: (curve.start.y + curve.end.y) / 2 };
  try {
    const points = pointsAlong(curve, 0.1);
    return points[Math.floor(points.length / 2)] ?? null;
  } catch (error) {
    if (error instanceof PdfError) return null;
    throw error;
  }
}

/**
 * The places that open nothing, by their number: no body has a cut face or an edge broken off there. None are named when the answer does not say it for certain: when it is
 * not whole, or when a body is gone altogether, which a place takes away that is larger than it. `bodies`: how many were asked for.
 */
export function emptyBrokenOuts(list: readonly DrawingBrokenOut[], lines: SectionLines, bodies: number): number[] {
  const there = new Set([...lines.lines.map((l) => l.entry), ...lines.areas.map((a) => a.entry)]);
  const unread = lines.trust === "none" || lines.doubts.some((d) => d.reason === "lineLost") || lines.leftOut.some((l) => l.reason === "cutFailed" || l.reason === "failed");
  if (unread || there.size + new Set(lines.leftOut.map((l) => l.entry)).size < bodies) return [];
  const made = lines.lines.flatMap((l) => (l.class === "cut" || l.class === "break" ? (middleOf(l.curve) ?? []) : [])).map((p) => ({ u: p.x, v: p.y }));
  return list.flatMap(({ outline }, index) =>
    made.some((p) => isIn(outline, p) || outline.some((a, i) => distance(p, a, outline[(i + 1) % outline.length]!) < ON_OUTLINE)) ? [] : [index],
  );
}
