// Where a clicked point goes: onto an existing point, onto the origin, onto a snap point of a curve (25, 50, 75 % of a line or
// arc, the quarter points of a circle, the ends of the axes of an ellipse), onto a curve, or free. Snapping only ever targets sketch geometry that exists
// (point, origin, curve, the snap points of a curve) plus the horizontal/vertical direction of the line being drawn; there is no
// snapping to the grid (the grid is only a display aid). The order is fixed: an existing point or the origin, then a snap point,
// then the curve itself. Pure functions.
import type { PointInput, SketchView } from "../../model/index.ts";
import { SKETCH_ORIGIN } from "../../document/types.ts";
import { isProjectedNonReference } from "./project/reference.ts";
import { DIRECTION_TOLERANCE_PX, matchDirection, type AutoKind, type DirectionCandidate } from "./auto-constraints.ts";
import { angleDeg, length, sub, type P } from "./geometry.ts";
import type { Pointer } from "./tool.ts";

/** "mark": a snap point on a projected arc (ellipse, elliptical arc, spline), which is only a position (a projected arc is no reference of constraints, so nothing is bound). */
export type AnchorKind = "free" | "point" | "origin" | "curve" | "mark";

/** A resolved position for a new point. */
export interface Anchor {
  kind: AnchorKind;
  input: PointInput;
  at: P;
  /** The existing point ("p3" or "@origin") for kinds point and origin. */
  ref?: string;
  /** The curve a new point lies on, for kind curve. */
  curve?: string;
}

const FREE = (at: P): Anchor => ({ kind: "free", input: { x: at[0], y: at[1] }, at });

export function anchorOf(pointer: Pointer, view: SketchView): Anchor {
  const hit = pointer.hit;
  if (hit?.kind === "point") {
    // Own points and the projected corners and centres of a sketch on a body face alike (the editor ties a new point to a
    // projected one with a coincident constraint).
    const p = view.points.find((q) => q.id === hit.id) ?? view.projected?.points.find((q) => q.id === hit.id);
    if (p) return { kind: "point", input: { snap: p.id }, at: [p.x, p.y], ref: p.id };
  }
  if (hit?.kind === "origin") return { kind: "origin", input: { snap: SKETCH_ORIGIN }, at: [0, 0], ref: SKETCH_ORIGIN };
  // A snap point of a curve beats the bare "on the curve" (the pointer is within the fixed pixel tolerance of it, decided by the layer).
  const mark = pointer.fraction?.active;
  if (pointer.fraction && mark) {
    if (isProjectedNonReference(pointer.fraction.kind, pointer.fraction.curve)) return { kind: "mark", input: { x: mark.u, y: mark.v }, at: [mark.u, mark.v] };
    return { kind: "curve", input: { x: mark.u, y: mark.v, onCurve: pointer.fraction.curve }, at: [mark.u, mark.v], curve: pointer.fraction.curve };
  }
  // The point lies on the curve and is bound to it: a line, circle, ellipse, elliptical arc, spline or conic, and an arc of the sketch itself.
  if ((hit?.kind === "line" || hit?.kind === "circle" || hit?.kind === "arc" || hit?.kind === "ellipse" || hit?.kind === "ellipseArc" || hit?.kind === "spline" || hit?.kind === "conic") && !isProjectedNonReference(hit.kind, hit.id)) {
    return { kind: "curve", input: { x: hit.u, y: hit.v, onCurve: hit.id }, at: [hit.u, hit.v], curve: hit.id };
  }
  // A projected arc, ellipse, elliptical arc or spline is no reference of constraints, and a text is none either: the point goes where
  // the pointer snapped onto it, free.
  if (hit?.kind === "arc" || hit?.kind === "ellipse" || hit?.kind === "ellipseArc" || hit?.kind === "spline" || hit?.kind === "text") return FREE([hit.u, hit.v]);
  return FREE(pointer.at);
}

/** An anchor for a point already in the sketch (a chain continues from the end point it just made). */
export function anchorOfPoint(view: SketchView, id: string): Anchor | null {
  const p = view.points.find((q) => q.id === id);
  return p ? { kind: "point", input: { snap: p.id }, at: [p.x, p.y], ref: p.id } : null;
}

/** How near (in screen px) the rubber band must be to the horizontal or vertical to be taken as exactly that; the same limit holds for the kinds of auto-constraints.ts. */
export { DIRECTION_TOLERANCE_PX };

export type Direction = "horizontal" | "vertical" | null;

/**
 * A free end point close to the horizontal or vertical through the start is that direction (hint "horizontal" or
 * "vertical"); the line then gets the constraint, not just a nearly horizontal position. Returns the direction and the
 * end point moved onto it.
 */
export function inferDirection(start: P, end: P, pxPerMm: number): { direction: Direction; end: P } {
  const d = sub(end, start);
  if (length(d) * pxPerMm < 2 * DIRECTION_TOLERANCE_PX) return { direction: null, end };
  const tol = DIRECTION_TOLERANCE_PX / pxPerMm;
  if (Math.abs(d[1]) <= tol) return { direction: "horizontal", end: [end[0], start[1]] };
  if (Math.abs(d[0]) <= tol) return { direction: "vertical", end: [start[0], end[1]] };
  return { direction: null, end };
}

/** What the free end of a line is taken onto: a direction (horizontal, vertical) or the direction of an auto-constraint (tangent, perpendicular, parallel to `ref`). */
export interface LineInference {
  kind: Exclude<Direction, null> | AutoKind;
  /** The end point moved onto the ideal line. */
  end: P;
  /** The line or curve a tangent, perpendicular or parallel names; absent for horizontal and vertical. */
  ref?: string;
}

/**
 * The inference for the free end of a line, in the order of preference: horizontal or vertical, then tangent, perpendicular and parallel to the
 * candidates (auto-constraints.ts). One kind per segment, and all of them with the same fixed pixel limit.
 */
export function inferLineEnd(start: P, end: P, pxPerMm: number, candidates: readonly DirectionCandidate[]): LineInference | null {
  const hv = inferDirection(start, end, pxPerMm);
  if (hv.direction) return { kind: hv.direction, end: hv.end };
  const m = matchDirection(start, end, pxPerMm, candidates, DIRECTION_TOLERANCE_PX);
  return m ? { kind: m.kind, end: m.end, ref: m.ref } : null;
}

/** The angle the editor gets for an inferred direction: it turns 0/180 into horizontal and 90/270 into vertical. */
export const directionAngle = (direction: Exclude<Direction, null>): number => (direction === "horizontal" ? 0 : 90);

export { angleDeg };
