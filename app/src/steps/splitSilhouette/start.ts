// How a silhouette split step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default name) as a host, so no model class holds split rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, SplitSilhouetteFeature } from "../../document/types.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import type { SplitCommandKind } from "../split-common/command.ts";
import { SplitEditor, type SplitAdapter } from "../split-common/editor.ts";
import { splitSilhouetteFeature, splitSilhouetteStep, withSplitSilhouette } from "./feature.ts";
import type { SplitSilhouetteDraft, SplitSilhouetteTarget } from "./spec.ts";

export interface SplitSilhouetteHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Silhouette teilen1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default name; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: SplitSilhouetteHost["names"]): SplitSilhouetteHost {
  const host = editorHostOf(model, "a silhouette split step");
  return { store: host.store, sync: host.sync, names };
}

export const splitSilhouetteAdapter: SplitAdapter<SplitSilhouetteDraft, SplitSilhouetteFeature> = {
  type: "splitSilhouette",
  feature: (id, name, draft, rest) => splitSilhouetteFeature(id, name, draft, rest),
  place: (committed, feature) => withSplitSilhouette(committed, feature),
  incomplete: (draft) => {
    if (draft.scope === "faces" ? draft.faces.length === 0 : draft.body === null) return { kind: "incomplete", what: draft.scope === "faces" ? "faces" : "body" };
    return draft.direction === null ? { kind: "incomplete", what: "direction" } : null;
  },
  listsBodies: false,
};

/** The values of a new step: the faces that are selected (or none), no direction yet. */
export function defaultDraft(faces: readonly BodyFaceRef[] = []): SplitSilhouetteDraft {
  return { scope: "faces", faces, body: null, direction: null };
}

/** The draft an existing step stands for. */
export function draftOf(feature: SplitSilhouetteFeature): SplitSilhouetteDraft {
  return feature.body !== undefined
    ? { scope: "body", faces: [], body: feature.body, direction: feature.direction }
    : { scope: "faces", faces: feature.faces ?? [], body: null, direction: feature.direction };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startSplitSilhouette(host: SplitSilhouetteHost, draft: SplitSilhouetteDraft): SplitEditor<SplitSilhouetteDraft, SplitSilhouetteFeature> {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new SplitEditor({ store: host.store, sync: host.sync }, splitSilhouetteAdapter, {
    id,
    name: host.names.step(nextNumber(doc, "splitSilhouette")),
    rest: newStepBase(host.store),
    draft,
    bodies: [],
    editing: false,
  });
}

/** The editor of an existing step. */
export function editSplitSilhouette(host: SplitSilhouetteHost, featureId: string): SplitEditor<SplitSilhouetteDraft, SplitSilhouetteFeature> {
  const feature = splitSilhouetteStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no silhouette split step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<SplitSilhouetteFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new SplitEditor({ store: host.store, sync: host.sync }, splitSilhouetteAdapter, { id: feature.id, name: feature.name, rest, draft: draftOf(feature), bodies: [], editing: true });
}

/** The kind as the dialog command uses it. */
export function commandKind(host: SplitSilhouetteHost): SplitCommandKind<SplitSilhouetteDraft, SplitSilhouetteFeature, SplitSilhouetteTarget> {
  return {
    type: "splitSilhouette",
    start: (draft) => startSplitSilhouette(host, draft),
    edit: (featureId) => editSplitSilhouette(host, featureId),
    firstActive: (draft) => ((draft.scope === "faces" ? draft.faces.length > 0 : draft.body !== null) && draft.direction === null ? "direction" : "target"),
    bodyOf: (draft) => (draft.scope === "body" ? draft.body : (draft.faces[0]?.body ?? null)),
  };
}
