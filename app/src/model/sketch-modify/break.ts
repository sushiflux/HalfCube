// Break: a curve is divided at the places where other curves cut it, so the pieces are curves of their own that can be selected, dimensioned
// and deleted on their own. Nothing is removed. The tool (screens/sketch/modify/break.ts) hands over the pieces (all of them, in order along the
// curve) worked out from the cuts the engine reports; the rules of what happens to the rest of the sketch are curve-rewrite.ts: the
// pieces of a line stay collinear, those of an arc share the centre and the radius, a circle becomes arcs, a spline stays smooth where it was.
import { object } from "../../commands/params.ts";
import { cutCurve, cutInput, cutParams, type CutInput } from "../cut-input.ts";
import { curveGeometry, parameterRange, wrapParameter, type CurveGeom } from "../curve-pieces.ts";
import { modifyRefusal, type PieceEnd } from "../curve-rewrite.ts";
import { defineModifyCommand, type ModifyModule } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";

export type BreakInput = CutInput;

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    break: BreakInput;
  }
}

/** Two piece ends are one place of the curve: the same end, or cuts at one parameter (on a closed curve, one parameter round the seam). */
function samePlace(g: CurveGeom, a: PieceEnd, b: PieceEnd): boolean {
  if (a.at !== "cut" || b.at !== "cut") return a.at === b.at;
  const range = parameterRange(g);
  const tol = 1e-9 * Math.max(1, range.hi - range.lo);
  const [x, y] = range.closed ? [wrapParameter(g, a.t), wrapParameter(g, b.t)] : [a.t, b.t];
  return Math.abs(x - y) <= tol || (range.closed && Math.abs(Math.abs(x - y) - (range.hi - range.lo)) <= tol);
}

/**
 * Break removes nothing, so its pieces are the whole curve without a gap: each piece starts where the one before ends, the first at the start and the
 * last at the end of an open curve, and on a closed curve the last ends where the first starts. A gap would be a trim; refused (breakGap).
 */
function checkWhole(g: CurveGeom, input: BreakInput): void {
  const pieces = input.pieces;
  const closed = parameterRange(g).closed;
  const gaps: string[] = [];
  for (let i = 0; i + 1 < pieces.length; i += 1) if (!samePlace(g, pieces[i]!.to, pieces[i + 1]!.from)) gaps.push(`between piece ${i} and ${i + 1}`);
  const first = pieces[0]!.from;
  const last = pieces[pieces.length - 1]!.to;
  if (closed) {
    if (!samePlace(g, last, first)) gaps.push("between the last piece and the first");
  } else {
    if (first.at !== "start") gaps.push("before the first piece");
    if (last.at !== "end") gaps.push("after the last piece");
  }
  if (gaps.length > 0) throw new Invalid(`The pieces of a break must cover the whole of "${input.curve}" without a gap; there is a gap ${gaps.join(", ")}.`, "breakGap");
}

const breakCurve: ModifyModule<"break"> = {
  id: "break",
  step: "break",
  apply(draft, input) {
    const refusal = modifyRefusal(draft.sketch, input.curve);
    if (refusal) throw refusal;
    if (input.pieces.length < 2) throw new Invalid(`"${input.curve}" is divided into one piece only, so nothing is broken.`, "breakNoCut");
    const g = curveGeometry({ ...draft.sketch, projected: input.projected ?? draft.projected ?? null }, input.curve);
    if (g) checkWhole(g, input);
    return { notes: [{ kind: "dropped", items: cutCurve(draft, input).dropped }] };
  },
  command: defineModifyCommand({
    params: object(cutParams, {
      description:
        "Breaks a curve of the open sketch into the pieces named (at least two, in order along the curve, together the whole curve). Nothing is removed. A circle becomes arcs, an ellipse elliptical arcs. A projected edge, a text and a copy of a pattern cannot be broken.",
    }),
    input: (p) => cutInput(p),
  }),
};

export default breakCurve;
