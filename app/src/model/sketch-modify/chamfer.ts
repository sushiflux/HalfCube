// The chamfer (Fase) of two lines in three kinds: equal legs, one leg and an angle, two legs. Every corner is cut like a fillet (the two lines are cut at
// the ends of the chamfer, curve-rewrite.ts decides what happens to the rest of the sketch), the chamfer is an ordinary line between the two new ends,
// and its sizes are dimensions that hang on the corner point:
//   - The corner point always stays : the sizes are distances from it. It is an ordinary point with "point on curve" to both
//     lines; where the lines do not reach each other (a gap) a new point is made at the place their extensions cross.
//   - equal: distance(corner, first end) is the typed length, distance(corner, second end) a formula on the name of the first (d3), so the two follow
//     one value; distAngle: the same distance and an angle dimension between the first line and the chamfer (the angle inside the triangle at the first
//     end); twoDist: two distances, each its own value.
//   - Several corners in one go share the values: the dimensions of every further corner are formulas on the names of the first corner's.
//   - Only lines (chamferNotLines), and only at a corner (cornerNoCorner); a size that does not fit is refused (chamferNoFit).
import { object, oneOf, optional, quantity, string, vec2 } from "../../commands/params.ts";
import { angleSectorAt } from "../../document/angle-sector.ts";
import { geometryOf as labelGeometryOf, labelPlacement } from "../../document/dimension-label.ts";
import { dimensionName } from "../../document/parameter-names.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { Dimension, ProjectedGeometry, Quantity, Vec2 } from "../../document/types.ts";
import { curveOfDraft, finishCorner, trimCorner } from "../corner-build.ts";
import { modifyRefusal } from "../curve-rewrite.ts";
import { farPicks, planChamfer, type ChamferSpec } from "../fillet-math.ts";
import { defineModifyCommand, type DroppedItem, type ModifyDraft, type ModifyModule, type ModifyResult } from "../sketch-modify.ts";
import { Invalid, LABEL_OFFSET_MM } from "../sketch-shape.ts";

export type ChamferMode = "equal" | "distAngle" | "twoDist";

/** One corner: the two lines, and where the user pointed at each (the sides that stay). The first line gets the first length. */
export interface ChamferCorner {
  a: string;
  b: string;
  pickA?: Vec2;
  pickB?: Vec2;
}

export interface ChamferInput {
  corners: readonly ChamferCorner[];
  mode: ChamferMode;
  /** The length of the first leg from the corner (equal: of both legs). A formula is kept on the dimension. */
  distance: Quantity;
  /** twoDist: the length of the second leg. */
  distance2?: Quantity;
  /** distAngle: the angle (degrees) at the first end of the chamfer between the leg towards the corner and the chamfer. */
  angle?: Quantity;
  projected?: ProjectedGeometry;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    chamfer: ChamferInput;
  }
}

type P = readonly [number, number];

const isConstruction = (sketch: ModifyDraft["sketch"], id: string): boolean => curveElements(sketch).find((c) => c.id === id)?.construction ?? false;

/** The name ("d3") a later dimension's formula uses for the dimension `id` of the draft. */
function nameOf(draft: ModifyDraft, id: string): string {
  const d = draft.sketch.constraints.find((c): c is Dimension => c.id === id);
  if (!d) throw new Error(`The draft has no dimension "${id}".`);
  return dimensionName(d);
}

/** The dimensions of the first corner that the next corners' dimensions follow with formulas. */
interface Names {
  first?: string;
  second?: string;
  angle?: string;
}

/** A point beside the segment a-b, on the side away from `other`, for the number of a distance. */
function beside(a: P, b: P, other: P): Vec2 {
  const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let n: P = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  if (n[0] * (other[0] - mid[0]) + n[1] * (other[1] - mid[1]) > 0) n = [-n[0], -n[1]];
  return { x: mid[0] + n[0] * LABEL_OFFSET_MM, y: mid[1] + n[1] * LABEL_OFFSET_MM };
}

const mm = (value: number, expression?: string): Quantity => ({ value, unit: "mm", ...(expression !== undefined ? { expression } : {}) });

function validate(input: ChamferInput): void {
  const length = (q: Quantity | undefined, what: string): void => {
    if (!q) throw new Invalid(`A chamfer of the kind "${input.mode}" needs ${what}.`);
    if (q.unit !== "mm" || !Number.isFinite(q.value) || !(q.value > 0)) throw new Invalid("A chamfer needs a length greater than 0 mm.", "dimensionNotPositive");
  };
  length(input.distance, "a distance");
  if (input.mode === "twoDist") length(input.distance2, "a second distance");
  if (input.mode === "distAngle") {
    const q = input.angle;
    if (!q) throw new Invalid('A chamfer of the kind "distAngle" needs an angle.');
    if (q.unit !== "deg" || !Number.isFinite(q.value) || !(q.value > 0 && q.value < 180)) {
      throw new Invalid(`The angle of a chamfer is greater than 0 and less than 180 degrees, got ${q.value}.`, "angleRange");
    }
  }
  if (input.corners.length === 0) throw new Invalid("A chamfer needs at least one corner.");
}

function specOf(input: ChamferInput): ChamferSpec {
  if (input.mode === "equal") return { mode: "equal", distance: input.distance.value };
  if (input.mode === "twoDist") return { mode: "twoDist", distance: input.distance.value, distance2: input.distance2!.value };
  return { mode: "distAngle", distance: input.distance.value, angleDeg: input.angle!.value };
}

/** Chamfers one corner on the draft; returns what the cuts of the two lines took away. */
function chamferCorner(draft: ModifyDraft, corner: ChamferCorner, input: ChamferInput, projected: ProjectedGeometry | undefined, names: Names): readonly DroppedItem[] {
  for (const id of [corner.a, corner.b]) {
    const refusal = modifyRefusal(draft.sketch, id);
    if (refusal) throw refusal;
  }
  const ga = curveOfDraft(draft, projected, corner.a);
  const gb = curveOfDraft(draft, projected, corner.b);
  if (ga.kind !== "line" || gb.kind !== "line") throw new Invalid("A chamfer joins two lines.", "chamferNotLines");
  const [far1, far2] = farPicks(ga, gb);
  const result = planChamfer(
    { id: corner.a, geom: ga, pick: corner.pickA ? [corner.pickA.x, corner.pickA.y] : far1 },
    { id: corner.b, geom: gb, pick: corner.pickB ? [corner.pickB.x, corner.pickB.y] : far2 },
    specOf(input),
  );
  if (!result.ok) throw result.error;
  const plan = result.plan;
  const construction = isConstruction(draft.sketch, corner.a) && isConstruction(draft.sketch, corner.b);
  const trimmed = trimCorner(draft, { id: corner.a, cut: plan.a }, { id: corner.b, cut: plan.b }, "chamfer", projected, plan.corner);
  // The corner point the sizes hang on: the lines' own end where they met, else a new point where their extensions cross.
  const own = trimmed.rule.points.length > 0;
  const point = own ? undefined : draft.newPoint(plan.corner[0], plan.corner[1]);
  const corner_ = finishCorner(draft, trimmed, point);
  if (corner_ === null) throw new Error("A chamfer keeps its corner point.");
  const line = draft.line(trimmed.aEnd, trimmed.bEnd, { construction });

  const A = plan.a.at;
  const B = plan.b.at;
  // First leg.
  const firstValue: Quantity = names.first ? mm(input.distance.value, names.first) : input.distance;
  const firstId = draft.dimension("distance", [corner_, trimmed.aEnd], firstValue, beside(plan.corner, A, B));
  if (!names.first) names.first = nameOf(draft, firstId);
  if (input.mode === "equal") {
    // The second leg follows the first one's value (a formula on its name): one number for both.
    draft.dimension("distance", [corner_, trimmed.bEnd], mm(input.distance.value, names.first), beside(plan.corner, B, A));
    return trimmed.dropped;
  }
  if (input.mode === "twoDist") {
    const second = input.distance2!;
    const secondValue: Quantity = names.second ? mm(second.value, names.second) : second;
    const secondId = draft.dimension("distance", [corner_, trimmed.bEnd], secondValue, beside(plan.corner, B, A));
    if (!names.second) names.second = nameOf(draft, secondId);
    return trimmed.dropped;
  }
  // distAngle: the angle at the first end between the first line and the chamfer, in the sector that holds the corner.
  const angle = input.angle!;
  const label = { x: (plan.corner[0] + A[0] + B[0]) / 3, y: (plan.corner[1] + A[1] + B[1]) / 3 };
  const sector = angleSectorAt([trimmed.aKept, line], [label.x, label.y], labelGeometryOf({ ...draft.sketch, projected }));
  if (!sector) throw new Invalid("The chamfer runs parallel to the first line: they have no angle.", "dimensionParallel");
  const value: Quantity = names.angle ? { value: angle.value, unit: "deg", expression: names.angle } : angle;
  const id = draft.dimension("angle", sector.refs, value, label);
  const made = draft.sketch.constraints.find((c): c is Dimension => c.id === id)!;
  // The dimension names the two rays (reverse flags) so its value is the inside angle whatever way the lines run.
  draft.replace({ ...made, reverse: sector.reverse, label: labelPlacement("angle", sector.refs, label, labelGeometryOf({ ...draft.sketch, projected }), sector.reverse) });
  if (!names.angle) names.angle = nameOf(draft, id);
  return trimmed.dropped;
}

function apply(draft: ModifyDraft, input: ChamferInput): ModifyResult {
  validate(input);
  const projected = input.projected ?? draft.projected ?? undefined;
  const names: Names = {};
  const dropped = input.corners.flatMap((corner) => chamferCorner(draft, corner, input, projected, names));
  return { notes: [{ kind: "dropped", items: dropped }] };
}

const corners = (p: { a: string; b: string; pickA?: Vec2 | undefined; pickB?: Vec2 | undefined }): ChamferCorner[] => [
  { a: p.a, b: p.b, ...(p.pickA ? { pickA: p.pickA } : {}), ...(p.pickB ? { pickB: p.pickB } : {}) },
];

const chamfer: ModifyModule<"chamfer"> = {
  id: "chamfer",
  step: "chamfer",
  apply,
  command: defineModifyCommand({
    params: object({
      kind: oneOf(["equal", "distAngle", "twoDist"] as const, { description: "equal: both legs the same length. distAngle: the first leg and an angle. twoDist: two legs." }),
      a: string({ minLength: 1, description: "Id of the first line of the corner (it gets the first length)." }),
      b: string({ minLength: 1, description: "Id of the second line of the corner." }),
      distance: quantity("length", { sign: "positive", description: "The length of the first leg from the corner (of both legs for equal)." }),
      distance2: optional(quantity("length", { sign: "positive", description: "twoDist: the length of the second leg from the corner." })),
      angle: optional(quantity("angle", { sign: "positive", description: "distAngle: the angle at the end of the first leg between the leg towards the corner and the chamfer, 0 to 180 degrees." })),
      pickA: optional(vec2({ description: "A point on the first line on the side that stays. Default: the end farther from the corner." })),
      pickB: optional(vec2({ description: "A point on the second line on the side that stays. Default: the end farther from the corner." })),
    }),
    input: (p) => ({
      corners: corners(p),
      mode: p.kind,
      distance: p.distance,
      ...(p.distance2 ? { distance2: p.distance2 } : {}),
      ...(p.angle ? { angle: p.angle } : {}),
    }),
  }),
};


export default chamfer;
