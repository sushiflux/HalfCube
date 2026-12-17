// How a draft step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default name) as a host, so no model class holds draft rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, DraftFeature, GeomRef } from "../../document/types.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { DraftEditor, type DraftDraft } from "./editor.ts";
import { draftStep, sameGeomRef } from "./feature.ts";
import { DEFAULT_DRAFT_ANGLE } from "./spec.ts";

export interface DraftHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Formschräge1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default name; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: DraftHost["names"]): DraftHost {
  const host = editorHostOf(model, "a draft step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: nothing chosen but the faces given, one-sided, the pull direction following the neutral plane, DEFAULT_DRAFT_ANGLE degrees. */
export function defaultDraft(faces: readonly BodyFaceRef[] = [], neutral: GeomRef | null = null): DraftDraft {
  return { faces, neutral, pull: null, angle: { value: DEFAULT_DRAFT_ANGLE, unit: "deg" }, angle2: null, flip: false };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startDraft(host: DraftHost, draft: DraftDraft): DraftEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new DraftEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "draft")), rest: newStepBase(host.store), draft });
}

/**
 * The draft an existing step stands for. A pull direction equal to the neutral plane is the one that follows it (that is how a step without its own
 * pull direction is stored, feature.ts), so the dialog shows it as "follows the neutral plane".
 */
export function draftOf(feature: DraftFeature): DraftDraft {
  return {
    faces: feature.faces,
    neutral: feature.neutral,
    pull: sameGeomRef(feature.pull, feature.neutral) ? null : feature.pull,
    angle: feature.angle,
    angle2: feature.twoSided ? feature.twoSided.angle2 : null,
    flip: feature.flip === true,
  };
}

/** The editor of an existing step. */
export function editDraft(host: DraftHost, featureId: string): DraftEditor {
  const feature = draftStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no draft step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<DraftFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new DraftEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
