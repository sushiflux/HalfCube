// A conic curve from its start, its end, the apex where the two end tangents meet, and rho, the fullness: three points of the sketch and
// the curve over them (a rational quadratic Bezier curve with the poles start, apex, end and the weights 1, rho / (1 - rho), 1). rho is
// 0.5 for a parabola; below that the curve is a piece of an ellipse, above it a piece of a hyperbola. It is a fixed value of the curve,
// never an unknown of the solver, so it can only be changed by editing the curve.
//
// The point of the curve on the line from the middle of the chord to the apex lies at the fraction rho of that line (conicRho below
// reads it back), which is how the tool turns a point the user clicks into rho.
import { boolean, number, object, optional, point } from "../../commands/params.ts";
import type { Scalar } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";

/** The value of rho when none is given: a parabola. */
export const DEFAULT_RHO = 0.5;
/** The range a tool keeps rho in (the document allows the open interval 0 to 1; the ends make the weights run away). */
export const RHO_RANGE: readonly [number, number] = [0.01, 0.99];
/** An apex this close to the chord line (mm, as the distance from the middle of the chord) makes a conic that is no curve. */
export const MIN_APEX_OFFSET_MM = 1e-6;

export interface ConicShapeInput {
  start: PointInput;
  apex: PointInput;
  end: PointInput;
  /** Greater than 0 and less than 1; default 0.5. */
  rho?: Scalar;
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    conic: ConicShapeInput;
  }
}

/**
 * The rho of the conic whose curve passes through `through`, for the chord start - end and the apex: the fraction of the way from the
 * middle of the chord to the apex at which the point lies when projected onto that line, kept in RHO_RANGE. Null when the apex is on the chord.
 */
export function conicRho(start: { x: number; y: number }, apex: { x: number; y: number }, end: { x: number; y: number }, through: { x: number; y: number }): number | null {
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  const dx = apex.x - mx;
  const dy = apex.y - my;
  const len2 = dx * dx + dy * dy;
  if (!(len2 > MIN_APEX_OFFSET_MM ** 2)) return null;
  const t = ((through.x - mx) * dx + (through.y - my) * dy) / len2;
  return Math.min(RHO_RANGE[1], Math.max(RHO_RANGE[0], t));
}

/** Start, apex and end on one line: the curve would be a straight piece, not a conic (its end tangents are that line). */
export function degenerateConic(start: { x: number; y: number }, apex: { x: number; y: number }, end: { x: number; y: number }): boolean {
  const cross = (end.x - start.x) * (apex.y - start.y) - (end.y - start.y) * (apex.x - start.x);
  return Math.abs(cross) <= MIN_APEX_OFFSET_MM * (Math.hypot(end.x - start.x, end.y - start.y) || 1);
}

const conic: ShapeModule<"conic"> = {
  id: "conic",
  step: "conic",
  build(draft, { start, apex, end, rho = { value: DEFAULT_RHO }, construction = false }) {
    if (!Number.isFinite(rho.value) || !(rho.value > 0 && rho.value < 1)) throw new Invalid(`The fullness rho of a conic must be greater than 0 and less than 1, got ${rho.value}.`, "conicFullness");
    const s = draft.point(start);
    const a = draft.point(apex);
    const e = draft.point(end);
    if (new Set([s, a, e]).size < 3) throw new Invalid("A conic needs three different points: start, apex and end.", "pointsSame");
    const S = draft.position(s);
    const A = draft.position(a);
    const E = draft.position(e);
    if (degenerateConic(S, A, E)) throw new Invalid("Start, apex and end of a conic must not lie on one line.", "conicCollinear");
    draft.conic(s, a, e, rho, { construction });
  },
  command: defineShapeCommand({
    params: object({
      start: point({ description: "Where the curve starts." }),
      apex: point({ description: "Where the tangents of the start and the end meet." }),
      end: point({ description: "Where the curve ends." }),
      rho: optional(number({ min: 0, max: 1, description: "How full the curve is, greater than 0 and less than 1: 0.5 a parabola, below it a piece of an ellipse, above it a piece of a hyperbola (default 0.5)." })),
      construction: optional(boolean({ description: "A construction conic belongs to no profile (default false)." })),
    }),
    input: (p) => ({
      start: p.start,
      apex: p.apex,
      end: p.end,
      ...(p.rho !== undefined ? { rho: { value: p.rho } } : {}),
      ...(p.construction !== undefined ? { construction: p.construction } : {}),
    }),
  }),
};

export default conic;
