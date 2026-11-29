// The decisions behind the analysis menu, the node "Analysen" and the properties under the tree, as plain functions: the notches of the
// sliders, the check of the typed colour range, what a new entry points at, and a short description of a target. The components only draw
// what these return.
import { analysesOf, drawnCurvesOf, sketchStepOf } from "../../document/index.ts";
import type { Analysis, CombTarget, HalfCubeDocument, SketchFeature, SurfaceTarget } from "../../document/types.ts";
import type { ModelView } from "../../model/index.ts";
import type { CurvatureKind } from "../../viewport/analysis-math.ts";

/** The notches of the sliders (five steps); the stored value may lie between them (a command sets any value in the limits). */
export const SPACING_STOPS: readonly number[] = [6, 10, 14, 20, 28];
export const TEETH_STOPS: readonly number[] = [30, 60, 100, 160, 260];
export const LENGTH_STOPS: readonly number[] = [10, 20, 40, 80, 160];

/** The index of the notch nearest to a value. */
export function nearestStop(stops: readonly number[], value: number): number {
  let best = 0;
  stops.forEach((s, i) => {
    if (Math.abs(s - value) < Math.abs(stops[best]! - value)) best = i;
  });
  return best;
}

/** Whether the value is one of the notches itself (otherwise the slider shows the nearest one and the field beside it the true value). */
export const isStop = (stops: readonly number[], value: number): boolean => stops.includes(value);

/** A number typed with a decimal point or comma; null for anything else (empty, text, a number with trailing characters). */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace("−", "-").replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** The catalogue keys of the problems of a typed range. */
export type RangeIssue = "main.analysis.range.notNumber" | "main.analysis.range.order" | "main.analysis.range.maxPositive";

export interface RangeCheck {
  min: number | null;
  max: number | null;
  /** The problem to show at each field (null: fine). */
  minIssue: RangeIssue | null;
  maxIssue: RangeIssue | null;
  /** Both fields are fine and the range can be stored. */
  ok: boolean;
}

/** Checks the two typed ends of a manual range on every keystroke: numbers, the low end below the high end, and for the maximum curvature a high end above 0. */
export function checkRange(kind: CurvatureKind, minText: string, maxText: string): RangeCheck {
  const min = parseDecimal(minText);
  const max = parseDecimal(maxText);
  const minIssue: RangeIssue | null = min === null ? "main.analysis.range.notNumber" : null;
  let maxIssue: RangeIssue | null = max === null ? "main.analysis.range.notNumber" : null;
  if (min !== null && max !== null && !(min < max)) maxIssue = "main.analysis.range.order";
  else if (max !== null && kind === "max" && !(max > 0)) maxIssue = "main.analysis.range.maxPositive";
  return { min, max, minIssue, maxIssue, ok: minIssue === null && maxIssue === null };
}

/** The sketch steps of the document that have at least one curve a comb can sit on, in timeline order. */
export function combSketches(doc: HalfCubeDocument): SketchFeature[] {
  return doc.timeline.filter((f): f is SketchFeature => f.type === "sketch" && drawnCurvesOf(f.sketch).length > 0);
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

/**
 * What a new entry points at. A zebra or a curvature map starts on the component the user works in (it keeps it: E93). A comb starts on
 * the sketch that is selected, otherwise the newest sketch with curves, otherwise the first edge of the first body; null when there is
 * none of these (the menu entry is then unavailable and says why).
 */
export function defaultTargetFor(kind: Analysis["kind"], doc: HalfCubeDocument, view: ModelView, selectedSketchId: string | null): SurfaceTarget | CombTarget | null {
  if (kind !== "curvatureComb") return { kind: "component", component: doc.components[0]?.id ?? "root" };
  const sketches = combSketches(doc);
  const chosen = sketches.find((s) => s.id === selectedSketchId) ?? sketches[sketches.length - 1];
  if (chosen) return { kind: "sketch", sketch: chosen.id };
  return firstEdgeTarget(view);
}

/** A short description of what an entry points at, for the small text after its name in the tree and for the status line. */
export type TargetSummary =
  | { kind: "component"; name: string }
  | { kind: "allBodies" }
  | { kind: "faces"; count: number }
  | { kind: "edges"; count: number }
  | { kind: "curves"; count: number; sketch: string }
  | { kind: "sketch"; sketch: string }
  | { kind: "missing" };

export function summarizeTarget(doc: HalfCubeDocument, entry: Analysis): TargetSummary {
  const target = entry.target;
  switch (target.kind) {
    case "component": {
      const c = doc.components.find((x) => x.id === target.component);
      return c ? { kind: "component", name: c.name } : { kind: "missing" };
    }
    case "allBodies":
      return { kind: "allBodies" };
    case "faces":
      return { kind: "faces", count: target.faces.length };
    case "edges":
      return { kind: "edges", count: target.edges.length };
    case "sketchCurves": {
      const step = sketchStepOf(doc, target.sketch);
      return step ? { kind: "curves", count: target.curves.length, sketch: step.name } : { kind: "missing" };
    }
    case "sketch": {
      const step = sketchStepOf(doc, target.sketch);
      return step ? { kind: "sketch", sketch: step.name } : { kind: "missing" };
    }
  }
}

/** The entries in the order of the tree: as they were made. */
export const entriesOf = (doc: HalfCubeDocument): readonly Analysis[] => analysesOf(doc);

/** Which pick mode a target kind needs in the 3D view. */
export type PickMode = "faces" | "edges" | "curves";

/** The element refs of a target as the 3D view selects them. */
export function pickedCount(entry: Analysis): number {
  const t = entry.target;
  if (t.kind === "faces") return t.faces.length;
  if (t.kind === "edges") return t.edges.length;
  if (t.kind === "sketchCurves") return t.curves.length;
  return 0;
}

/** The target after a click on an element: added when it was not in it, taken out when it was (the last one is kept: a target is never empty). */
export function toggleInTarget(entry: Analysis, pick: { faces: { body: string; face: string } } | { edges: { body: string; edge: string } } | { curve: { sketch: string; id: string } }): SurfaceTarget | CombTarget | null {
  const t = entry.target;
  if ("faces" in pick) {
    if (entry.kind === "curvatureComb") return null;
    const faces = t.kind === "faces" ? [...t.faces] : [];
    const at = faces.findIndex((f) => f.body === pick.faces.body && f.face === pick.faces.face);
    if (at >= 0) faces.splice(at, 1);
    else faces.push(pick.faces);
    return faces.length > 0 ? { kind: "faces", faces } : null;
  }
  if ("edges" in pick) {
    if (entry.kind !== "curvatureComb") return null;
    const edges = t.kind === "edges" ? [...t.edges] : [];
    const at = edges.findIndex((e) => e.body === pick.edges.body && e.edge === pick.edges.edge);
    if (at >= 0) edges.splice(at, 1);
    else edges.push(pick.edges);
    return edges.length > 0 ? { kind: "edges", edges } : null;
  }
  if (entry.kind !== "curvatureComb") return null;
  const same = t.kind === "sketchCurves" && t.sketch === pick.curve.sketch;
  const curves = same ? [...t.curves] : [];
  const at = curves.indexOf(pick.curve.id);
  if (at >= 0) curves.splice(at, 1);
  else curves.push(pick.curve.id);
  return curves.length > 0 ? { kind: "sketchCurves", sketch: pick.curve.sketch, curves } : null;
}
