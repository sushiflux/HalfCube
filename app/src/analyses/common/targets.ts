// Targets of analysis entries as plain functions: what a comb can start on, and the target after a click on something in the view.
import { bodiesNotShown } from "../../assembly/placed-bodies.ts";
import { drawnCurvesOf } from "../../document/index.ts";
import type { Analysis, CombTarget, HalfCubeDocument, SketchFeature } from "../../document/types.ts";
import type { BodyView, ModelView } from "../../model/index.ts";
import { rulesOf } from "../rules.ts";
import type { AnalysisTarget } from "../types.ts";

/** The sketch steps of the document that have at least one curve a comb can sit on, in timeline order. */
export function combSketches(doc: HalfCubeDocument): SketchFeature[] {
  return doc.timeline.filter((f): f is SketchFeature => f.type === "sketch" && drawnCurvesOf(f.sketch).length > 0);
}

/** What a list of bodies starts with: the first `count` bodies that are built and shown and that the kind can use. */
export function firstBodies(doc: HalfCubeDocument, view: ModelView, count: number, fits: (body: BodyView) => boolean = () => true): string[] {
  const hidden = new Set(bodiesNotShown(doc));
  return view.bodies.filter((b) => !b.preview && !hidden.has(b.id) && fits(b)).slice(0, count).map((b) => b.id);
}

/** The first edge of the first body there is, as a comb target (null: no body has edges). */
export function firstEdgeTarget(view: ModelView): CombTarget | null {
  for (const body of view.bodies) {
    if (!body.preview && body.edges.length > 0) return { kind: "edges", edges: [{ body: body.id, edge: body.edges[0]!.name }] };
  }
  return null;
}

/** The first drawn curve of the newest sketch that has one, as a comb target (null: no sketch has a curve). */
export function firstCurveTarget(doc: HalfCubeDocument): CombTarget | null {
  const sketches = combSketches(doc);
  const newest = sketches[sketches.length - 1];
  const curve = newest ? drawnCurvesOf(newest.sketch)[0] : undefined;
  return newest && curve ? { kind: "sketchCurves", sketch: newest.id, curves: [curve.id] } : null;
}

/** One thing of the view that a click adds to a target or takes out of it. */
export type TargetPick = { faces: { body: string; face: string } } | { edges: { body: string; edge: string } } | { curve: { sketch: string; id: string } } | { body: string };

/** The list without `item` when it was in it, otherwise with it at the end. */
function toggled<T>(list: readonly T[], item: T, same: (a: T, b: T) => boolean): T[] {
  const without = list.filter((x) => !same(x, item));
  return without.length < list.length ? without : [...list, item];
}

/**
 * The target after a click on an element: added when it was not in it, taken out when it was; null when nothing of it would be left (a target is never
 * empty) or the kind of the entry has no such target.
 */
export function toggleInTarget(entry: Analysis, pick: TargetPick): AnalysisTarget | null {
  const t = entry.target;
  const takes = (kind: AnalysisTarget["kind"]): boolean => rulesOf(entry.kind).targets.kinds.includes(kind);
  if ("faces" in pick) {
    if (!takes("faces")) return null;
    const faces = toggled(t.kind === "faces" ? t.faces : [], pick.faces, (a, b) => a.body === b.body && a.face === b.face);
    return faces.length > 0 ? { kind: "faces", faces } : null;
  }
  if ("edges" in pick) {
    if (!takes("edges")) return null;
    const edges = toggled(t.kind === "edges" ? t.edges : [], pick.edges, (a, b) => a.body === b.body && a.edge === b.edge);
    return edges.length > 0 ? { kind: "edges", edges } : null;
  }
  if ("curve" in pick) {
    if (!takes("sketchCurves")) return null;
    const curves = toggled(t.kind === "sketchCurves" && t.sketch === pick.curve.sketch ? t.curves : [], pick.curve.id, (a, b) => a === b);
    return curves.length > 0 ? { kind: "sketchCurves", sketch: pick.curve.sketch, curves } : null;
  }
  if (!takes("bodies")) return null;
  const bodies = toggled(t.kind === "bodies" ? t.bodies : [], pick.body, (a, b) => a === b);
  return bodies.length > 0 ? { kind: "bodies", bodies } : null;
}
