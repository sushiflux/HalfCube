// A slot: a stadium with round ends, straight or bent along an arc. Its width is the one value it carries (a diameter dimension of an end
// arc, made only for a width that was typed or given by a command; a width taken from the pointer only sizes the drawing); everything else is
// left to the user, as with the rectangle.
//   straight  two end arcs at the cap centres c1 and c2, two straight sides, tangent where they meet the arcs, equal end radii, and a
//             centre line between the cap centres (a construction line);
//   arc       four arcs: the outer and the inner side around one centre, and the two round caps at the cap centres on the centre arc. Their
//             tangents tie the caps to the sides; equal cap radii and a centre arc would be implied by the arc rules, so they are not added
//             (they would only be redundant).
// The five slot tools (centres, overall length, centre and end, three point arc, centre point arc) all end here: they differ in how they find
// the cap centres and the width.
import { failParams } from "../../commands/registry.ts";
import { object, oneOf, optional, point, quantity } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import { slotAroundArc, slotStraight } from "../arc-math.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export type SlotShapeInput =
  | {
      kind: "straight";
      /** The centres of the two end arcs. */
      c1: PointInput;
      c2: PointInput;
      width: Quantity;
      /** Whether the width becomes a driving dimension. Default true (a value that is given is a typed one); false: it only sizes the drawing. */
      dimension?: boolean;
      /** An existing point the slot is centred on: it is tied to the middle of the centre line (it must lie there already). */
      middle?: PointInput;
    }
  | {
      kind: "arc";
      /** The centre the slot is bent around. */
      center: PointInput;
      /** The centres of the two end arcs, on the centre arc, counter-clockwise from `cap1` to `cap2`. */
      cap1: PointInput;
      cap2: PointInput;
      width: Quantity;
      /** Whether the width becomes a driving dimension (see the straight slot). */
      dimension?: boolean;
    };

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    slot: SlotShapeInput;
  }
}

/** How much the two cap centres of an arc slot may differ in their distance from the centre (relative to it). */
const RADIUS_TOLERANCE = 1e-6;

const slot: ShapeModule<"slot"> = {
  id: "slot",
  step: "slot",
  build(draft, input) {
    if (input.width.unit !== "mm" || !(input.width.value > 0)) throw new Invalid("The width of a slot must be a positive length in mm.");
    const r = input.width.value / 2;
    if (input.kind === "straight") {
      const p1 = draft.point(input.c1);
      const p2 = draft.point(input.c2);
      if (p1 === p2) throw new Invalid("A slot needs two different centres.", "pointsSame");
      const P1 = draft.position(p1);
      const P2 = draft.position(p2);
      const corners = slotStraight([P1.x, P1.y], [P2.x, P2.y], r);
      if (!corners) throw new Invalid("The two centres of a slot must be at different places.", "pointsSame");
      const middle = input.middle ? draft.point(input.middle) : undefined;
      const a = draft.newPoint(corners.a[0], corners.a[1]);
      const b = draft.newPoint(corners.b[0], corners.b[1]);
      const c = draft.newPoint(corners.c[0], corners.c[1]);
      const d = draft.newPoint(corners.d[0], corners.d[1]);
      const end1 = draft.arc(p1, a, b);
      const end2 = draft.arc(p2, c, d);
      const leftSide = draft.line(a, d);
      const rightSide = draft.line(b, c);
      const axis = draft.line(p1, p2, { role: "centerline" });
      draft.constraint("tangent", [leftSide, end1]);
      draft.constraint("tangent", [leftSide, end2]);
      draft.constraint("tangent", [rightSide, end1]);
      draft.constraint("tangent", [rightSide, end2]);
      draft.constraint("equal", [end1, end2]);
      if (middle) draft.constraint("midpoint", [middle, axis]);
      if (input.dimension ?? true) draft.dimension("diameter", [end1], input.width, { x: P1.x - r * 0.7071 - LABEL_OFFSET_MM, y: P1.y + r * 0.7071 + LABEL_OFFSET_MM });
      return;
    }
    const centre = draft.point(input.center);
    const k1 = draft.point(input.cap1);
    const k2 = draft.point(input.cap2);
    if (new Set([centre, k1, k2]).size < 3) throw new Invalid("An arc slot needs three different points: centre and the two cap centres.", "pointsSame");
    const C = draft.position(centre);
    const K1 = draft.position(k1);
    const K2 = draft.position(k2);
    const r1 = Math.hypot(K1.x - C.x, K1.y - C.y);
    const r2 = Math.hypot(K2.x - C.x, K2.y - C.y);
    if (Math.abs(r1 - r2) > RADIUS_TOLERANCE * Math.max(1, r1)) throw new Invalid("The two cap centres of an arc slot must be at the same distance from its centre.", "slotCapsDiffer");
    const corners = slotAroundArc([C.x, C.y], [K1.x, K1.y], [K2.x, K2.y], r);
    if (!corners) throw new Invalid("The slot is too wide for its arc: the width must be less than twice the radius of the arc through the cap centres.", "slotTooWide");
    const o1 = draft.newPoint(corners.outer1[0], corners.outer1[1]);
    const o2 = draft.newPoint(corners.outer2[0], corners.outer2[1]);
    const i1 = draft.newPoint(corners.inner1[0], corners.inner1[1]);
    const i2 = draft.newPoint(corners.inner2[0], corners.inner2[1]);
    const outer = draft.arc(centre, o1, o2);
    const inner = draft.arc(centre, i1, i2);
    const cap1 = draft.arc(k1, i1, o1);
    const cap2 = draft.arc(k2, o2, i2);
    draft.constraint("tangent", [outer, cap1]);
    draft.constraint("tangent", [outer, cap2]);
    draft.constraint("tangent", [inner, cap1]);
    draft.constraint("tangent", [inner, cap2]);
    if (input.dimension ?? true) draft.dimension("diameter", [cap1], input.width, { x: K1.x - r * 0.7071 - LABEL_OFFSET_MM, y: K1.y + r * 0.7071 + LABEL_OFFSET_MM });
  },
  command: defineShapeCommand({
    params: object({
      kind: oneOf(["straight", "arc"] as const, { description: "straight: between two cap centres. arc: bent around a centre, the cap centres run counter-clockwise from cap1 to cap2." }),
      width: quantity("length", { sign: "positive", description: "The width of the slot (a driving dimension)." }),
      c1: optional(point({ description: "straight: the centre of the first end arc." })),
      c2: optional(point({ description: "straight: the centre of the second end arc." })),
      middle: optional(point({ description: "straight: an existing point the slot is centred on (it must lie in the middle between c1 and c2)." })),
      center: optional(point({ description: "arc: the centre the slot is bent around." })),
      cap1: optional(point({ description: "arc: the centre of the first end arc, at the same distance from `center` as cap2." })),
      cap2: optional(point({ description: "arc: the centre of the second end arc." })),
    }),
    input: (p) => {
      const missing = (names: string[]): never => failParams(names.map((path) => ({ path, message: `The slot kind "${p.kind}" needs "${path}".` })));
      if (p.kind === "straight") {
        if (!p.c1 || !p.c2) return missing(["c1", "c2"].filter((k) => !p[k as "c1"]));
        return { kind: "straight", c1: p.c1, c2: p.c2, width: p.width, ...(p.middle ? { middle: p.middle } : {}) };
      }
      if (!p.center || !p.cap1 || !p.cap2) return missing(["center", "cap1", "cap2"].filter((k) => !p[k as "center"]));
      return { kind: "arc", center: p.center, cap1: p.cap1, cap2: p.cap2, width: p.width };
    },
  }),
};

export default slot;
