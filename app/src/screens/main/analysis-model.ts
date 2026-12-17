// The decisions behind the analysis menu, the node "Analysen" and the properties under the tree, as plain functions: the notches of the
// sliders, the check of the typed colour range, what a new entry points at, and a short description of a target. The components only draw
// what these return.
import { analysisOf } from "../../analyses/registry.ts";
import type { AnalysisTarget } from "../../analyses/types.ts";
import { analysesOf, sketchStepOf } from "../../document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../document/types.ts";
import type { ModelView } from "../../model/index.ts";
import type { CurvatureKind } from "../../viewport/analysis-math.ts";
import type { EntityRef } from "../../viewport/types.ts";

export { combSketches, firstCurveTarget, firstEdgeTarget, toggleInTarget, type TargetPick } from "../../analyses/common/targets.ts";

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

/** What a new entry points at (the kind's own rule, startTarget of its descriptor); null when there is nothing it could: the menu entry is then unavailable and says why. */
export function defaultTargetFor(kind: Analysis["kind"], doc: HalfCubeDocument, view: ModelView, selectedSketchId: string | null, selection: readonly EntityRef[] = [], activeComponent?: string): AnalysisTarget | null {
  return analysisOf(kind).startTarget({ doc, view, selectedSketchId, selection, ...(activeComponent !== undefined ? { activeComponent } : {}) });
}

/** A short description of what an entry points at, for the small text after its name in the tree and for the status line. */
export type TargetSummary =
  | { kind: "component"; name: string }
  | { kind: "allBodies" }
  | { kind: "bodies"; count: number }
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
    case "bodies":
      return { kind: "bodies", count: target.bodies.length };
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

/** What is being chosen with clicks in the 3D view for the selected entry: the name of one of the picks of its kind (AnalysisDescriptor.picks). */
export type PickMode = string;

/** How many things a target names one by one (0 for a component, every body, a whole sketch). */
export function pickedCount(entry: Analysis): number {
  const t = entry.target;
  if (t.kind === "bodies") return t.bodies.length;
  if (t.kind === "faces") return t.faces.length;
  if (t.kind === "edges") return t.edges.length;
  if (t.kind === "sketchCurves") return t.curves.length;
  return 0;
}
