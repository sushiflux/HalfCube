// A regular polygon with three or more sides, in three variants:
//   inner  the corners lie on a helper circle (the circle is the polygon's circumcircle); the size is its diameter;
//   outer  the sides touch a helper circle (the polygon's incircle); the size is its diameter. Equal sides alone would leave a rhombus free,
//          so a second helper circle through the corners (concentric, it shares the centre point) keeps the polygon regular;
//   edge   built on one edge, on its left; the corners lie on a helper circle; the size is the length of that edge.
// What keeps it regular: equal sides and corners on a circle (an equilateral polygon inscribed in a circle is regular). They are ONE constraint of
// the kind "polygon" (the circle, then the sides in chain order), so the sketch shows one symbol and deleting it takes the whole rule away,
// never half of it. An older polygon keeps its single constraints (pointOnCurve per corner, equal between neighbours) and stays valid.
// With the size dimension three degrees of freedom are left: the position (two) and the turn. The helper circles are construction circles.
// The size dimension is made only for a size that was typed (or given by a command): a size taken from the pointer sets the polygon's size and
// no dimension, and a first corner that is held by an existing point fixes the size by itself, so a dimension on top would be redundant.
import { failParams } from "../../commands/registry.ts";
import { count, number, object, oneOf, optional, point, quantity } from "../../commands/params.ts";
import type { Quantity, Scalar } from "../../document/types.ts";
import { isSideCount, MAX_POLYGON_SIDES, MIN_POLYGON_SIDES, polygonAroundCircle, polygonInCircle, polygonOnEdge, type Pt, type RegularPolygon } from "../arc-math.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeDraft, type ShapeModule } from "../sketch-shape.ts";

export type PolygonShapeInput =
  | {
      mode: "inner" | "outer";
      /** The number of sides, or that number with the formula it follows. */
      sides: number | Scalar;
      center: PointInput;
      /** The diameter of the helper circle that carries the dimension: the circle through the corners (inner) or the one the sides touch (outer). */
      diameter: Quantity;
      /** Degrees counter-clockwise from +u: where the first corner lies (inner) or the middle of the first side (outer). Default 0. */
      angle?: number;
      /** Inner only: an existing point (or a place on a curve) the first corner is tied to; it must lie where the angle and the diameter put it. It fixes the size: no diameter dimension is made. */
      firstCorner?: PointInput;
      /** Whether the diameter becomes a driving dimension. Default true (a value that is given is a typed one); false: it only sizes the drawing. */
      dimension?: boolean;
    }
  | {
      mode: "edge";
      sides: number | Scalar;
      /** The first corner and the second one: the polygon lies on the left of the direction from `from` to `to`. */
      from: PointInput;
      to: PointInput;
      /** The length of that first edge, as a driving dimension. */
      length: Quantity;
      /** Whether the length becomes a driving dimension. Default true (a value that is given is a typed one); false: it only sizes the drawing. */
      dimension?: boolean;
    };

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    polygon: PolygonShapeInput;
  }
}

const positiveLength = (q: Quantity, what: string): void => {
  if (q.unit !== "mm" || !(q.value > 0)) throw new Invalid(`${what} must be a positive length in mm.`);
};

/**
 * The sides as lines from corner i to corner i + 1 (each starts where the one before it ends, the last ends at the first corner), tied together
 * by one polygon constraint: every corner on the helper circle, all sides equal.
 */
function sides(draft: ShapeDraft, corners: string[], helper: string, expression: string | undefined): string[] {
  const lines = corners.map((p, i) => draft.line(p, corners[(i + 1) % corners.length]!));
  draft.constraint("polygon", [helper, ...lines], expression === undefined ? {} : { sidesExpression: expression });
  return lines;
}

/** The corner points of a polygon: the ones given first (existing or tied points), new free points for the rest. */
function cornerPoints(draft: ShapeDraft, poly: RegularPolygon, given: Record<number, string>): string[] {
  return poly.vertices.map((v: Pt, i) => given[i] ?? draft.newPoint(v[0], v[1]));
}

const polygon: ShapeModule<"polygon"> = {
  id: "polygon",
  step: "polygon",
  build(draft, input) {
    const n = typeof input.sides === "number" ? input.sides : input.sides.value;
    const expression = typeof input.sides === "number" ? undefined : input.sides.expression;
    if (!isSideCount(n)) throw new Invalid(`A polygon needs ${MIN_POLYGON_SIDES} to ${MAX_POLYGON_SIDES} sides, got ${n}.`, "polygonSides", { min: MIN_POLYGON_SIDES, max: MAX_POLYGON_SIDES, got: n });
    if (input.mode === "edge") {
      positiveLength(input.length, "The length of a polygon edge");
      const a = draft.point(input.from);
      const b = draft.point(input.to);
      if (a === b) throw new Invalid("A polygon edge needs two different points.", "pointsSame");
      const A = draft.position(a);
      const B = draft.position(b);
      const poly = polygonOnEdge([A.x, A.y], [B.x, B.y], n);
      if (!poly) throw new Invalid("The two points of a polygon edge must be at different places.", "pointsSame");
      const corners = cornerPoints(draft, poly, { 0: a, 1: b });
      const middle = draft.newPoint(poly.center[0], poly.center[1]);
      const circle = draft.circle(middle, poly.circumRadius, { construction: true });
      const lines = sides(draft, corners, circle, expression);
      // The label sits outside the first edge (away from the centre).
      const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
      const away = { x: mid.x - poly.center[0], y: mid.y - poly.center[1] };
      const l = Math.hypot(away.x, away.y) || 1;
      if (input.dimension ?? true) draft.dimension("distance", [lines[0]!], input.length, { x: mid.x + (away.x / l) * LABEL_OFFSET_MM, y: mid.y + (away.y / l) * LABEL_OFFSET_MM });
      return;
    }
    positiveLength(input.diameter, "The diameter of a polygon");
    const c = draft.point(input.center);
    const C = draft.position(c);
    const angle = ((input.angle ?? 0) * Math.PI) / 180;
    const r = input.diameter.value / 2;
    const inner = input.mode === "inner";
    const poly = inner ? polygonInCircle([C.x, C.y], r, angle, n) : polygonAroundCircle([C.x, C.y], r, angle, n);
    const first = inner && input.firstCorner ? draft.point(input.firstCorner) : undefined;
    if (first === c) throw new Invalid("The first corner of a polygon must not be its centre.", "onCentre");
    const corners = cornerPoints(draft, poly, first ? { 0: first } : {});
    // The circle through the corners always exists (it keeps the polygon regular); the circle the sides touch is the one the user sized.
    const through = draft.circle(c, poly.circumRadius, { construction: true });
    const sized = inner ? through : draft.circle(c, poly.apothem, { construction: true });
    const lines = sides(draft, corners, through, expression);
    if (!inner) draft.constraint("tangent", [lines[0]!, sized]);
    if ((input.dimension ?? true) && first === undefined) {
      const reach = input.diameter.value / 2;
      draft.dimension("diameter", [sized], input.diameter, { x: C.x + reach * 0.7071 + LABEL_OFFSET_MM, y: C.y + reach * 0.7071 + LABEL_OFFSET_MM });
    }
  },
  command: defineShapeCommand({
    params: object({
      mode: oneOf(["inner", "outer", "edge"] as const, {
        description: "inner: corners on a circle of the given diameter. outer: sides touch a circle of the given diameter. edge: built on the edge from `from` to `to`.",
      }),
      sides: optional(count({ min: MIN_POLYGON_SIDES, max: MAX_POLYGON_SIDES, description: "Number of sides, 3 to 100, or a formula that gives it. Default 6." })),
      center: optional(point({ description: "inner and outer: the centre." })),
      diameter: optional(quantity("length", { sign: "positive", description: "inner and outer: the diameter of the helper circle." })),
      angle: optional(number({ description: "inner and outer: degrees counter-clockwise from +u: the first corner (inner) or the middle of the first side (outer). Default 0." })),
      from: optional(point({ description: "edge: the first corner. The polygon lies on the left of the direction from `from` to `to`." })),
      to: optional(point({ description: "edge: the second corner." })),
      length: optional(quantity("length", { sign: "positive", description: "edge: the length of the first edge (a driving dimension)." })),
    }),
    input: (p) => {
      const sidesWanted = p.sides ?? 6;
      const missing = (names: string[]): never =>
        failParams(names.map((path) => ({ path, message: `The polygon mode "${p.mode}" needs "${path}".` })));
      if (p.mode === "edge") {
        if (!p.from || !p.to || !p.length) return missing(["from", "to", "length"].filter((k) => !p[k as "from"]));
        return { mode: "edge", sides: sidesWanted, from: p.from, to: p.to, length: p.length };
      }
      if (!p.center || !p.diameter) return missing(["center", "diameter"].filter((k) => !p[k as "center"]));
      return { mode: p.mode, sides: sidesWanted, center: p.center, diameter: p.diameter, ...(p.angle !== undefined ? { angle: p.angle } : {}) };
    },
  }),
};

export default polygon;
