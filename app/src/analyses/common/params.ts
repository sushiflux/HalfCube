// Settings several analysis kinds take, as parameters of the commands. A kind lists its own in `settings` of its descriptor; every one is optional.
import { boolean, number, object, oneOf, optional, type Param } from "../../commands/params.ts";
import type { GeomRef, SectionPlane } from "../../document/types.ts";
import { geomRef } from "../../steps/construction-common/params.ts";
import { directionRef } from "../../steps/split-common/params.ts";

/** How finely the faces are cut and whether the body edges are drawn over the colours. */
export const accuracyParam = optional(oneOf(["fine", "veryFine"] as const));
export const showEdgesParam = optional(boolean());

/** A direction: a plane or flat face (its normal), or an axis, a straight edge or a sketch line. */
export const directionParam = (description: string): Param<GeomRef, true> => optional(directionRef({ description }));

const vector = object({ x: number(), y: number(), z: number() });
const freePlane = object({ kind: oneOf(["free"] as const), point: vector, normal: vector }, { description: "A plane bound to no geometry: a point of it (mm) and its normal." });
const boundPlane = geomRef("plane");

/** The plane of a section: an origin plane, a construction plane, a plane of a coordinate system, a flat face, or a free plane. */
export const sectionPlaneParam: Param<SectionPlane, true> = optional({
  schema: { oneOf: [boundPlane.schema, freePlane.schema], description: "Section: the plane the cut starts from." },
  optional: false,
  parse(input, env, path) {
    const free = typeof input === "object" && input !== null && (input as { kind?: unknown }).kind === "free";
    // A reference that serves a plane is one of the kinds of SectionPlane (GEOM_KIND_FITS); the document check holds it to the parts of a coordinate system.
    return free ? freePlane.parse(input, env, path) : (boundPlane.parse(input, env, path) as ReturnType<Param<SectionPlane>["parse"]>);
  },
});
