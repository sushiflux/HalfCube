// An ellipse from its centre, the end of its major axis and its minor radius: three points of the sketch (centre, major end, minor end)
// and the curve over them. The minor end is made on the perpendicular through the centre, a quarter turn counter-clockwise from the major
// end (the way the document stores it); the engine keeps it there. Foci and the minor radius as an unknown are the solver's own business
// and never appear here.
//
// The major radius must be greater than the minor one. Equal radii are a circle, which this curve cannot describe (the solver would
// find no direction for the major axis); the shape refuses them with the reason, and the ellipse tool never
// offers them. The values the user typed become driving dimensions (majorRadius, minorRadius).
import { boolean, object, optional, point, quantity } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, LABEL_OFFSET_MM, type ShapeModule } from "../sketch-shape.ts";

/** The smallest difference of the two radii a shape accepts (mm); below it the solver cannot tell the major axis from the minor one. */
export const MIN_RADIUS_GAP_MM = 1e-4;
/** The smallest minor radius a shape accepts (mm). */
export const MIN_MINOR_RADIUS_MM = 1e-3;

export interface EllipseShapeInput {
  center: PointInput;
  /** An end of the major axis (it may be an existing point). */
  majorEnd: PointInput;
  /**
   * The minor radius in mm, from which the minor end is made on the perpendicular, or the minor end itself as an existing or new point (the
   * tool uses this when the user dragged the second axis longer than the first: the first end then is the minor end).
   */
  minor: { radius: Quantity } | { end: PointInput };
  /** The values the user typed: they become driving dimensions of the radii. */
  dimensions?: { major?: Quantity; minor?: Quantity };
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    ellipse: EllipseShapeInput;
  }
}

const ellipse: ShapeModule<"ellipse"> = {
  id: "ellipse",
  step: "ellipse",
  build(draft, { center, majorEnd, minor, dimensions = {}, construction = false }) {
    const c = draft.point(center);
    const major = draft.point(majorEnd);
    const C = draft.position(c);
    const M = draft.position(major);
    const a = Math.hypot(M.x - C.x, M.y - C.y);
    if (!(a > MIN_MINOR_RADIUS_MM)) throw new Invalid("The end of the major axis must be away from the centre of an ellipse.", "ellipseMajorOnCentre");
    const ux = (M.x - C.x) / a;
    const uy = (M.y - C.y) / a;
    let minorId: string;
    if ("radius" in minor) {
      if (minor.radius.unit !== "mm" || !(minor.radius.value > 0)) throw new Invalid("The minor radius of an ellipse must be a positive length in mm.");
      // A quarter turn counter-clockwise from the major end: (ux, uy) turned to (-uy, ux).
      minorId = draft.newPoint(C.x - uy * minor.radius.value, C.y + ux * minor.radius.value);
    } else {
      minorId = draft.point(minor.end);
    }
    const N = draft.position(minorId);
    const b = Math.hypot(N.x - C.x, N.y - C.y);
    if (!(b >= MIN_MINOR_RADIUS_MM)) throw new Invalid(`The minor radius of an ellipse must be at least ${MIN_MINOR_RADIUS_MM} mm.`, "ellipseMinorSmall");
    if (!(a - b >= MIN_RADIUS_GAP_MM)) {
      throw a >= b
        ? new Invalid("The major and the minor radius of an ellipse must differ; equal radii make a circle, which the circle tool draws.", "ellipseRadiiEqual")
        : new Invalid("The major radius of an ellipse must be greater than its minor radius.", "ellipseMinorLarger");
    }
    const id = draft.ellipse(c, major, minorId, { construction });
    // Each number sits beside its half axis.
    if (dimensions.major) draft.dimension("majorRadius", [id], dimensions.major, { x: C.x + ux * (a / 2) - uy * LABEL_OFFSET_MM, y: C.y + uy * (a / 2) + ux * LABEL_OFFSET_MM });
    if (dimensions.minor) draft.dimension("minorRadius", [id], dimensions.minor, { x: (C.x + N.x) / 2 + ux * LABEL_OFFSET_MM, y: (C.y + N.y) / 2 + uy * LABEL_OFFSET_MM });
  },
  command: defineShapeCommand({
    params: object({
      center: point({ description: "The centre of the ellipse." }),
      majorEnd: point({ description: "An end of the major axis (the longer one)." }),
      minorRadius: quantity("length", { sign: "positive", description: "The minor radius; it must be smaller than the distance from the centre to majorEnd. The end of the minor axis is made a quarter turn counter-clockwise from majorEnd." }),
      construction: optional(boolean({ description: "A construction ellipse belongs to no profile (default false)." })),
    }),
    input: (p) => ({ center: p.center, majorEnd: p.majorEnd, minor: { radius: p.minorRadius }, ...(p.construction !== undefined ? { construction: p.construction } : {}) }),
  }),
};

export default ellipse;
