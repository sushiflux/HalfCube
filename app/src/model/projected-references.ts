// Which projected geometry of a sketch constraints and dimensions can name, and as what. Projected geometry is fixed: every value is a
// constant of the solver, own geometry is tied to it with the ordinary constraints (protocol ProjectedGeometry). Its points, lines, circles
// and arcs are references like own ones; so are its ellipses, elliptical arcs and splines, except those the engine keeps out of the solver
// (model::readSketch, FixedCurves in engine/src/model/document.cpp): an ellipse whose radii nearly meet, a rational spline, a spline of a
// degree or knot layout the sketch's own splines cannot have. Those stay drawn and snapped to; a constraint on one would be left out
// (projected_lost), so the tools never offer them. Pure functions, tested in Node.
import type { ProjectedGeometry, ProjectedSpline } from "../engine/generated/protocol.ts";

/** What a projected element is as a reference of constraints. */
export type ProjectedReferenceKind = "point" | "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline";

/** Twice the engine's least gap between the radii of an ellipse (kMinEllipseGap, mm), as FixedCurves checks it. */
const MIN_ELLIPSE_GAP = 2e-6;

/** The rules of the sketch's own splines, without weights: degree 2 to 5, clamped when open, strictly increasing knots, multiplicities that fit the poles. */
function solverTakesSpline(sp: ProjectedSpline): boolean {
  if (sp.weights?.some((w) => w !== 1)) return false;
  const periodic = sp.periodic === true;
  if (sp.degree < 2 || sp.degree > 5 || sp.poles.length < 2 || sp.knots.length < 2 || sp.knots.length !== sp.mults.length) return false;
  if (!periodic && (sp.start === undefined || sp.end === undefined)) return false;
  for (let k = 1; k < sp.knots.length; k++) if (!(sp.knots[k]! > sp.knots[k - 1]!)) return false;
  let sum = 0;
  for (const [k, m] of sp.mults.entries()) {
    const end = !periodic && (k === 0 || k === sp.mults.length - 1);
    if (end ? m !== sp.degree + 1 : m < 1 || m > sp.degree) return false;
    sum += m;
  }
  return periodic ? sp.mults[0] === sp.mults[sp.mults.length - 1] && sum - sp.mults[sp.mults.length - 1]! === sp.poles.length : sum === sp.poles.length + sp.degree + 1;
}

/** The kind of the projected element id as a reference of constraints, or null when the sketch has no such element or no constraint can name it. */
export function projectedReferenceKind(projected: ProjectedGeometry | null | undefined, id: string): ProjectedReferenceKind | null {
  if (!projected) return null;
  if (projected.points.some((p) => p.id === id)) return "point";
  if (projected.lines.some((l) => l.id === id)) return "line";
  if (projected.circles.some((c) => c.id === id)) return "circle";
  if (projected.arcs.some((a) => a.id === id)) return "arc";
  const ellipse = projected.ellipses?.find((e) => e.id === id);
  if (ellipse) return ellipse.majorRadius - ellipse.minorRadius >= MIN_ELLIPSE_GAP ? "ellipse" : null;
  const piece = projected.ellipseArcs?.find((e) => e.id === id);
  if (piece) return piece.majorRadius - piece.minorRadius >= MIN_ELLIPSE_GAP && piece.start !== piece.end ? "ellipseArc" : null;
  const spline = projected.splines?.find((s) => s.id === id);
  if (spline) return solverTakesSpline(spline) ? "spline" : null;
  return null;
}

/** True for a projected curve (not a point) constraints and dimensions can name. */
export function isProjectedReferenceCurve(projected: ProjectedGeometry | null | undefined, id: string): boolean {
  const kind = projectedReferenceKind(projected, id);
  return kind !== null && kind !== "point";
}

/** The part of a sketch the end point rule reads (model/sketch-joints.ts, JointSketch), as far as these lists go. */
export interface WithEnds {
  lines: readonly { id: string; p1: string; p2: string }[];
  arcs?: readonly { id: string; start: string; end: string }[];
  ellipseArcs?: readonly { id: string; start: string; end: string }[];
  conics?: readonly { id: string; start: string; end: string }[];
  splines?: readonly { id: string; poles: readonly string[]; periodic?: boolean }[];
  constraints: readonly { kind: string; refs: readonly string[] }[];
}

/**
 * The sketch with the projected curves that have ends and that constraints can name (lines, arcs, elliptical arcs, open splines) added to
 * its lists, so the end point rule (model/sketch-joints.ts) sees where an own curve meets one of them: a tangent at the end of a projected
 * spline holds at that joint, as between two own curves. An open projected spline ends at its start and end points (its first and last pole).
 */
export function withProjectedEnds(s: WithEnds, projected: ProjectedGeometry | null | undefined): WithEnds {
  if (!projected) return s;
  const takes = (id: string): boolean => projectedReferenceKind(projected, id) !== null;
  return {
    constraints: s.constraints,
    ...(s.conics ? { conics: s.conics } : {}),
    lines: [...s.lines, ...projected.lines],
    arcs: [...(s.arcs ?? []), ...projected.arcs],
    ellipseArcs: [...(s.ellipseArcs ?? []), ...(projected.ellipseArcs ?? []).filter((e) => takes(e.id))],
    splines: [
      ...(s.splines ?? []),
      ...(projected.splines ?? [])
        .filter((sp) => takes(sp.id))
        .map((sp) => ({ id: sp.id, poles: sp.periodic === true ? [] : [sp.start!, sp.end!], periodic: sp.periodic === true })),
    ],
  };
}
