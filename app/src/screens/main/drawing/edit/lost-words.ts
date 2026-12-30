// Why a dimension is lost, in the words of its card. Not every lost dimension lost its edge: a section may stop showing the hole it speaks of, or the dimension would
// reach over the bend of a section. Pure functions.
import type { DrawingDimension } from "../../../../document/types.ts";
import type { ChamferLoss } from "../../../../drawing/chamfer.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { frameFor, readOnSheet } from "../../../../drawing/scene.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { MessageKey } from "../../../../i18n/types.ts";

/** The dimension itself is fine, its view does not show it: it comes back with the view. */
export type HiddenReason = "notShown" | "overBend";

export function hiddenReason(input: SheetInput, scene: SheetScene, dimension: DrawingDimension): HiddenReason | null {
  const whole = frameOf(input, scene, dimension.view);
  if (!whole) return null;
  const reading = readOnSheet(input, dimension, frameFor(whole, dimension, input.answers));
  return reading.notShown !== undefined ? "notShown" : reading.overBend ? "overBend" : null;
}

const CHAMFER = { notInView: "main.drawing.refused.chamferNotInView", notSquare: "main.drawing.refused.chamferNotSquare", notAlike: "main.drawing.refused.chamferNotAlike" } as const satisfies Record<ChamferLoss, MessageKey>;

/** `head`: what is wrong, in the colour of an error; `why`: what else there is to say. */
export function lostWords(hidden: HiddenReason | null, chamfer: ChamferLoss | undefined): { head?: MessageKey; why?: MessageKey } {
  if (hidden === "notShown") return { head: "main.drawingEdit.bar.notShown", why: "main.drawingEdit.bar.comesBack" };
  if (hidden === "overBend") return { head: "main.drawing.refused.overBend" };
  return {
    // A chamfer that is no longer like the others has lost nothing.
    ...(chamfer === "notAlike" ? {} : { head: "main.drawingEdit.bar.lost" }),
    ...(chamfer ? { why: CHAMFER[chamfer] } : {}),
  };
}
