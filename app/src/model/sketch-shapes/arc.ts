// An arc from its centre, its start and its end, optionally tangent to the line or arc that ends where it starts and with a driving radius.
// The sketch stores the arc counter-clockwise from the start to the end, so the tools hand over the end points in that order (the tool that
// lets the user draw clockwise swaps them). The three arc tools (three points, centre point, tangent) differ only in how they find the three
// points; this shape is the one thing they all make.
import { object, optional, boolean, point, quantity, string } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import { ccwSweep } from "../arc-math.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

export interface ArcShapeInput {
  center: PointInput;
  /** The start of the arc: the end the arc leaves counter-clockwise from. */
  start: PointInput;
  /** The end of the arc, at the same distance from the centre as the start. */
  end: PointInput;
  /** The id of a line or arc that has the arc's start or end point as one of its end points: the arc is made tangent to it there. */
  tangentTo?: string;
  /** A driving radius dimension (the typed radius). */
  radius?: Quantity;
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    arc: ArcShapeInput;
  }
}

/** How much the distances of the start and the end from the centre may differ (relative to the radius) before the arc is refused. */
const RADIUS_TOLERANCE = 1e-6;

const arc: ShapeModule<"arc"> = {
  id: "arc",
  step: "arc",
  build(draft, { center, start, end, tangentTo, radius, construction = false }) {
    const c = draft.point(center);
    const s = draft.point(start);
    const e = draft.point(end);
    if (new Set([c, s, e]).size < 3) throw new Invalid("An arc needs three different points: centre, start and end.", "pointsSame");
    const C = draft.position(c);
    const S = draft.position(s);
    const E = draft.position(e);
    const rs = Math.hypot(S.x - C.x, S.y - C.y);
    const re = Math.hypot(E.x - C.x, E.y - C.y);
    if (!(rs > 0)) throw new Invalid("The start of an arc must not lie on its centre.", "onCentre");
    if (Math.abs(rs - re) > RADIUS_TOLERANCE * Math.max(1, rs)) throw new Invalid("The start and the end of an arc must be at the same distance from its centre.", "arcRadiiDiffer");
    if (Math.hypot(E.x - S.x, E.y - S.y) <= RADIUS_TOLERANCE * Math.max(1, rs)) throw new Invalid("An arc needs a start and an end at different places.", "pointsSame");
    if (radius && (radius.unit !== "mm" || !(radius.value > 0))) throw new Invalid("An arc radius must be a positive length in mm.");
    if (tangentTo !== undefined) {
      // The partner must be a line or arc of the sketch that ends at the start or the end of the new arc: that is where the two touch.
      const line = draft.sketch.lines.find((l) => l.id === tangentTo);
      const other = (draft.sketch.arcs ?? []).find((a) => a.id === tangentTo);
      const ends = line ? [line.p1, line.p2] : other ? [other.start, other.end] : null;
      if (!ends) throw new Invalid(`The sketch has no line or arc "${tangentTo}" the arc could be tangent to.`);
      if (!ends.some((p) => p === s || p === e)) throw new Invalid(`The arc must start or end where "${tangentTo}" ends to be tangent to it.`, "arcTangentStart");
    }
    const id = draft.arc(c, s, e, { construction });
    if (tangentTo !== undefined) draft.constraint("tangent", [tangentTo, id]);
    if (radius) {
      const start = Math.atan2(S.y - C.y, S.x - C.x);
      const middle = start + ccwSweep(start, Math.atan2(E.y - C.y, E.x - C.x)) / 2;
      const at = rs + LABEL_OFFSET_MM;
      draft.dimension("radius", [id], radius, { x: C.x + at * Math.cos(middle), y: C.y + at * Math.sin(middle) });
    }
  },
  command: defineShapeCommand<"arc", ReturnType<typeof arcParams>>({
    params: object(arcParams()),
    input: (p) => ({
      center: p.center,
      start: p.start,
      end: p.end,
      ...(p.tangentTo !== undefined ? { tangentTo: p.tangentTo } : {}),
      ...(p.radius !== undefined ? { radius: p.radius } : {}),
      ...(p.construction !== undefined ? { construction: p.construction } : {}),
    }),
  }),
};

function arcParams() {
  return {
    center: point({ description: "The centre of the arc." }),
    start: point({ description: "The start of the arc. The arc runs counter-clockwise from the start to the end." }),
    end: point({ description: "The end of the arc, at the same distance from the centre as the start." }),
    tangentTo: optional(string({ minLength: 1, description: "A line or arc that ends at the start or the end of the arc: the arc is made tangent to it there." })),
    radius: optional(quantity("length", { sign: "positive", description: "A driving radius dimension for the arc." })),
    construction: optional(boolean({ description: "A construction arc belongs to no profile." })),
  };
}

export default arc;
