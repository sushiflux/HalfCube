// How a split face step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default name) as a host, so no model class holds split rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, SplitFaceFeature } from "../../document/types.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import type { SplitCommandKind } from "../split-common/command.ts";
import { SplitEditor, type SplitAdapter } from "../split-common/editor.ts";
import { splitFaceFeature, splitFaceStep, toolOf, withSplitFace } from "./feature.ts";
import type { SplitFaceDraft, SplitFaceTarget } from "./spec.ts";

export interface SplitFaceHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Fläche teilen1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default name; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: SplitFaceHost["names"]): SplitFaceHost {
  const host = editorHostOf(model, "a split face step");
  return { store: host.store, sync: host.sync, names };
}

export const splitFaceAdapter: SplitAdapter<SplitFaceDraft, SplitFaceFeature> = {
  type: "splitFace",
  feature: (id, name, draft, rest) => splitFaceFeature(id, name, draft, rest),
  place: (committed, feature) => withSplitFace(committed, feature),
  incomplete: (draft) => {
    if (draft.faces.length === 0) return { kind: "incomplete", what: "faces" };
    if (toolOf(draft) === null) return { kind: "incomplete", what: "tool" };
    if (draft.toolKind === "curves" && draft.project === "along" && draft.direction === null) return { kind: "incomplete", what: "direction" };
    return null;
  },
  listsBodies: false,
};

/** The values of a new step: the faces that are selected (or none), no tool yet, curves projected at right angles. */
export function defaultDraft(faces: readonly BodyFaceRef[] = []): SplitFaceDraft {
  return { faces, toolKind: "surface", surface: null, curves: null, project: "normal", direction: null };
}

/** The draft an existing step stands for. */
export function draftOf(feature: SplitFaceFeature): SplitFaceDraft {
  const tool = feature.tool;
  if (tool.kind === "curves") {
    return { faces: feature.faces, toolKind: "curves", surface: null, curves: { sketch: tool.sketch, curves: tool.curves }, project: tool.project, direction: tool.direction ?? null };
  }
  // A body tool is never a split face's (the document check refuses it); it is shown as no tool, so the dialog asks for one.
  return { ...defaultDraft(feature.faces), surface: tool.kind === "body" ? null : tool };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startSplitFace(host: SplitFaceHost, draft: SplitFaceDraft): SplitEditor<SplitFaceDraft, SplitFaceFeature> {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new SplitEditor({ store: host.store, sync: host.sync }, splitFaceAdapter, { id, name: host.names.step(nextNumber(doc, "splitFace")), rest: newStepBase(host.store), draft, bodies: [], editing: false });
}

/** The editor of an existing step. */
export function editSplitFace(host: SplitFaceHost, featureId: string): SplitEditor<SplitFaceDraft, SplitFaceFeature> {
  const feature = splitFaceStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no split face step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<SplitFaceFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new SplitEditor({ store: host.store, sync: host.sync }, splitFaceAdapter, { id: feature.id, name: feature.name, rest, draft: draftOf(feature), bodies: [], editing: true });
}

/** The row a dialog opens with: the first one that is still empty. */
export function firstActive(draft: SplitFaceDraft): SplitFaceTarget {
  if (draft.faces.length === 0) return "faces";
  if (toolOf(draft) === null) return "tool";
  return draft.toolKind === "curves" && draft.project === "along" && draft.direction === null ? "direction" : "faces";
}

/** The kind as the dialog command uses it. */
export function commandKind(host: SplitFaceHost): SplitCommandKind<SplitFaceDraft, SplitFaceFeature, SplitFaceTarget> {
  return {
    type: "splitFace",
    start: (draft) => startSplitFace(host, draft),
    edit: (featureId) => editSplitFace(host, featureId),
    firstActive,
    bodyOf: (draft) => draft.faces[0]?.body ?? null,
  };
}
