// A rectangle from three points: the two ends of the first edge, then how far the opposite edge lies from it (the rectangle may be turned
// to any angle). Four lines; the sides stay parallel in pairs and the corners right-angled (parallel, parallel, perpendicular: the three
// that leave a turned rectangle its five degrees of freedom: position, angle, length and width). It sets no dimension of its own, like the
// axis-parallel rectangle; the values typed with it become the length of the first edge and the width.
import { object, point, quantity } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export interface Rectangle3pShapeInput {
  /** The ends of the first edge. */
  a: PointInput;
  b: PointInput;
  /**
   * How far the opposite edge lies from the first one, in mm: positive on the left of the way from a to b (counter-clockwise), negative
   * on the right. Never 0.
   */
  width: number;
  /** Driving dimensions of the first edge (a to b) and of the second edge (the width), when they were typed. */
  lengthValue?: Quantity;
  widthValue?: Quantity;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    rectangle3p: Rectangle3pShapeInput;
  }
}

const rectangle3p: ShapeModule<"rectangle3p"> = {
  id: "rectangle3p",
  step: "rectangle",
  build(draft, { a, b, width, lengthValue, widthValue }) {
    const pa = draft.point(a);
    const pb = draft.point(b);
    if (pa === pb) throw new Invalid("The first edge of a rectangle needs two different points.", "pointsSame");
    if (!Number.isFinite(width) || width === 0) throw new Invalid("The width of a rectangle must be a length other than 0.", "rectangleNoWidth");
    const A = draft.position(pa);
    const B = draft.position(pb);
    const length = Math.hypot(B.x - A.x, B.y - A.y);
    if (!(length > 0)) throw new Invalid("The first edge of a rectangle needs two different points.", "pointsSame");
    // The unit normal to the left of the way a to b, scaled by the signed width.
    const nx = (-(B.y - A.y) / length) * width;
    const ny = ((B.x - A.x) / length) * width;
    const pc = draft.newPoint(B.x + nx, B.y + ny);
    const pd = draft.newPoint(A.x + nx, A.y + ny);
    const l1 = draft.line(pa, pb);
    const l2 = draft.line(pb, pc);
    const l3 = draft.line(pc, pd);
    const l4 = draft.line(pd, pa);
    draft.constraint("parallel", [l1, l3]);
    draft.constraint("parallel", [l2, l4]);
    draft.constraint("perpendicular", [l1, l2]);
    if (lengthValue) {
      if (lengthValue.unit !== "mm" || !(lengthValue.value > 0)) throw new Invalid("A rectangle length must be a positive length in mm.");
      const dir = { x: (B.x - A.x) / length, y: (B.y - A.y) / length };
      const side = width > 0 ? -1 : 1;
      draft.dimension("distance", [l1], lengthValue, { x: (A.x + B.x) / 2 - dir.y * side * LABEL_OFFSET_MM, y: (A.y + B.y) / 2 + dir.x * side * LABEL_OFFSET_MM });
    }
    if (widthValue) {
      if (widthValue.unit !== "mm" || !(widthValue.value > 0)) throw new Invalid("A rectangle width must be a positive length in mm.");
      const dir = { x: (B.x - A.x) / length, y: (B.y - A.y) / length };
      draft.dimension("distance", [l2], widthValue, { x: B.x + nx / 2 + dir.x * LABEL_OFFSET_MM, y: B.y + ny / 2 + dir.y * LABEL_OFFSET_MM });
    }
  },
  command: defineShapeCommand({
    params: object({
      a: point({ description: "One end of the first edge." }),
      b: point({ description: "The other end of the first edge." }),
      width: quantity("length", { description: "How far the opposite edge lies from the first one: positive to the left of the way from a to b, negative to the right." }),
    }),
    input: (p) => ({ a: p.a, b: p.b, width: p.width.value }),
  }),
};

export default rectangle3p;
