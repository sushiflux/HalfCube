// "What is still missing" for splines, conics and texts. The engine's analysis of what is free (sketch_freedom.cpp) is built on the motions the
// constraints still allow; it does not know these three curves, and a sketch that holds one gets no facts at all. What the engine does say of
// such a curve is the state of each of its points (SketchView.points[].state: "under" = can still move, "full" = determined). So the facts
// about them are read here from the points: a spline is free as far as its fit points (its poles for a control point spline) are, a conic as far
// as its start, apex and end are, a text as far as its anchor (where it stands) and its direction point (how it is turned) are. The text
// height is no unknown of the solver (it is set in the text dialog, a stored value), so it is never listed as free.
//
// Pure: view in, facts out. The words are missing-model.ts's.
import type { SketchView } from "../../model/index.ts";

/** Which role a free point of a conic has. */
export type ConicRole = "start" | "apex" | "end";

export type CurveFact =
  /** A spline whose points are free: `free` of its `total` fit points (poles of a control point spline). */
  | { kind: "splinePoints"; curve: string; free: string[]; total: number }
  /** A spline that is not determined although none of its points is free (an end tangent that nothing holds). */
  | { kind: "splineShape"; curve: string }
  /** A conic with free points, by their role. */
  | { kind: "conicPoints"; curve: string; free: string[]; roles: ConicRole[] }
  /** A text whose anchor can still move. */
  | { kind: "textPosition"; curve: string; free: string[] }
  /** A text whose direction point can still move (it can still be turned). */
  | { kind: "textRotation"; curve: string; free: string[] };

/** The ids of the points that can still move (state "under"); projected points and the origin are not in the list and stay fixed. */
function freePoints(view: SketchView): Set<string> {
  return new Set(view.points.filter((p) => p.state === "under").map((p) => p.id));
}

/** The facts about the splines, conics and texts of the sketch, in the order of the sketch (splines, conics, texts). Empty for a sketch without them. */
export function curveFacts(view: SketchView): CurveFact[] {
  const free = freePoints(view);
  const facts: CurveFact[] = [];
  for (const spline of view.splines) {
    if (spline.state !== "under") continue;
    // What the user sees and can fix: the fit points of a fit point spline (its poles are inner points the application never shows), the poles otherwise.
    const points = spline.fit ? spline.fit.map((f) => f.point) : spline.poles;
    const open = [...new Set(points)].filter((id) => free.has(id));
    if (open.length > 0) facts.push({ kind: "splinePoints", curve: spline.id, free: open, total: new Set(points).size });
    else facts.push({ kind: "splineShape", curve: spline.id });
  }
  for (const conic of view.conics) {
    if (conic.state !== "under") continue;
    const roles = (["start", "apex", "end"] as const).filter((role) => free.has(conic[role]));
    if (roles.length > 0) facts.push({ kind: "conicPoints", curve: conic.id, free: [...new Set(roles.map((role) => conic[role]))], roles });
  }
  for (const text of view.texts) {
    if (text.state !== "under") continue;
    if (free.has(text.anchor)) facts.push({ kind: "textPosition", curve: text.id, free: [text.anchor] });
    if (free.has(text.direction)) facts.push({ kind: "textRotation", curve: text.id, free: [text.direction] });
  }
  return facts;
}

/**
 * Whether other shapes of the sketch (lines, circles, arcs, ellipses, elliptical arcs, lone points) can still move and no fact names them: the engine
 * analyses none of a sketch that holds a spline, a conic or a text, so the list cannot say what is missing for them (it says so, once).
 */
export function othersUnanalysed(view: SketchView): boolean {
  const named = new Set(view.freedom.flatMap((f) => f.elements));
  const others = [...view.lines, ...view.circles, ...view.arcs, ...view.ellipses, ...view.ellipseArcs];
  if (others.some((c) => c.state === "under" && !named.has(c.id))) return true;
  // A point that no curve uses; the points of splines, conics and texts are told by their own facts.
  const used = new Set<string>();
  for (const l of view.lines) used.add(l.p1).add(l.p2);
  for (const c of view.circles) used.add(c.center);
  for (const a of view.arcs) used.add(a.center).add(a.start).add(a.end);
  for (const e of view.ellipses) used.add(e.center).add(e.majorEnd).add(e.minorEnd);
  for (const e of view.ellipseArcs) used.add(e.center).add(e.majorEnd).add(e.minorEnd).add(e.start).add(e.end);
  for (const s of view.splines) for (const p of s.poles) used.add(p);
  for (const s of view.splines) for (const f of s.fit ?? []) used.add(f.point);
  for (const o of view.conics) used.add(o.start).add(o.apex).add(o.end);
  for (const t of view.texts) used.add(t.anchor).add(t.direction);
  return view.points.some((p) => p.state === "under" && !used.has(p.id) && !named.has(p.id));
}
