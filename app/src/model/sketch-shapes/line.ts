// A line between two points, optionally with a driving length and an angle against the sketch's u axis.
import { SKETCH_AXIS_U } from "../../document/types.ts";
import type { LineOptions, PointInput } from "../editors.ts";
import { Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export interface LineShapeInput {
  a: PointInput;
  b: PointInput;
  opts?: LineOptions;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    line: LineShapeInput;
  }
}

const line: ShapeModule<"line"> = {
  id: "line",
  step: "line",
  build(draft, { a, b, opts = {} }) {
    const p1 = draft.point(a);
    const p2 = draft.point(b);
    if (p1 === p2) throw new Invalid("A line needs two different points.", "pointsSame");
    const id = draft.id("l");
    draft.sketch.lines.push({ id, p1, p2, construction: opts.construction ?? false });
    const A = draft.position(p1);
    const B = draft.position(p2);
    const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    const normal = { x: -(B.y - A.y) / len, y: (B.x - A.x) / len };
    if (opts.length) {
      if (opts.length.unit !== "mm" || !(opts.length.value > 0)) throw new Invalid("A line length must be a positive length in mm.");
      draft.dimension("distance", [id], opts.length, { x: mid.x + normal.x * LABEL_OFFSET_MM, y: mid.y + normal.y * LABEL_OFFSET_MM });
    }
    if (opts.angle) {
      if (opts.angle.unit !== "deg") throw new Invalid("A line angle must be an angle in deg.");
      const a360 = ((opts.angle.value % 360) + 360) % 360;
      if (a360 === 0 || a360 === 180) draft.constraint("horizontal", [id]);
      else if (a360 === 90 || a360 === 270) draft.constraint("vertical", [id]);
      else draft.dimension("angle", [SKETCH_AXIS_U, id], opts.angle, { x: A.x + LABEL_OFFSET_MM * 2, y: A.y + LABEL_OFFSET_MM });
    }
  },
};

export default line;
