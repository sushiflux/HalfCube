// The combine step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones
// are in model/doc-edit.ts); no engine, no React. A combine makes no body, so there is no body record to add or to take away: the target keeps
// its id and the tools end with the step (they stay in the component's list, the engine reports them as ended).
import type { CombineFeature, Feature, HalfCubeDocument } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isCombineFeature, type CombineOperation } from "./spec.ts";

/** Everything a combine step is made from. */
export interface CombineValues {
  id: string;
  name: string;
  /** The body that is changed. */
  target: string;
  /** The bodies that are joined to, cut from or intersected with the target, in the order they are applied. */
  tools: readonly string[];
  operation: CombineOperation;
  /** The tools stay as they are instead of ending with the step. */
  keepTools: boolean;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function combineFeature(v: CombineValues, rest: Partial<Feature> = {}): CombineFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "combine",
    name: v.name,
    target: v.target,
    tools: [...v.tools],
    operation: v.operation,
    keepTools: v.keepTools,
  };
}

export function combineStep(doc: HalfCubeDocument, id: string): CombineFeature | undefined {
  const f = findFeature(doc, id);
  return f && isCombineFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise (at the rollback marker, when there is one). */
export function withCombine(doc: HalfCubeDocument, feature: CombineFeature): HalfCubeDocument {
  return combineStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
