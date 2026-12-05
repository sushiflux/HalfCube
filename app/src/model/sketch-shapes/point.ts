// A point on its own: a place in the sketch that other shapes and constraints can refer to. It is a new point at the given place, free,
// on the origin, on a projected corner, or on a curve (PointInput says which); an existing point cannot be placed a second time.
import { object, point as pointParam } from "../../commands/params.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface PointShapeInput {
  at: PointInput;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    point: PointShapeInput;
  }
}

const point: ShapeModule<"point"> = {
  id: "point",
  step: "point",
  build(draft, { at }) {
    const before = draft.sketch.points.length;
    draft.point(at);
    // A snap onto a point that is in the sketch already answers that point and makes nothing new.
    if (draft.sketch.points.length === before) throw new Invalid(`The sketch has a point there already ("${"snap" in at ? at.snap : ""}"); a point tool places a new one.`, "pointExists");
  },
  command: defineShapeCommand({
    params: object({ at: pointParam({ description: "Where the point goes: { x, y } for a free point, { snap: \"@origin\" } for one on the origin, or { x, y, onCurve } for one on a line or circle." }) }),
    input: (p) => ({ at: p.at }),
  }),
};

export default point;
