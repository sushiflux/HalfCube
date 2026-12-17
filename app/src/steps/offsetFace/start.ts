// How an offset face step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds offset face rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, HalfCubeDocument, OffsetFaceFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, trailingNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { OffsetFaceEditor, type OffsetFaceDraft } from "./editor.ts";
import { offsetFaceStep } from "./feature.ts";
import { isOffsetFaceFeature, type OffsetFaceTool } from "./spec.ts";

export interface OffsetFaceHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Fläche versetzen1" or "Drücken/Ziehen1", by the tool that writes it), translated by the caller. */
  names: { step(n: number, tool: OffsetFaceTool): string };
}

/**
 * The number of the next default name of a step the command "Drücken/Ziehen" writes ("Drücken/Ziehen3"): one more than the steps it wrote, and more
 * than any number their names end with (the rule of model/doc-edit.ts nextNumber, counted over the offset face steps with the tool "pressPull"
 * only, so "Fläche versetzen1" and "Drücken/Ziehen1" can stand side by side).
 */
export function nextPressPullNumber(doc: HalfCubeDocument): number {
  const same = doc.timeline.filter((f) => isOffsetFaceFeature(f) && f.tool === "pressPull");
  return Math.max(same.length, ...same.map((f) => trailingNumber(f.name))) + 1;
}

/** The number of the next default name for a step written by `tool`. */
export function nextStepNumber(doc: HalfCubeDocument, tool: OffsetFaceTool): number {
  return tool === "pressPull" ? nextPressPullNumber(doc) : nextNumber(doc, "offsetFace");
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: OffsetFaceHost["names"]): OffsetFaceHost {
  const host = editorHostOf(model, "an offset face step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: the distance 10 mm out of the material, written by the command "Fläche versetzen" unless told otherwise. */
export function defaultDraft(faces: readonly BodyFaceRef[], tool: OffsetFaceTool = "offsetFace"): OffsetFaceDraft {
  return { faces, distance: { value: FEATURE_START_LENGTH_MM, unit: "mm" }, tool };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startOffsetFace(host: OffsetFaceHost, draft: OffsetFaceDraft): OffsetFaceEditor {
  const doc = host.store.getSnapshot();
  return new OffsetFaceEditor({ store: host.store, sync: host.sync }, { id: host.store.newId("f"), name: host.names.step(nextStepNumber(doc, draft.tool), draft.tool), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: OffsetFaceFeature): OffsetFaceDraft {
  return { faces: feature.faces, distance: feature.distance, tool: feature.tool };
}

/** The editor of an existing step. */
export function editOffsetFace(host: OffsetFaceHost, featureId: string): OffsetFaceEditor {
  const feature = offsetFaceStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no offset face step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<OffsetFaceFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new OffsetFaceEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
