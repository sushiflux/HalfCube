// How a mirror step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds mirror rules.
import { bodiesOfStep } from "../../document/components.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, MirrorFeature } from "../../document/types.ts";
import { newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { MirrorEditor, type MirrorDraft } from "./mirror-editor.ts";
import { mirrorStep } from "./mirror-feature.ts";

export interface MirrorHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Spiegeln1") and of the bodies it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: MirrorHost["names"]): MirrorHost {
  const host = editorHostOf(model, "a mirror step");
  return { store: host.store, sync: host.sync, names };
}

/** A body record for the step; its default name counts on from the document's bodies and the records the step holds already. */
function bodyRecord(host: MirrorHost, featureId: string, held: readonly Body[]): Body {
  const doc = host.store.getSnapshot();
  const n = nextBodyNumber({ components: [...doc.components, { id: "", name: "", bodies: [...held] }] });
  return { id: host.store.newId("b"), name: host.names.body(n), createdBy: featureId, visible: true };
}

/** The values of a new step: nothing chosen yet, as new bodies. */
export function defaultDraft(seed: Partial<Pick<MirrorDraft, "source" | "objects" | "plane">> = {}): MirrorDraft {
  return {
    source: seed.source ?? "bodies",
    objects: seed.objects ?? [],
    plane: seed.plane ?? null,
    choice: { operation: "newBody", targets: [] },
  };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startMirror(host: MirrorHost, draft: MirrorDraft): MirrorEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new MirrorEditor(
    { store: host.store, sync: host.sync },
    { id, name: host.names.step(nextNumber(doc, "mirror")), rest: newStepBase(host.store), draft, bodies: [], makeBody: (held) => bodyRecord(host, id, held), editing: false },
  );
}

/** The draft an existing step stands for. */
export function draftOf(feature: MirrorFeature): MirrorDraft {
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return { source: feature.source, objects: feature.objects, plane: feature.plane, choice: { operation: feature.operation, targets } };
}

/** The editor of an existing step. */
export function editMirror(host: MirrorHost, featureId: string): MirrorEditor {
  const doc = host.store.getSnapshot();
  const feature = mirrorStep(doc, featureId);
  if (!feature) throw new Error(`The document has no mirror step "${featureId}".`);
  const own = bodiesOfStep(doc.components, featureId);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<MirrorFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new MirrorEditor(
    { store: host.store, sync: host.sync },
    { id: feature.id, name: feature.name, rest, draft: draftOf(feature), bodies: own, makeBody: (held) => bodyRecord(host, featureId, held), editing: true },
  );
}
