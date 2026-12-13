// Which projected curves are references of constraints. Projected geometry is fixed (a constant of the solver, recomputed at every
// rebuild): its points, lines, circles and arcs are references like own geometry, and so are its ellipses, elliptical arcs and splines that the
// engine takes into the solver (model/projected-references.ts). Those it keeps out (an ellipse whose radii nearly meet, a rational spline, ...)
// stay drawn, snapped to and bound regions, but no constraint can name them: a point put on one only gets its position.
import { isProjectedId } from "../../../document/types.ts";
import type { ProjectedGeometry } from "../../../engine/generated/protocol.ts";
import { isProjectedReferenceCurve } from "../../../model/projected-references.ts";

const CURVES_WITH_OWN_KINDS: ReadonlySet<string> = new Set(["arc", "ellipse", "ellipseArc", "spline"]);

/** Whether a hit or curve of this kind and id is a projected arc, ellipse, elliptical arc or spline (which of them a constraint can name: `isProjectedNonReference`). */
export function isProjectedArcKind(kind: string, id: string): boolean {
  return CURVES_WITH_OWN_KINDS.has(kind) && isProjectedId(id);
}

/** Whether a hit or curve of this kind and id is projected geometry of the sketch that no constraint or dimension may name (judged on the sketch's projection). */
export function isProjectedNonReference(kind: string, id: string, projected: ProjectedGeometry | null | undefined): boolean {
  return isProjectedArcKind(kind, id) && !isProjectedReferenceCurve(projected, id);
}
