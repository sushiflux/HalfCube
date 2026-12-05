// The fillet (Abrunden): the corner of two curves is rounded by an arc. For every corner the two curves are cut at the touch points (the rules of the
// rest of the sketch are those of curve-rewrite.ts: constraints and dimensions on the cut curves stay or fall as splitCurve says), and the new arc is an
// ordinary arc with the touch points as its end points: tangent to each curve there, with a radius dimension. Several corners in one go share one
// radius: the first arc carries the dimension, every other arc is equal to it.
//   - The corner point stays (decision on the corner point) when a dimension, a constraint to other geometry, another curve or a pattern holds
//     it (cornerPointRule); it is then an ordinary point with "point on curve" to both rounded curves. A corner nothing holds falls with the parts of the
//     curves that went.
//   - Nothing stores where a rounding lies relative to the curves it joins (patent rule of the fillet): the arc is an arc, the radius a dimension.
//   - A radius that does not fit, curves that meet tangentially already, curves without a corner: refused with their code, the sketch stays as it was.
import { object, optional, quantity, string, vec2 } from "../../commands/params.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { ProjectedGeometry, Quantity, Vec2 } from "../../document/types.ts";
import { curveOfDraft, finishCorner, trimCorner } from "../corner-build.ts";
import { modifyRefusal } from "../curve-rewrite.ts";
import { farPicks, planFillet } from "../fillet-math.ts";
import { defineModifyCommand, type DroppedItem, type ModifyDraft, type ModifyModule, type ModifyResult } from "../sketch-modify.ts";
import { Invalid, LABEL_OFFSET_MM } from "../sketch-shape.ts";

/** One corner: the two curves, and (where the user pointed at each) the sides that stay. Left out, the end of each curve farther from the corner stays. */
export interface FilletCorner {
  a: string;
  b: string;
  pickA?: Vec2;
  pickB?: Vec2;
}

export interface FilletInput {
  /** The corners to round, one after the other (a curve two corners share is cut twice); at least one. */
  corners: readonly FilletCorner[];
  /** The radius, greater than 0 (a formula is kept on the dimension). */
  radius: Quantity;
  /** The fixed edges of the face the sketch lies on; left out, the draft's own are used. */
  projected?: ProjectedGeometry;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    fillet: FilletInput;
  }
}

const isConstruction = (sketch: ModifyDraft["sketch"], id: string): boolean => curveElements(sketch).find((c) => c.id === id)?.construction ?? false;

/** Rounds one corner on the draft; returns the new arc and where its radius is written. */
function round(draft: ModifyDraft, corner: FilletCorner, radius: number, projected: ProjectedGeometry | undefined): { arc: string; label: Vec2; dropped: readonly DroppedItem[] } {
  for (const id of [corner.a, corner.b]) {
    const refusal = modifyRefusal(draft.sketch, id);
    if (refusal) throw refusal;
  }
  const ga = curveOfDraft(draft, projected, corner.a);
  const gb = curveOfDraft(draft, projected, corner.b);
  const [far1, far2] = farPicks(ga, gb);
  const plan = planFillet(
    { id: corner.a, geom: ga, pick: corner.pickA ? [corner.pickA.x, corner.pickA.y] : far1 },
    { id: corner.b, geom: gb, pick: corner.pickB ? [corner.pickB.x, corner.pickB.y] : far2 },
    radius,
  );
  const construction = isConstruction(draft.sketch, corner.a) && isConstruction(draft.sketch, corner.b);
  const trimmed = trimCorner(draft, { id: corner.a, cut: plan.a }, { id: corner.b, cut: plan.b }, "fillet", projected);
  const centre = draft.newPoint(plan.center[0], plan.center[1]);
  // The arc runs counter-clockwise: from the touch point that comes first round the circle.
  const [start, end] = plan.arcStartsAt === "a" ? [trimmed.aEnd, trimmed.bEnd] : [trimmed.bEnd, trimmed.aEnd];
  const arc = draft.arc(centre, start, end, { construction });
  draft.constraint("tangent", [trimmed.aKept, arc]);
  draft.constraint("tangent", [trimmed.bKept, arc]);
  finishCorner(draft, trimmed);
  const middle = plan.startAngle + plan.sweep / 2;
  const at = radius + LABEL_OFFSET_MM;
  return { arc, label: { x: plan.center[0] + at * Math.cos(middle), y: plan.center[1] + at * Math.sin(middle) }, dropped: trimmed.dropped };
}

function apply(draft: ModifyDraft, input: FilletInput): ModifyResult {
  const q = input.radius;
  if (q.unit !== "mm" || !Number.isFinite(q.value) || !(q.value > 0)) throw new Invalid("A fillet needs a radius greater than 0 mm.", "dimensionNotPositive");
  if (input.corners.length === 0) throw new Invalid("A fillet needs at least one corner.");
  const projected = input.projected ?? draft.projected ?? undefined;
  let first: string | null = null;
  const dropped: DroppedItem[] = [];
  for (const corner of input.corners) {
    const made = round(draft, corner, q.value, projected);
    dropped.push(...made.dropped);
    if (first === null) {
      first = made.arc;
      draft.dimension("radius", [made.arc], q, made.label);
    } else {
      // One radius for all the corners of one go: the other arcs are equal to the first.
      draft.constraint("equal", [first, made.arc]);
    }
  }
  return { notes: [{ kind: "dropped", items: dropped }] };
}

const fillet: ModifyModule<"fillet"> = {
  id: "fillet",
  step: "fillet",
  apply,
  command: defineModifyCommand({
    params: object({
      a: string({ minLength: 1, description: "Id of the first curve of the corner (a line, arc, elliptical arc, spline or conic with an end at the corner)." }),
      b: string({ minLength: 1, description: "Id of the second curve of the corner." }),
      radius: quantity("length", { sign: "positive", description: "The radius of the arc (a driving radius dimension; a formula is kept)." }),
      pickA: optional(vec2({ description: "A point on the first curve on the side that stays. Default: the end of the curve farther from the corner." })),
      pickB: optional(vec2({ description: "A point on the second curve on the side that stays. Default: the end of the curve farther from the corner." })),
    }),
    input: (p) => ({ corners: [{ a: p.a, b: p.b, ...(p.pickA ? { pickA: p.pickA } : {}), ...(p.pickB ? { pickB: p.pickB } : {}) }], radius: p.radius }),
  }),
};

export default fillet;
