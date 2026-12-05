// The driving values a line shape may carry: its length and its angle against the sketch's u axis. The line, the centre line and the line
// from its middle all put them the same way, so the rule is here once (the line shape of sketch-shapes/line.ts does the same).
import { SKETCH_AXIS_U, type Quantity } from "../document/types.ts";
import { Invalid, LABEL_OFFSET_MM, type ShapeDraft } from "./sketch-shape.ts";

/** The values typed with a line: a length (a dimension of the line), an angle (horizontal, vertical or an angle dimension). */
export interface LineValues {
  length?: Quantity;
  angle?: Quantity;
}

/**
 * Adds the dimension of the typed length and the angle (0 and 180 degrees become "horizontal", 90 and 270 "vertical") to the line between
 * the two points. A value that is no length (or no angle) in mm (deg) throws Invalid.
 */
export function addLineValues(draft: ShapeDraft, line: string, p1: string, p2: string, values: LineValues): void {
  const A = draft.position(p1);
  const B = draft.position(p2);
  const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  const normal = { x: -(B.y - A.y) / len, y: (B.x - A.x) / len };
  const { length, angle } = values;
  if (length) {
    if (length.unit !== "mm" || !(length.value > 0)) throw new Invalid("A line length must be a positive length in mm.");
    draft.dimension("distance", [line], length, { x: mid.x + normal.x * LABEL_OFFSET_MM, y: mid.y + normal.y * LABEL_OFFSET_MM });
  }
  if (angle) {
    if (angle.unit !== "deg") throw new Invalid("A line angle must be an angle in deg.");
    const a360 = ((angle.value % 360) + 360) % 360;
    if (a360 === 0 || a360 === 180) draft.constraint("horizontal", [line]);
    else if (a360 === 90 || a360 === 270) draft.constraint("vertical", [line]);
    else draft.dimension("angle", [SKETCH_AXIS_U, line], angle, { x: A.x + LABEL_OFFSET_MM * 2, y: A.y + LABEL_OFFSET_MM });
  }
}
