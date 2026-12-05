// The remove step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are in
// model/doc-edit.ts); no engine, no React. A remove makes no body, so unlike the kinds that make one it adds no body record.
import type { Feature, HalfCubeDocument, RemoveFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isRemoveFeature } from "./spec.ts";

/** Everything a remove step is made from. */
export interface RemoveValues {
  id: string;
  name: string;
  /** The bodies that end with the step, each once, in the order of the choice. */
  bodies: readonly string[];
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function removeFeature(v: RemoveValues, rest: Partial<Feature> = {}): RemoveFeature {
  return { component: ROOT_COMPONENT, ...rest, id: v.id, type: "remove", name: v.name, bodies: [...v.bodies] };
}

export function removeStep(doc: HalfCubeDocument, id: string): RemoveFeature | undefined {
  const f = findFeature(doc, id);
  return f && isRemoveFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it (an edit keeps its place), added at the rollback marker otherwise. */
export function withRemove(doc: HalfCubeDocument, feature: RemoveFeature): HalfCubeDocument {
  return removeStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
