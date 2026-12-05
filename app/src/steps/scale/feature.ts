// The scale step as a document value: made from the dialog's values, and put into a document. A scaling makes no body (each body keeps its id and is
// changed in place), so there are no body records here. Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import type { Feature, GeomRef, HalfCubeDocument, Scalar, ScaleFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isScaleFeature } from "./spec.ts";

/** The factors of a step: one for all axes, or one per model axis. */
export type FactorChoice = { mode: "uniform"; factor: Scalar } | { mode: "axes"; x: Scalar; y: Scalar; z: Scalar };

/** Everything a scale step is made from. */
export interface ScaleValues {
  id: string;
  name: string;
  bodies: readonly string[];
  point: GeomRef;
  factors: FactorChoice;
}

const same = (s: Scalar): Scalar => ({ value: s.value, ...(s.expression !== undefined ? { expression: s.expression } : {}) });

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function scaleFeature(v: ScaleValues, rest: Partial<Feature> = {}): ScaleFeature {
  const factors = v.factors.mode === "uniform" ? { factor: same(v.factors.factor) } : { factors: { x: same(v.factors.x), y: same(v.factors.y), z: same(v.factors.z) } };
  return { component: ROOT_COMPONENT, ...rest, id: v.id, type: "scale", name: v.name, bodies: [...v.bodies], point: v.point, ...factors };
}

export function scaleStep(doc: HalfCubeDocument, id: string): ScaleFeature | undefined {
  const f = findFeature(doc, id);
  return f && isScaleFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withScale(doc: HalfCubeDocument, feature: ScaleFeature): HalfCubeDocument {
  return scaleStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
