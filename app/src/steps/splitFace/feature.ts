// The split face step as a document value: made from the dialog's values, and put into a document. A face split makes no body (the body keeps its id,
// stays one solid and is changed in place), so there are no body records here. Small immutable edits only; no engine, no React.
import type { Feature, HalfCubeDocument, SplitFaceFeature, SplitTool } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isSplitFaceFeature, type SplitFaceDraft } from "./spec.ts";

/** The tool the step stores for these values; null while the tool of the chosen kind is missing. */
export function toolOf(draft: SplitFaceDraft): SplitTool | null {
  if (draft.toolKind === "surface") return draft.surface;
  if (!draft.curves || draft.curves.curves.length === 0) return null;
  const along = draft.project === "along";
  return { kind: "curves", sketch: draft.curves.sketch, curves: [...draft.curves.curves], project: draft.project, ...(along && draft.direction ? { direction: draft.direction } : {}) };
}

/**
 * The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). A draft without a tool
 * gives a step with an empty curve list, which the document check refuses; the editor never previews it (incomplete).
 */
export function splitFaceFeature(id: string, name: string, draft: SplitFaceDraft, rest: Partial<Feature> = {}): SplitFaceFeature {
  const tool = toolOf(draft) ?? { kind: "curves", sketch: "", curves: [], project: "normal" };
  return { component: ROOT_COMPONENT, ...rest, id, type: "splitFace", name, faces: draft.faces.map((f) => ({ body: f.body, face: f.face })), tool };
}

export function splitFaceStep(doc: HalfCubeDocument, id: string): SplitFaceFeature | undefined {
  const f = findFeature(doc, id);
  return f && isSplitFaceFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withSplitFace(doc: HalfCubeDocument, feature: SplitFaceFeature): HalfCubeDocument {
  return splitFaceStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
