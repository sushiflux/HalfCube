// A circle from the two ends of one of its diameters. The two points stay points of the sketch: the first lies on the circle and the
// second is its mirror image through the centre (the symmetric constraint with the centre as the mirror point), so together they say
// "two points across a circle" and drag the circle along. The diameter is a driving dimension only when it was typed: two points that are fixed
// already (corners of a dimensioned rectangle) fix the circle, and a diameter on top of them would be redundant.
import { boolean, object, optional, point, quantity } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export interface Circle2pShapeInput {
  /** The two ends of a diameter. */
  p1: PointInput;
  p2: PointInput;
  construction?: boolean;
  /** The diameter as typed (it may be a formula): it becomes the driving dimension. Absent: no dimension, the two points give the size. */
  diameter?: Quantity;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    circle2p: Circle2pShapeInput;
  }
}

const circle2p: ShapeModule<"circle2p"> = {
  id: "circle2p",
  step: "circle",
  build(draft, { p1, p2, construction = false, diameter }) {
    const a = draft.point(p1);
    const b = draft.point(p2);
    if (a === b) throw new Invalid("A circle from two points needs two different points.", "pointsSame");
    const A = draft.position(a);
    const B = draft.position(b);
    const across = Math.hypot(B.x - A.x, B.y - A.y);
    if (!(across > 0)) throw new Invalid("A circle from two points needs two different points.", "pointsSame");
    if (diameter && (diameter.unit !== "mm" || !(diameter.value > 0))) throw new Invalid("A circle diameter must be a positive length in mm.");
    const m = draft.newPoint((A.x + B.x) / 2, (A.y + B.y) / 2);
    const id = draft.circle(m, across / 2, { construction });
    draft.constraint("pointOnCurve", [a, id]);
    draft.constraint("symmetric", [a, b, m]);
    if (diameter) {
      const M = draft.position(m);
      const r = across / 2;
      draft.dimension("diameter", [id], diameter, { x: M.x + r * 0.7071 + LABEL_OFFSET_MM, y: M.y + r * 0.7071 + LABEL_OFFSET_MM });
    }
  },
  command: defineShapeCommand({
    params: object({
      p1: point({ description: "One end of a diameter." }),
      p2: point({ description: "The other end of the diameter." }),
      construction: optional(boolean()),
      diameter: optional(quantity("length", { sign: "positive", description: "The driving diameter (a dimension is made only when it is given); absent: the circle has the distance of the two points as its diameter and no dimension." })),
    }),
    input: (p) => ({ p1: p.p1, p2: p.p2, ...(p.construction !== undefined ? { construction: p.construction } : {}), ...(p.diameter ? { diameter: p.diameter } : {}) }),
  }),
};

export default circle2p;
