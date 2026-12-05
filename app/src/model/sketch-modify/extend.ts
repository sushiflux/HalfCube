// Extend: a line, an arc or an elliptical arc is lengthened at one end up to the nearest curve its extension meets (a line goes straight on, an
// arc on its circle, an elliptical arc on its ellipse). The tool (screens/sketch/modify/extend.ts) hands over the one piece that stays, from the
// curve's other end to the place of the hit (the hit of the engine's sketch.curveOps, model/curve-cuts.ts); the new end lies on the curve it meets.
// The rules of what happens to the rest of the sketch are curve-rewrite.ts, the same as for a trim: dimensions of the length fall away.
import { object } from "../../commands/params.ts";
import { cutCurve, cutInput, cutParams, type CutInput } from "../cut-input.ts";
import { curveGeometry, parameterRange } from "../curve-pieces.ts";
import { modifyRefusal } from "../curve-rewrite.ts";
import { defineModifyCommand, type ModifyModule } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";

export type ExtendInput = CutInput;

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    extend: ExtendInput;
  }
}

const extend: ModifyModule<"extend"> = {
  id: "extend",
  step: "extend",
  apply(draft, input) {
    const refusal = modifyRefusal(draft.sketch, input.curve);
    if (refusal) throw refusal;
    const g = curveGeometry({ ...draft.sketch, projected: input.projected ?? draft.projected ?? null }, input.curve);
    if (!g || (g.kind !== "line" && g.kind !== "arc" && g.kind !== "ellipseArc")) {
      throw new Invalid(`"${input.curve}" cannot be extended: only a line, an arc and an elliptical arc have an end that goes on.`, "extendNoHit");
    }
    const range = parameterRange(g);
    // One piece: the curve from one end to a place beyond the other end.
    const [piece] = input.pieces;
    const beyondEnd = piece?.from.at === "start" && piece.to.at === "cut" && piece.to.t > range.hi;
    const beyondStart = piece?.to.at === "end" && piece.from.at === "cut" && piece.from.t < range.lo;
    if (input.pieces.length !== 1 || !(beyondEnd || beyondStart)) {
      throw new Invalid(`The extension of "${input.curve}" is one piece from one end of the curve to a place beyond its other end.`, "extendNoHit");
    }
    return { notes: [{ kind: "dropped", items: cutCurve(draft, input).dropped }] };
  },
  command: defineModifyCommand({
    params: object(cutParams, {
      description:
        "Extends a line, arc or elliptical arc of the open sketch beyond one end: exactly one piece, from the start to a cut with t above the curve's range (the end is lengthened) or from a cut with t below it to the end (the start is lengthened). The new end lies on the curve named as boundary. Dimensions of the length fall away.",
    }),
    input: (p) => cutInput(p),
  }),
};

export default extend;
