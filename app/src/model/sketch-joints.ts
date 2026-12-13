// "Two curves meet at an end point": the one rule of the application, the same as the engine's (engine/src/sketch/sketch_system.hpp: class
// detail::JoinedPoints and curveJoint). It decides which tangent and curvature constraints the editor accepts (model/constraint-check.ts), which
// pairs the constraint tools offer (screens/sketch/constraint-ends.ts), where the symbol of a tangent or curvature constraint stands
// (viewport/sketch/anchors.ts), which ends of a fit point spline a tangent holds (model/sketch-shapes/spline.ts), which curves the offset chain walks along
// (model/offset-math.ts) and whether an end is free for a blend curve (model/sketch-modify/blend.ts). It works on anything shaped
// like a sketch (the document's SketchData and the editor's SketchView alike), so no caller keeps a copy of the rule.
//
// Points are one place when they are the same id or when driving coincident constraints join them, directly or through a chain (union-find over
// the point ids, @origin and projected points included): three curves at one corner are usually joined by two coincident constraints to the
// same point and two of them then share no constraint of their own.
//
// Two curves can meet at both of their ends (a D-shape of an arc and a spline); the solver holds a tangent or curvature constraint at ONE
// joint only. curveJoint names that one, by the engine's order:
//  1. an end of a and an end of b that are the same point id (the ends of a in the order start, end; of b likewise);
//  2. an end of a and an end of b that one coincident constraint joins directly, the first such constraint in the order of the sketch;
//  3. the first pair, in the order of rule 1, that a chain of coincident constraints joins.
// Rules 1 and 2 are the joints of sketches from before chains were followed; they keep them. Keep this in step with the engine.

import { UnionFind } from "./union-find.ts";

/** The part of a sketch the rule reads: the curves that have ends, and the constraints. SketchData and SketchView both fit. */
export interface JointSketch {
  lines: readonly { id: string; p1: string; p2: string }[];
  arcs?: readonly { id: string; start: string; end: string }[];
  ellipseArcs?: readonly { id: string; start: string; end: string }[];
  conics?: readonly { id: string; start: string; end: string }[];
  splines?: readonly { id: string; poles: readonly string[]; periodic?: boolean }[];
  constraints: readonly { kind: string; refs: readonly string[] }[];
}

/** The two end points of a curve that has ends (a line, an arc, an elliptical arc, a conic, an open spline), or null for one that has none. */
export function endPointsOf(s: JointSketch, id: string): readonly [string, string] | null {
  const line = s.lines.find((l) => l.id === id);
  if (line) return [line.p1, line.p2];
  const arc = s.arcs?.find((a) => a.id === id);
  if (arc) return [arc.start, arc.end];
  const ellipseArc = s.ellipseArcs?.find((e) => e.id === id);
  if (ellipseArc) return [ellipseArc.start, ellipseArc.end];
  const conic = s.conics?.find((o) => o.id === id);
  if (conic) return [conic.start, conic.end];
  const spline = s.splines?.find((n) => n.id === id);
  if (spline && !spline.periodic) return [spline.poles[0]!, spline.poles[spline.poles.length - 1]!];
  return null;
}

/** The points that driving coincident constraints join, followed through chains. */
export class JoinedPoints {
  private readonly groups = new UnionFind();

  constructor(s: Pick<JointSketch, "constraints">) {
    for (const c of s.constraints) {
      if (c.kind === "coincident" && c.refs.length === 2) this.groups.union(c.refs[0]!, c.refs[1]!);
    }
  }

  /** The same id, or two ids in one group. */
  same(a: string, b: string): boolean {
    return this.groups.same(a, b);
  }

  /** The id that stands for the place of `id`: the same for every point joined to it, a key for grouping curve ends by the place they meet at. */
  place(id: string): string {
    return this.groups.find(id);
  }
}

/** The end of the first curve and the end of the second curve that meet at the joint (the same id, or two ids of one place). */
export interface CurveJoint {
  first: string;
  second: string;
}

/**
 * Where the curves a and b meet, by the rule above; null when one of them has no ends or they share no end. `joined` may be handed in when
 * the caller asks about many pairs of one sketch (it is built from the constraints otherwise).
 */
export function curveJoint(s: JointSketch, a: string, b: string, joined?: JoinedPoints): CurveJoint | null {
  const [endsA, endsB] = [endPointsOf(s, a), endPointsOf(s, b)];
  if (!endsA || !endsB) return null;
  for (const x of endsA) {
    for (const y of endsB) if (x === y) return { first: x, second: x };
  }
  for (const c of s.constraints) {
    if (c.kind !== "coincident" || c.refs.length !== 2) continue;
    const [p, q] = [c.refs[0]!, c.refs[1]!];
    if (endsA.includes(p) && endsB.includes(q)) return { first: p, second: q };
    if (endsA.includes(q) && endsB.includes(p)) return { first: q, second: p };
  }
  const chains = joined ?? new JoinedPoints(s);
  for (const x of endsA) {
    for (const y of endsB) if (chains.same(x, y)) return { first: x, second: y };
  }
  return null;
}

/** Whether the two curves have ends and meet at one of them (curveJoint finds a joint). */
export function shareEndPoint(s: JointSketch, a: string, b: string): boolean {
  return curveJoint(s, a, b) !== null;
}
