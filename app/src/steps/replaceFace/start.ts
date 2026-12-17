// How a replace face step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds replace face rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, GeomRef, ReplaceFaceFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { ReplaceFaceEditor, type ReplaceFaceDraft } from "./editor.ts";
import { replaceFaceStep } from "./feature.ts";

export interface ReplaceFaceHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Fläche ersetzen1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: ReplaceFaceHost["names"]): ReplaceFaceHost {
  const host = editorHostOf(model, "a replace face step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: the faces chosen beforehand (or none) and no target yet (there is no value it could start with). */
export function defaultDraft(faces: readonly BodyFaceRef[], target: GeomRef | null = null): ReplaceFaceDraft {
  return { faces, target };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startReplaceFace(host: ReplaceFaceHost, draft: ReplaceFaceDraft): ReplaceFaceEditor {
  const doc = host.store.getSnapshot();
  return new ReplaceFaceEditor({ store: host.store, sync: host.sync }, { id: host.store.newId("f"), name: host.names.step(nextNumber(doc, "replaceFace")), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: ReplaceFaceFeature): ReplaceFaceDraft {
  return { faces: feature.faces, target: feature.target };
}

/** The editor of an existing step. */
export function editReplaceFace(host: ReplaceFaceHost, featureId: string): ReplaceFaceEditor {
  const feature = replaceFaceStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no replace face step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<ReplaceFaceFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new ReplaceFaceEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
