// A line drawn from its middle: the middle point and one end are given, the other end is the mirror image of it. The middle point stays a
// point of the sketch, tied to the line with the midpoint constraint, so it keeps the line symmetric when either end is dragged. The shape's
// step is a "line" (it is named Line n like any other).
import { boolean, object, optional, point, quantity } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { addLineValues } from "../line-measures.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface LineMidpointShapeInput {
  /** The middle of the line. */
  mid: PointInput;
  /** One end; the other end is the mirror image of it at the middle. */
  end: PointInput;
  construction?: boolean;
  /** The length of the whole line, and its angle against the sketch's u axis. */
  length?: Quantity;
  angle?: Quantity;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    "line-midpoint": LineMidpointShapeInput;
  }
}

const lineMidpoint: ShapeModule<"line-midpoint"> = {
  id: "line-midpoint",
  step: "line",
  build(draft, { mid, end, construction = false, length, angle }) {
    const m = draft.point(mid);
    const p2 = draft.point(end);
    if (m === p2) throw new Invalid("A line from its middle needs two different points.", "pointsSame");
    const M = draft.position(m);
    const E = draft.position(p2);
    if (M.x === E.x && M.y === E.y) throw new Invalid("A line from its middle needs two different points.", "pointsSame");
    const p1 = draft.newPoint(2 * M.x - E.x, 2 * M.y - E.y);
    const id = draft.line(p1, p2, { construction });
    draft.constraint("midpoint", [m, id]);
    addLineValues(draft, id, p1, p2, { ...(length ? { length } : {}), ...(angle ? { angle } : {}) });
  },
  command: defineShapeCommand({
    params: object({
      mid: point({ description: "The middle of the line." }),
      end: point({ description: "One end; the other end is the mirror image of it at the middle." }),
      construction: optional(boolean()),
      length: optional(quantity("length", { sign: "positive", description: "Adds a driving length dimension for the whole line." })),
      angle: optional(quantity("angle", { description: "Adds an angle dimension against the sketch's u axis." })),
    }),
    input: (p) => ({
      mid: p.mid,
      end: p.end,
      ...(p.construction !== undefined ? { construction: p.construction } : {}),
      ...(p.length ? { length: p.length } : {}),
      ...(p.angle ? { angle: p.angle } : {}),
    }),
  }),
};

export default lineMidpoint;
