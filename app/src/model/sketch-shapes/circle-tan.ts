// A circle that touches two or three curves (lines, circles, arcs of the sketch). The circle itself is worked out here from the curves'
// positions (model/tangent-circles.ts: all circles that touch them, then the one whose touch points lie nearest to the points the user
// clicked); the solver then holds it with one tangent constraint per curve. With two curves the radius is given and becomes a driving
// dimension of the circle when it was typed (a radius taken from the pointer only sizes the circle and sets no dimension); with three curves
// nothing else is needed and no dimension is set (the three tangents fix the circle).
//
// Its command is sketch.circleTan.add: the id of a command is dotted lower camel case, so the hyphen of the shape id (like the name of its
// file) becomes a capital letter there (commandWord in commands/builtin-sketch.ts).
import { array, boolean, object, optional, quantity, string, vec2 } from "../../commands/params.ts";
import type { Quantity, Vec2 } from "../../document/types.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";
import { nearestTangentCircle, tangentCircles, tangentTargetOf, type TangentTarget } from "../tangent-circles.ts";

export interface CircleTanShapeInput {
  /** The ids of the two or three curves (lines, circles or arcs of the sketch) the circle touches. */
  targets: string[];
  /** Where the user clicked on each curve, in the order of `targets`: the circle that touches them nearest to these points is made. */
  near: Vec2[];
  /** Two curves only: the radius of the circle (a driving dimension unless `dimension` is false; it may be a formula). */
  radius?: Quantity;
  /** Whether the radius becomes a driving dimension. Default true (a value that is given is a typed one); false: it only sizes the circle. */
  dimension?: boolean;
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    "circle-tan": CircleTanShapeInput;
  }
}

const circleTan: ShapeModule<"circle-tan"> = {
  id: "circle-tan",
  step: "circle",
  build(draft, { targets: ids, near, radius, dimension = true, construction = false }) {
    if (ids.length !== 2 && ids.length !== 3) throw new Invalid(`A tangent circle touches two or three curves, got ${ids.length}.`);
    if (new Set(ids).size !== ids.length) throw new Invalid("A tangent circle needs different curves.");
    if (near.length !== ids.length) throw new Invalid("A tangent circle needs one clicked point on each of its curves.");
    if (ids.length === 2 && !radius) throw new Invalid("A circle that touches two curves needs a radius.");
    if (ids.length === 3 && radius) throw new Invalid("A circle that touches three curves has no radius to choose.");
    if (radius && (radius.unit !== "mm" || !(radius.value > 0))) throw new Invalid("A circle radius must be a positive length in mm.");
    const targets: TangentTarget[] = ids.map((id) => {
      const target = tangentTargetOf(draft.sketch, id);
      if (!target) throw new Invalid(`"${id}" is no line, circle or arc of the sketch a circle can touch.`);
      return target;
    });
    const found = tangentCircles(targets, radius?.value);
    const chosen = nearestTangentCircle(found, near);
    if (!chosen) {
      throw radius ? new Invalid(`No circle with the radius ${radius.value} mm touches these curves.`, "noTangentCircleRadius") : new Invalid("No circle touches these three curves.", "noTangentCircle");
    }
    const m = draft.newPoint(chosen.center[0], chosen.center[1]);
    const circle = draft.circle(m, chosen.radius, { construction });
    // The curve first, the circle second: the solver reads a line's tangent partner in that order.
    for (const id of ids) draft.constraint("tangent", [id, circle]);
    if (radius && dimension) {
      draft.dimension("radius", [circle], radius, { x: chosen.center[0] + chosen.radius * 0.7071 + LABEL_OFFSET_MM, y: chosen.center[1] + chosen.radius * 0.7071 + LABEL_OFFSET_MM });
    }
  },
  command: defineShapeCommand({
    params: object({
      targets: array(string({ minLength: 1 }), { minItems: 2, maxItems: 3, description: "The ids of the two or three lines, circles or arcs of the open sketch the circle touches." }),
      near: array(vec2(), { minItems: 2, maxItems: 3, description: "Where each curve is meant to be touched (sketch coordinates, mm), in the order of targets; the circle nearest to these points is made." }),
      radius: optional(quantity("length", { sign: "positive", description: "Two curves only: the radius of the circle (a driving dimension). Three curves: absent." })),
      construction: optional(boolean()),
    }),
    input: (p) => ({
      targets: p.targets,
      near: p.near,
      ...(p.radius ? { radius: p.radius } : {}),
      ...(p.construction !== undefined ? { construction: p.construction } : {}),
    }),
  }),
};

export default circleTan;
