// The curves a sketch's projections bring in (StepStatus.projected), as the 3D view draws and picks them in a FINISHED sketch: a rib or a web may
// run along such a curve (the engine reads it from the solved sketch, see the rib's curves in the protocol), so a finished sketch with projections
// shows them and a click names them by their id ("@edge:b2/f4:start:t2").
//
// The view numbers the entities of a sketch (SketchEntity.id is a number), the ids of projected curves are text. A projected curve gets the number
// PROJECTED_ENTITY_BASE + its place in the list of the sketch's projected curves (lines, circles, arcs, ellipses, elliptical arcs, splines, each
// list in the order the engine sends it: sorted by id). The own curves of a sketch have the digits of their ids (view-bridge.ts entityNumber), far
// below the base. The numbers belong to one answer of the engine: a click is turned into the reference the step stores AT ONCE (chain-pick.ts),
// and what is stored is the id, never the number.
//
// Only what came from a projection of the sketch is offered (the engine tags it, ProjectedOrigin): the edges of the face the sketch lies on are
// edges of a body, which a rib names as body edges. A rational spline is left out, as everywhere the scene draws projected geometry. Pure
// functions, run in Node.
import type { ProjectedGeometry, ProjectedPoint } from "../engine/generated/protocol.ts";
import { ellipseParameter, tessellateEllipse, tessellateEllipseArc, tessellateSpline } from "../viewport/sketch/curves.ts";
import type { SketchGeometry } from "../viewport/types.ts";

/** The first number of a projected curve in the view; own curves of a sketch are numbered by the digits of their ids, far below it. */
export const PROJECTED_ENTITY_BASE = 1_000_000;

/** What one projected curve is for the view: its id, the number it has there, its shape, and whether it is a closed curve. */
export interface ProjectedCurve {
  id: string;
  number: number;
  geometry: SketchGeometry;
  /** A circle or an ellipse (a rib and a web need open curves). */
  closed: boolean;
}

type Tagged = { id: string; projection?: number };
const fromProjection = (c: Tagged): boolean => c.projection !== undefined;

/** The projected curves of a sketch the view draws, numbered; none for a sketch without projections. */
export function projectedCurves(projected: ProjectedGeometry | undefined): ProjectedCurve[] {
  if (!projected) return [];
  const at = new Map<string, ProjectedPoint>(projected.points.map((p) => [p.id, p]));
  const out: ProjectedCurve[] = [];
  const add = (id: string, geometry: SketchGeometry, closed = false) => out.push({ id, number: PROJECTED_ENTITY_BASE + out.length, geometry, closed });
  for (const l of projected.lines.filter(fromProjection)) {
    const a = at.get(l.p1), b = at.get(l.p2);
    if (a && b) add(l.id, { type: "line", a: [a.x, a.y], b: [b.x, b.y] });
  }
  for (const c of projected.circles.filter(fromProjection)) {
    const m = at.get(c.center);
    if (m) add(c.id, { type: "circle", center: [m.x, m.y], radius: c.radius }, true);
  }
  for (const a of projected.arcs.filter(fromProjection)) {
    const m = at.get(a.center), s = at.get(a.start), e = at.get(a.end);
    if (!m || !s || !e) continue;
    const start = Math.atan2(s.y - m.y, s.x - m.x);
    const sweep = (((Math.atan2(e.y - m.y, e.x - m.x) - start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    add(a.id, { type: "arc", center: [m.x, m.y], radius: a.radius, start, end: start + sweep });
  }
  for (const el of (projected.ellipses ?? []).filter(fromProjection)) {
    const m = at.get(el.center);
    if (!m) continue;
    const angle = Math.atan2(el.majorAxis.y, el.majorAxis.x);
    add(el.id, { type: "polyline", points: tessellateEllipse([m.x, m.y], el.majorRadius, el.minorRadius, angle) }, true);
  }
  for (const el of (projected.ellipseArcs ?? []).filter(fromProjection)) {
    const m = at.get(el.center), s = at.get(el.start), e = at.get(el.end);
    if (!m || !s || !e) continue;
    const c: [number, number] = [m.x, m.y];
    const angle = Math.atan2(el.majorAxis.y, el.majorAxis.x);
    const t0 = ellipseParameter(c, el.majorRadius, el.minorRadius, angle, [s.x, s.y]);
    const t1 = ellipseParameter(c, el.majorRadius, el.minorRadius, angle, [e.x, e.y]);
    add(el.id, { type: "polyline", points: tessellateEllipseArc(c, el.majorRadius, el.minorRadius, angle, t0, t1) });
  }
  for (const sp of (projected.splines ?? []).filter(fromProjection)) {
    if (sp.weights?.some((w) => w !== 1)) continue;
    const points = tessellateSpline({ degree: sp.degree, poles: sp.poles.map((p): [number, number] => [p.x, p.y]), knots: sp.knots, mults: sp.mults, periodic: sp.periodic === true });
    if (points.length > 1) add(sp.id, { type: "polyline", points }, sp.periodic === true);
  }
  return out;
}

/** The projected curve a number of the view stands for; undefined for an own curve or a number the sketch has no projected curve for. */
export function projectedCurveOfNumber(projected: ProjectedGeometry | undefined, entityId: number): ProjectedCurve | undefined {
  return entityId >= PROJECTED_ENTITY_BASE ? projectedCurves(projected).find((c) => c.number === entityId) : undefined;
}

/** The number of the view of a projected curve by its id; undefined when the sketch does not show it. */
export function projectedNumberOfId(projected: ProjectedGeometry | undefined, id: string): number | undefined {
  return projectedCurves(projected).find((c) => c.id === id)?.number;
}
