// The split body step as a document value: made from the dialog's values, and put into a document together with the body records of its further
// pieces. Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
//
// The first piece keeps the id of the body; every further piece is a body the components list as made by the step (createdBy), one record per piece
// in the engine's order of the pieces. How many there are is the engine's answer (split_pieces_changed with values.pieces), never worked out here.
import { replaceStepBodies } from "../../document/kinds/reconcile.ts";
import type { Body, Feature, HalfCubeDocument, SplitBodyFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isSplitBodyFeature, type SplitBodyDraft } from "./spec.ts";

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function splitBodyFeature(id: string, name: string, draft: SplitBodyDraft, rest: Partial<Feature> = {}): SplitBodyFeature {
  return { component: ROOT_COMPONENT, ...rest, id, type: "splitBody", name, body: draft.body ?? "", tools: [...draft.tools], extendTool: draft.extendTool };
}

export function splitBodyStep(doc: HalfCubeDocument, id: string): SplitBodyFeature | undefined {
  const f = findFeature(doc, id);
  return f && isSplitBodyFeature(f) ? f : undefined;
}

/**
 * The document with this step (replaced in place when the timeline has it, appended otherwise) and exactly `made` as the bodies of its further pieces,
 * in the engine's order. Records the document lists already keep their names, visibility and transparency; records this step made before and no
 * longer makes leave the document with the analysis references to them (the editor refuses that while a later step uses such a body).
 */
export function withSplitBody(doc: HalfCubeDocument, feature: SplitBodyFeature, made: readonly Body[]): HalfCubeDocument {
  for (const b of made) if (b.createdBy !== feature.id) throw new Error(`The body record "${b.id}" is not made by the step "${feature.id}".`);
  const placed = findFeature(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  return replaceStepBodies(placed, feature.id, made, ROOT_COMPONENT);
}
