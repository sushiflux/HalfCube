// The blend curve (Verschmelzkurve): a smooth curve between the free ends of two open curves. It is an ordinary control point spline of four poles: the
// first and the last pole are the two ends themselves (the same points), the two poles between lie on the tangents of the curves at a third of the
// distance of the ends, and the spline is tangent to each curve at its end (G1: the same direction, not the same curvature; G2 comes,
// concept E42). Two degrees of freedom stay: how far each of the two inner poles is out along its tangent.
//   - The poles are set by the two tangents and the distance of the ends alone. Nothing is aligned to a surface, no pole is put on a bisector (patent
//     rule of the blend curve).
//   - Only free ends of open curves (blendNoEnds): a circle, an ellipse or a closed spline has no ends, and an end that another curve uses already is
//     no free end. The two ends lie at two places (pointsSame) and on two different curves (blendSameCurve).
import { object, oneOf, string } from "../../commands/params.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { ProjectedGeometry, SketchData } from "../../document/types.ts";
import { curveOfDraft } from "../corner-build.ts";
import { modifyRefusal } from "../curve-rewrite.ts";
import { endIds, planBlend } from "../fillet-math.ts";
import { defineModifyCommand, type ModifyDraft, type ModifyModule } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";
import { controlKnots } from "../spline-math.ts";

export type BlendEndName = "start" | "end";

export interface BlendInput {
  /** The first curve and the end of it the blend starts at. */
  a: string;
  endA: BlendEndName;
  /** The second curve and its end. */
  b: string;
  endB: BlendEndName;
  /** The fixed edges of the face the sketch lies on; left out, the draft's own are used. */
  projected?: ProjectedGeometry;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    blend: BlendInput;
  }
}

/** The points joined to a point by coincident constraints, itself included. */
function placeOf(s: SketchData, id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of s.constraints) {
      if (c.kind !== "coincident" || c.refs.length !== 2) continue;
      const [x, y] = [c.refs[0]!, c.refs[1]!];
      if (out.has(x) !== out.has(y)) {
        out.add(x);
        out.add(y);
        grew = true;
      }
    }
  }
  return out;
}

/** Whether no other curve has an end (or any point) at the place of this end: only then it is a free end a blend may join. */
function isFreeEnd(s: SketchData, curve: string, end: string): boolean {
  const place = placeOf(s, end);
  return !curveElements(s).some((c) => c.id !== curve && c.points.some((p) => place.has(p)));
}

function apply(draft: ModifyDraft, input: BlendInput): void {
  // Both ends on one curve: the spline would be tangent to the same curve at both of its ends, which the solver rejects as redundant (checked
  // against the native engine), and a curve closed onto itself that way is no blend between two curves.
  if (input.a === input.b) throw new Invalid("A blend curve joins two different curves.", "blendSameCurve");
  for (const id of [input.a, input.b]) {
    const refusal = modifyRefusal(draft.sketch, id);
    // A blend changes neither curve, only what hangs on its end: a pattern copy would take it, a fixed edge (projected) cannot be named by a spline's poles.
    if (refusal && refusal.code !== "modifyPatternCopy" && refusal.code !== "conicRhoFormula") throw refusal;
  }
  const projected = input.projected ?? draft.projected ?? undefined;
  const ga = curveOfDraft(draft, projected, input.a);
  const gb = curveOfDraft(draft, projected, input.b);
  const ia = endIds(draft.sketch, input.a);
  const ib = endIds(draft.sketch, input.b);
  if (!ia || !ib) throw new Invalid("A blend curve joins the ends of two open curves.", "blendNoEnds");
  const pa = ia[input.endA];
  const pb = ib[input.endB];
  if (pa === pb) throw new Invalid("The two ends are one point: there is nothing to blend between them.", "pointsSame");
  if (!isFreeEnd(draft.sketch, input.a, pa) || !isFreeEnd(draft.sketch, input.b, pb)) {
    throw new Invalid("A blend curve joins free ends: another curve has an end there already.", "blendNoEnds");
  }
  const plan = planBlend({ geom: ga, end: input.endA }, { geom: gb, end: input.endB });
  const p1 = draft.newPoint(plan.poles[1][0], plan.poles[1][1]);
  const p2 = draft.newPoint(plan.poles[2][0], plan.poles[2][1]);
  const { knots, mults } = controlKnots(4, 3);
  const construction = curveElements(draft.sketch).find((c) => c.id === input.a)?.construction === true && curveElements(draft.sketch).find((c) => c.id === input.b)?.construction === true;
  const spline = draft.spline({ degree: 3, poles: [pa, p1, p2, pb], knots, mults }, { construction });
  draft.constraint("tangent", [input.a, spline]);
  draft.constraint("tangent", [input.b, spline]);
}

const blend: ModifyModule<"blend"> = {
  id: "blend",
  step: "blend",
  apply,
  command: defineModifyCommand({
    params: object({
      a: string({ minLength: 1, description: "Id of the first curve (a line, arc, elliptical arc, open spline or conic)." }),
      endA: oneOf(["start", "end"] as const, { description: "The end of the first curve the blend starts at (a line's p1 is its start, p2 its end)." }),
      b: string({ minLength: 1, description: "Id of the second curve." }),
      endB: oneOf(["start", "end"] as const, { description: "The end of the second curve the blend ends at." }),
    }),
    input: (p) => ({ a: p.a, endA: p.endA, b: p.b, endB: p.endB }),
  }),
};

export default blend;
