// The replace face step as a document value: made from the dialog's values, and put into a document. Replacing faces makes no body (the body keeps its
// id and is changed in place), so there are no body records here. Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine,
// no React.
import type { BodyFaceRef, Feature, GeomRef, HalfCubeDocument, ReplaceFaceFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isReplaceFaceFeature } from "./spec.ts";

/** Everything a replace face step is made from. */
export interface ReplaceFaceValues {
  id: string;
  name: string;
  faces: readonly BodyFaceRef[];
  target: GeomRef;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function replaceFaceFeature(v: ReplaceFaceValues, rest: Partial<Feature> = {}): ReplaceFaceFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "replaceFace",
    name: v.name,
    faces: v.faces.map((f) => ({ body: f.body, face: f.face })),
    target: JSON.parse(JSON.stringify(v.target)) as GeomRef,
  };
}

export function replaceFaceStep(doc: HalfCubeDocument, id: string): ReplaceFaceFeature | undefined {
  const f = findFeature(doc, id);
  return f && isReplaceFaceFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withReplaceFace(doc: HalfCubeDocument, feature: ReplaceFaceFeature): HalfCubeDocument {
  return replaceFaceStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}

/** Whether two references name the same thing (the same kind with the same fields). */
export function sameTarget(a: GeomRef | null, b: GeomRef | null): boolean {
  return a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));
}
