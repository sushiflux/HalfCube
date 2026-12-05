// The offset face step as a document value: made from the dialog's values, and put into a document. Moving faces makes no body (the body keeps its id
// and is changed in place), so there are no body records here. Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no
// React.
import type { BodyFaceRef, Feature, HalfCubeDocument, OffsetFaceFeature, Quantity } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isOffsetFaceFeature, type OffsetFaceTool } from "./spec.ts";

/** Everything an offset face step is made from. */
export interface OffsetFaceValues {
  id: string;
  name: string;
  faces: readonly BodyFaceRef[];
  distance: Quantity;
  tool: OffsetFaceTool;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function offsetFaceFeature(v: OffsetFaceValues, rest: Partial<Feature> = {}): OffsetFaceFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "offsetFace",
    name: v.name,
    faces: v.faces.map((f) => ({ body: f.body, face: f.face })),
    distance: v.distance,
    tool: v.tool,
  };
}

export function offsetFaceStep(doc: HalfCubeDocument, id: string): OffsetFaceFeature | undefined {
  const f = findFeature(doc, id);
  return f && isOffsetFaceFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withOffsetFace(doc: HalfCubeDocument, feature: OffsetFaceFeature): HalfCubeDocument {
  return offsetFaceStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
