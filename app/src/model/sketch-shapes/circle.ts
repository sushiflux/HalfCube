// A circle from its centre and diameter, with the diameter as a driving dimension.
import type { Quantity } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export interface CircleShapeInput {
  center: PointInput;
  diameter: Quantity;
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    circle: CircleShapeInput;
  }
}

const circle: ShapeModule<"circle"> = {
  id: "circle",
  step: "circle",
  build(draft, { center, diameter, construction = false }) {
    if (diameter.unit !== "mm" || !(diameter.value > 0)) throw new Invalid("A circle diameter must be a positive length in mm.");
    const m = draft.point(center);
    const id = draft.id("c");
    const r = diameter.value / 2;
    draft.sketch.circles.push({ id, center: m, radius: r, construction });
    const M = draft.position(m);
    draft.dimension("diameter", [id], diameter, { x: M.x + r * 0.7071 + LABEL_OFFSET_MM, y: M.y + r * 0.7071 + LABEL_OFFSET_MM });
  },
};

export default circle;
