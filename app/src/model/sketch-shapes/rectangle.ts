// An axis-parallel rectangle from two opposite corners: four lines, two horizontal and two vertical constraints.
import type { PointInput } from "../editors.ts";
import { Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface RectangleShapeInput {
  corner1: PointInput;
  corner2: PointInput;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    rectangle: RectangleShapeInput;
  }
}

const rectangle: ShapeModule<"rectangle"> = {
  id: "rectangle",
  step: "rectangle",
  build(draft, { corner1, corner2 }) {
    const a = draft.point(corner1);
    const c = draft.point(corner2);
    const A = draft.position(a);
    const C = draft.position(c);
    if (A.x === C.x || A.y === C.y) throw new Invalid("The two corners of a rectangle must differ in both directions.", "rectangleFlat");
    const b = draft.newPoint(C.x, A.y);
    const d = draft.newPoint(A.x, C.y);
    const l1 = draft.line(a, b);
    const l2 = draft.line(b, c);
    const l3 = draft.line(c, d);
    const l4 = draft.line(d, a);
    draft.constraint("horizontal", [l1]);
    draft.constraint("horizontal", [l3]);
    draft.constraint("vertical", [l2]);
    draft.constraint("vertical", [l4]);
  },
};

export default rectangle;
