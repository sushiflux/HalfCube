// How a thicken step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default names) as a host, so no model class holds thicken rules.
import type { DocumentStore } from "../../document/store.ts";
import type { Body, BodyFaceRef, ThickenFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { bodyOf, newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { ThickenEditor, type ThickenDraft } from "./editor.ts";
import { thickenStep } from "./feature.ts";

export interface ThickenHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Verdicken1") and of the body it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: ThickenHost["names"]): ThickenHost {
  const host = editorHostOf(model, "a thicken step");
  return { store: host.store, sync: host.sync, names };
}

function bodyRecord(host: ThickenHost, featureId: string): Body {
  return { id: host.store.newId("b"), name: host.names.body(nextBodyNumber(host.store.getSnapshot())), createdBy: featureId, visible: true };
}

/** The values of a new step: the thickness 10 mm, outward, as a new body. */
export function defaultDraft(faces: readonly BodyFaceRef[]): ThickenDraft {
  return { faces, thickness: { value: FEATURE_START_LENGTH_MM, unit: "mm" }, side: "outside", choice: { operation: "newBody", targets: [] } };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startThicken(host: ThickenHost, draft: ThickenDraft): ThickenEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new ThickenEditor(
    { store: host.store, sync: host.sync },
    {
      id,
      name: host.names.step(nextNumber(doc, "thicken")),
      rest: newStepBase(host.store),
      draft,
      // A step that works on existing bodies makes none; the record is made when the step makes one (now, or when the dialog switches to newBody).
      body: draft.choice.operation === "newBody" ? bodyRecord(host, id) : () => bodyRecord(host, id),
      editing: false,
      madeBefore: null,
    },
  );
}

/** The draft an existing step stands for. */
export function draftOf(feature: ThickenFeature): ThickenDraft {
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return { faces: feature.faces, thickness: feature.thickness, side: feature.side, choice: { operation: feature.operation, targets } };
}

/** The editor of an existing step. */
export function editThicken(host: ThickenHost, featureId: string): ThickenEditor {
  const doc = host.store.getSnapshot();
  const feature = thickenStep(doc, featureId);
  if (!feature) throw new Error(`The document has no thicken step "${featureId}".`);
  const own = feature.operation === "newBody" ? bodyOf(doc, feature.body) : undefined;
  if (feature.operation === "newBody" && !own) throw new Error(`The document has no body "${feature.body}" for the step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<ThickenFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new ThickenEditor(
    { store: host.store, sync: host.sync },
    { id: feature.id, name: feature.name, rest, draft: draftOf(feature), body: own ?? (() => bodyRecord(host, featureId)), editing: true, madeBefore: own ? own.id : null },
  );
}
