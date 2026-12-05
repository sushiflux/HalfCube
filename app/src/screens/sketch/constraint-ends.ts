// What the constraint tools need to know about the curves of the open sketch: which points end a curve, which point is the
// centre of a round one, and whether two curves meet at one end point (that rule is model/sketch-joints.ts, the engine's). Read from the sketch view (never from the engine), pure functions
// tested in Node. The rules mirror the reading rules of the engine and the editor (document/constraint-rules.ts, model/constraint-check.ts):
// the tools do not let the user pick what those would refuse, so what they refuse is only reachable by a command or a script.
import type { SketchView } from "../../model/index.ts";

// Which curves have ends and whether two meet at one is the one rule of model/sketch-joints.ts (the engine's); the tools use it from here.
export { endPointsOf, shareEndPoint } from "../../model/sketch-joints.ts";

/** The centre point of a circle, arc, ellipse or elliptical arc of the sketch, or null for anything else (also for projected geometry). */
export function centreOf(view: SketchView, id: string): string | null {
  return (
    view.circles.find((c) => c.id === id)?.center ??
    view.arcs.find((a) => a.id === id)?.center ??
    view.ellipses.find((e) => e.id === id)?.center ??
    view.ellipseArcs.find((e) => e.id === id)?.center ??
    null
  );
}

/** The constraints of this kind that name exactly these two elements, in either order. */
export function constraintsOn(view: SketchView, kind: string, a: string, b: string): string[] {
  return view.constraints.filter((c) => c.kind === kind && c.refs.length === 2 && ((c.refs[0] === a && c.refs[1] === b) || (c.refs[0] === b && c.refs[1] === a))).map((c) => c.id);
}

/** The "fix" constraints that hold this element (a point or a curve) where it is. */
export function fixesOf(view: SketchView, id: string): string[] {
  return view.constraints.filter((c) => c.kind === "fix" && c.refs[0] === id).map((c) => c.id);
}

/** A spline mirrors onto another only when both have the same number of poles and of knots (the engine reads nothing else). */
export function sameSplineShape(view: SketchView, a: string, b: string): boolean {
  const [x, y] = [view.splines.find((n) => n.id === a), view.splines.find((n) => n.id === b)];
  return x !== undefined && y !== undefined && x.poles.length === y.poles.length && x.knots.length === y.knots.length;
}
