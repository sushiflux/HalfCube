// An axis-parallel rectangle from its centre and one corner. The corner opposite the given one is the mirror image through the centre;
// a construction line joins the two (the diagonal) and the centre is tied to it with the midpoint constraint, so the rectangle stays
// centred on that point when it is resized. The four sides are horizontal and vertical like those of the rectangle of two corners.
// Its command is sketch.rectangleCenter.add: the id of a command is dotted lower camel case, so the hyphen of the shape id (like the name of
// its file) becomes a capital letter there (commandWord in commands/builtin-sketch.ts).
import { object, optional, point, quantity } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export interface RectangleCenterShapeInput {
  center: PointInput;
  corner: PointInput;
  /** Driving dimensions of the width (the horizontal sides) and the height (the vertical sides), when they were typed. */
  width?: Quantity;
  height?: Quantity;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    "rectangle-center": RectangleCenterShapeInput;
  }
}

const rectangleCenter: ShapeModule<"rectangle-center"> = {
  id: "rectangle-center",
  step: "rectangle",
  build(draft, { center, corner, width, height }) {
    const m = draft.point(center);
    const c = draft.point(corner);
    if (m === c) throw new Invalid("The centre and the corner of a rectangle must be two different points.", "pointsSame");
    const M = draft.position(m);
    const C = draft.position(c);
    if (M.x === C.x || M.y === C.y) throw new Invalid("The corner of a rectangle must differ from its centre in both directions.", "rectangleFlat");
    const a = draft.newPoint(2 * M.x - C.x, 2 * M.y - C.y);
    const A = draft.position(a);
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
    const diagonal = draft.line(a, c, { construction: true });
    draft.constraint("midpoint", [m, diagonal]);
    if (width) {
      if (width.unit !== "mm" || !(width.value > 0)) throw new Invalid("A rectangle width must be a positive length in mm.");
      // The width runs along the side at A.y; its number sits outside the rectangle, on the far side of that side from the centre.
      const outward = A.y < C.y ? -1 : 1;
      draft.dimension("distance", [l1], width, { x: M.x, y: A.y + outward * LABEL_OFFSET_MM });
    }
    if (height) {
      if (height.unit !== "mm" || !(height.value > 0)) throw new Invalid("A rectangle height must be a positive length in mm.");
      const right = C.x > A.x ? 1 : -1;
      draft.dimension("distance", [l2], height, { x: C.x + right * LABEL_OFFSET_MM, y: M.y });
    }
  },
  command: defineShapeCommand({
    params: object({
      center: point({ description: "The centre of the rectangle." }),
      corner: point({ description: "One corner; the opposite corner is the mirror image of it through the centre." }),
      width: optional(quantity("length", { sign: "positive", description: "Adds a driving width dimension." })),
      height: optional(quantity("length", { sign: "positive", description: "Adds a driving height dimension." })),
    }),
    input: (p) => ({ center: p.center, corner: p.corner, ...(p.width ? { width: p.width } : {}), ...(p.height ? { height: p.height } : {}) }),
  }),
};

export default rectangleCenter;
