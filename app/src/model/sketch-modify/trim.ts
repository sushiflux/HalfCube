// Trim: the piece of a curve between two cuts (or between a cut and an end) goes, and the curve ends at the cut. The tool (screens/sketch/modify/
// trim.ts) hands over the pieces that stay, worked out from the places where the other curves cut this one (model/curve-cuts.ts); the rules of what
// happens to the rest of the sketch are curve-rewrite.ts: a circle becomes an arc, an ellipse an elliptical arc, a spline stays a
// spline whose cut ends are free of the natural end condition, a new end lies on the curve that cuts it, dimensions that measure the removed
// extent go, a copy of a pattern is refused, and a dimension that formulas use is refused. Trimming happens only on the click that asks for it.
import { object } from "../../commands/params.ts";
import { cutCurve, cutInput, cutParams, type CutInput } from "../cut-input.ts";
import { modifyRefusal } from "../curve-rewrite.ts";
import { defineModifyCommand, type ModifyModule } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";

export type TrimInput = CutInput;

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    trim: TrimInput;
  }
}

const trim: ModifyModule<"trim"> = {
  id: "trim",
  step: "trim",
  apply(draft, input) {
    const refusal = modifyRefusal(draft.sketch, input.curve);
    if (refusal) throw refusal;
    // One piece from the start to the end is the whole curve: nothing goes.
    const [only] = input.pieces;
    if (input.pieces.length === 1 && only!.from.at === "start" && only!.to.at === "end") {
      throw new Invalid(`Nothing of "${input.curve}" is removed by this trim: the one piece that stays is the whole curve.`, "trimNoCut");
    }
    return { notes: [{ kind: "dropped", items: cutCurve(draft, input).dropped }] };
  },
  command: defineModifyCommand({
    params: object(cutParams, {
      description:
        "Trims a curve of the open sketch: only the pieces named stay, what lies between them goes. A circle becomes an arc, an ellipse an elliptical arc. Dimensions that measure what went fall away, the new ends lie on the curves that cut them (give their id as boundary). A projected edge, a text and a copy of a pattern cannot be trimmed.",
    }),
    input: (p) => cutInput(p),
  }),
};

export default trim;
