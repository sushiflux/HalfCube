// The silhouette split step as a document value: made from the dialog's values, and put into a document. The split makes no body (the body keeps its
// id, stays one solid and is changed in place), so there are no body records here. Small immutable edits only; no engine, no React.
import type { Feature, HalfCubeDocument, SplitSilhouetteFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isSplitSilhouetteFeature, type SplitSilhouetteDraft } from "./spec.ts";

/** The direction of a draft without one: the step is never previewed then (incomplete), so any valid reference serves. */
const NO_DIRECTION = { kind: "originPlane", plane: "xy" } as const;

/** The step for these values: the faces or the body, by the scope; `rest` carries what the step has besides them when it is an edit. */
export function splitSilhouetteFeature(id: string, name: string, draft: SplitSilhouetteDraft, rest: Partial<Feature> = {}): SplitSilhouetteFeature {
  const target = draft.scope === "body" ? { body: draft.body ?? "" } : { faces: draft.faces.map((f) => ({ body: f.body, face: f.face })) };
  // An edit that switches the scope drops the field of the other scope (a step has exactly one of them).
  const { faces: _faces, body: _body, ...kept } = rest as Partial<SplitSilhouetteFeature>;
  return { component: ROOT_COMPONENT, ...kept, id, type: "splitSilhouette", name, ...target, direction: draft.direction ?? NO_DIRECTION };
}

export function splitSilhouetteStep(doc: HalfCubeDocument, id: string): SplitSilhouetteFeature | undefined {
  const f = findFeature(doc, id);
  return f && isSplitSilhouetteFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withSplitSilhouette(doc: HalfCubeDocument, feature: SplitSilhouetteFeature): HalfCubeDocument {
  return splitSilhouetteStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
