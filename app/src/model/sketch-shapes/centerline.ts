// A centre line between two points: a line that is always a construction line and is drawn dash-dot (SketchLine.role "centerline"). Like a
// line it may carry a driving length and an angle.
import { object, optional, point, quantity } from "../../commands/params.ts";
import type { PointInput } from "../editors.ts";
import { addLineValues, type LineValues } from "../line-measures.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface CenterlineShapeInput extends LineValues {
  a: PointInput;
  b: PointInput;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    centerline: CenterlineShapeInput;
  }
}

const centerline: ShapeModule<"centerline"> = {
  id: "centerline",
  step: "centerline",
  build(draft, { a, b, length, angle }) {
    const p1 = draft.point(a);
    const p2 = draft.point(b);
    if (p1 === p2) throw new Invalid("A centre line needs two different points.", "pointsSame");
    const id = draft.line(p1, p2, { role: "centerline" });
    addLineValues(draft, id, p1, p2, { ...(length ? { length } : {}), ...(angle ? { angle } : {}) });
  },
  command: defineShapeCommand({
    params: object({
      start: point(),
      end: point(),
      length: optional(quantity("length", { sign: "positive", description: "Adds a driving length dimension." })),
      angle: optional(quantity("angle", { description: "Adds an angle dimension against the sketch's u axis." })),
    }),
    input: (p) => ({ a: p.start, b: p.end, ...(p.length ? { length: p.length } : {}), ...(p.angle ? { angle: p.angle } : {}) }),
  }),
};

export default centerline;
