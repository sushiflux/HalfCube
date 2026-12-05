// Which projected curves are references of constraints. Projected geometry is fixed (a constant of the solver, recomputed at every
// rebuild): its points, lines and circles are references like own geometry; its arcs, ellipses, elliptical arcs and splines are drawn,
// snapped to and bound regions, but the engine takes no constraint on them (their end points and centres are references).
import { isProjectedId } from "../../../document/types.ts";

const NO_REFERENCE: ReadonlySet<string> = new Set(["arc", "ellipse", "ellipseArc", "spline"]);

/** Whether a hit or curve of this kind and id is projected geometry that no constraint or dimension may name. */
export function isProjectedNonReference(kind: string, id: string): boolean {
  return NO_REFERENCE.has(kind) && isProjectedId(id);
}
