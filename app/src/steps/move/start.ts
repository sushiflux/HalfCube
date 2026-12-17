// How a move step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they need
// from the model (its document, the engine side, the default names) as a host, so no model class holds move rules. The align step starts the same way
// (steps/align/start.ts) with its own draft.
import { bodiesOfStep } from "../../document/components.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, MoveFeature } from "../../document/types.ts";
import { newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { moveAdapter, type MoveDraft, draftOf } from "./draft.ts";
import { MotionEditor } from "./editor.ts";
import { moveStep } from "./feature.ts";

export interface MotionHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Verschieben1") and of the bodies it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: MotionHost["names"], what = "a move step"): MotionHost {
  const host = editorHostOf(model, what);
  return { store: host.store, sync: host.sync, names };
}

/** A body record for a step's copy; its default name counts on from the document's bodies and the records the step holds already. */
export function copyRecord(host: MotionHost, featureId: string, held: readonly Body[]): Body {
  const doc = host.store.getSnapshot();
  const n = nextBodyNumber({ components: [...doc.components, { id: "", name: "", bodies: [...held] }] });
  return { id: host.store.newId("b"), name: host.names.body(n), createdBy: featureId, visible: true };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startMove(host: MotionHost, draft: MoveDraft): MotionEditor<MoveDraft, MoveFeature> {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new MotionEditor(
    { store: host.store, sync: host.sync },
    moveAdapter,
    { id, name: host.names.step(nextNumber(doc, "move")), rest: newStepBase(host.store), draft, bodies: [], makeBody: (held) => copyRecord(host, id, held), editing: false },
  );
}

/** The editor of an existing step. */
export function editMove(host: MotionHost, featureId: string): MotionEditor<MoveDraft, MoveFeature> {
  const doc = host.store.getSnapshot();
  const feature = moveStep(doc, featureId);
  if (!feature) throw new Error(`The document has no move step "${featureId}".`);
  const own = bodiesOfStep(doc.components, featureId);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<MoveFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new MotionEditor(
    { store: host.store, sync: host.sync },
    moveAdapter,
    { id: feature.id, name: feature.name, rest, draft: draftOf(feature), bodies: own, makeBody: (held) => copyRecord(host, featureId, held), editing: true },
  );
}
