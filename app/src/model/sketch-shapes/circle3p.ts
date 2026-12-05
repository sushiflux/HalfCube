// A circle through three points: the circumscribed circle of the triangle they make. The three points stay points of the sketch, each tied
// to the circle with a point-on-curve constraint, so the circle follows when one of them is dragged. It sets no dimension: the three points
// fix the circle, and a diameter on top of fixed points would be redundant (a dimension comes only from a value the user typed).
import { boolean, object, optional, point } from "../../commands/params.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface Circle3pShapeInput {
  /** Three points on the circle. */
  p1: PointInput;
  p2: PointInput;
  p3: PointInput;
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    circle3p: Circle3pShapeInput;
  }
}

/** The centre and radius of the circle through three points, or null when they lie on one line (or two of them are the same). */
export function circumcircle(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): { x: number; y: number; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  // Twice the area of the triangle, against the size of the points: a sliver is a line.
  const size = Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y), Math.hypot(c.x - b.x, c.y - b.y));
  if (!(Math.abs(d) > 1e-9 * size * size)) return null;
  const sa = a.x * a.x + a.y * a.y;
  const sb = b.x * b.x + b.y * b.y;
  const sc = c.x * c.x + c.y * c.y;
  const x = (sa * (b.y - c.y) + sb * (c.y - a.y) + sc * (a.y - b.y)) / d;
  const y = (sa * (c.x - b.x) + sb * (a.x - c.x) + sc * (b.x - a.x)) / d;
  return { x, y, r: Math.hypot(a.x - x, a.y - y) };
}

const circle3p: ShapeModule<"circle3p"> = {
  id: "circle3p",
  step: "circle",
  build(draft, { p1, p2, p3, construction = false }) {
    const a = draft.point(p1);
    const b = draft.point(p2);
    const c = draft.point(p3);
    if (new Set([a, b, c]).size < 3) throw new Invalid("A circle through three points needs three different points.", "pointsSame");
    const round = circumcircle(draft.position(a), draft.position(b), draft.position(c));
    if (!round) throw new Invalid("The three points lie on one line, so no circle passes through them.", "circleCollinear");
    const m = draft.newPoint(round.x, round.y);
    const id = draft.circle(m, round.r, { construction });
    for (const p of [a, b, c]) draft.constraint("pointOnCurve", [p, id]);
  },
  command: defineShapeCommand({
    params: object({
      p1: point({ description: "A point on the circle." }),
      p2: point({ description: "A second point on the circle." }),
      p3: point({ description: "A third point on the circle; the three must not lie on one line." }),
      construction: optional(boolean()),
    }),
    input: (p) => ({ p1: p.p1, p2: p.p2, p3: p.p3, ...(p.construction !== undefined ? { construction: p.construction } : {}) }),
  }),
};

export default circle3p;
