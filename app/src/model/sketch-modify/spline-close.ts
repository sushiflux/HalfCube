// Closes an open spline or opens a closed one, in place: the spline keeps its id, its points and what hangs on them (dimensions, constraints of its
// points, the profile it belongs to), only how the curve runs changes.
//
//   - Closing lets the curve run on from its last point to its first one, smooth there like everywhere else. When the two ends lie on one place
//     already (joined by a coincidence or just put there), they become one point: a closed spline has no point twice.
//   - Opening ends the curve at its last point: the piece from there back to the first point goes.
//   - A closed spline has no ends, so a tangent or curvature constraint that held an end of it goes when it is closed. The user is told (note "dropped").
//   - Mirror images and pattern copies are built like their source (the engine wants it), so the whole group changes together (as a line type does,
//     sketch-linetype.ts), wherever in it the spline is that was named.
//
// Only splines of the spline tools take part: a piece that was cut out of a control point spline, an offset or a released projection has knots of its
// own, and giving it the even ones of a closed spline would bend it into another shape (splineCloseShape).
//
// It is no step of its own (like a line type or a dragged point): the spline stays the step it was.
import { boolean, object, string } from "../../commands/params.ts";
import type { GeometricConstraint, SketchData, SketchSpline } from "../../document/types.ts";
import { droppedBy } from "../curve-rewrite.ts";
import type { ModifyDraft, ModifyModule } from "../sketch-modify.ts";
import { defineModifyCommand } from "../sketch-modify.ts";
import { JoinedPoints } from "../sketch-joints.ts";
import { copyGroups } from "../sketch-relations.ts";
import { Invalid } from "../sketch-shape.ts";
import { closedSpline, fitPointsOf, isRegularControl, isRegularFit, openSpline } from "../sketch-shapes/spline.ts";
import { MIN_CLOSED_POINTS } from "../spline-math.ts";

export interface SplineCloseInput {
  /** The spline. */
  id: string;
  /** true: closed and smooth all round; false: open, from its first to its last point. */
  closed: boolean;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    "spline-close": SplineCloseInput;
  }
}

/** Two ends closer than this (mm) are one place. */
const SAME_PLACE_MM = 1e-6;

type SplineSketch = Pick<SketchData, "points" | "constraints"> & { splines?: readonly SketchSpline[] };

/** The points of a spline the user placed, in order, each once. */
const placedPoints = (n: SketchSpline): readonly string[] => (n.fit ? fitPointsOf(n) : n.poles);

/** Whether the first and the last point of an open spline lie on one place. */
function endsMeet(s: SplineSketch, n: SketchSpline): boolean {
  const points = placedPoints(n);
  const [first, last] = [points[0]!, points[points.length - 1]!];
  if (new JoinedPoints(s).same(first, last)) return true;
  const a = s.points.find((p) => p.id === first);
  const b = s.points.find((p) => p.id === last);
  return a !== undefined && b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) <= SAME_PLACE_MM;
}

/** Why this spline cannot be closed (opened), or null when it can. */
function closeRefusal(s: SplineSketch, n: SketchSpline): Invalid | null {
  if (!(n.fit ? isRegularFit(n) : isRegularControl(n))) {
    return new Invalid("This spline was cut, offset or projected; closing or opening it would change its shape.", "splineCloseShape");
  }
  const count = placedPoints(n).length - (!n.periodic && endsMeet(s, n) ? 1 : 0);
  return count >= MIN_CLOSED_POINTS ? null : new Invalid(`A closed spline needs at least ${MIN_CLOSED_POINTS} points, got ${count}.`, "splineFewClosed", { min: MIN_CLOSED_POINTS, got: count });
}

/** What the sketch can do with the one selected element: close this open spline, open this closed one, or nothing (null: no spline, or one that cannot). */
export function splineCloseChoice(s: SplineSketch, selection: readonly string[]): SplineCloseInput | null {
  if (selection.length !== 1) return null;
  const n = s.splines?.find((x) => x.id === selection[0]);
  return n && closeRefusal(s, n) === null ? { id: n.id, closed: !n.periodic } : null;
}

/** Puts the first point in the place of the last one everywhere, and takes away what then says the same twice or nothing. */
function joinEnds(draft: ModifyDraft, first: string, last: string): string[] {
  const touched = new Set(draft.sketch.constraints.filter((c) => c.refs.includes(last)).map((c) => c.id));
  draft.rewriteRefs({ [last]: first });
  const key = (c: { kind: string; refs: readonly string[] }): string => `${c.kind}/${c.refs.join("/")}`;
  const known = new Set(draft.sketch.constraints.filter((c) => !touched.has(c.id)).map(key));
  const gone: string[] = [];
  for (const c of draft.sketch.constraints) {
    if (!touched.has(c.id) || "driving" in c) continue;
    // The coincidence of the two ends names one point twice now, and what held both ends alike is there twice.
    if ((c.kind === "coincident" && c.refs[0] === c.refs[1]) || known.has(key(c))) gone.push(c.id);
    else known.add(key(c));
  }
  return gone;
}

const ENDS_ONLY: ReadonlySet<GeometricConstraint["kind"]> = new Set(["tangent", "curvature"]);

const splineClose: ModifyModule<"spline-close"> = {
  id: "spline-close",
  apply(draft, input) {
    const before = draft.sketch;
    const named = before.splines?.find((n) => n.id === input.id);
    if (!named) throw new Invalid(`"${input.id}" is no spline of the open sketch.`);
    if ((named.periodic === true) === input.closed) return;
    const refusal = closeRefusal(before, named);
    if (refusal) throw refusal;
    const splines = new Set((before.splines ?? []).map((n) => n.id));
    const group = (copyGroups(before).find((ids) => ids.includes(input.id)) ?? [input.id]).filter((id) => splines.has(id));
    const join = input.closed && endsMeet(before, named);
    const joinedAway = new Set<string>();
    for (const id of group) {
      const spline = (): SketchSpline => draft.sketch.splines!.find((n) => n.id === id)!;
      const points = [...placedPoints(spline())];
      const unused: string[] = [];
      if (join) {
        const last = points.pop()!;
        unused.push(last);
        for (const c of joinEnds(draft, points[0]!, last)) joinedAway.add(c);
      }
      const at = points.map((p) => draft.position(p));
      const made = input.closed ? closedSpline(spline(), points, at) : openSpline(spline(), points, at);
      draft.replace(made.spline);
      for (const pole of made.poles) draft.replace({ ...draft.sketch.points.find((p) => p.id === pole.id)!, x: pole.at.x, y: pole.at.y });
      draft.remove([...unused.filter((p) => draft.sketch.points.some((q) => q.id === p)), ...made.unused]);
    }
    const changed = new Set(group);
    const endless = input.closed ? draft.sketch.constraints.filter((c) => ENDS_ONLY.has(c.kind as GeometricConstraint["kind"]) && c.refs.some((r) => changed.has(r))).map((c) => c.id) : [];
    draft.remove([...joinedAway, ...endless]);
    const items = droppedBy(before, draft.sketch).filter((i) => !joinedAway.has(i.id));
    return items.length > 0 ? { notes: [{ kind: "dropped", items }] } : undefined;
  },
  command: defineModifyCommand({
    params: object({
      id: string({ minLength: 1, description: "Id of the spline of the open sketch. Its mirror images and pattern copies change with it." }),
      closed: boolean({ description: "true: the curve runs on from its last point to its first, smooth there too (at least three points; ends on one place become one point). false: the curve ends at its last point." }),
    }),
    input: (p) => ({ id: p.id, closed: p.closed }),
  }),
};

export default splineClose;
