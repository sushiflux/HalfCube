// How a fillet step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they need
// from the model (its document, the engine side, the default names) as a host, so no model class holds fillet rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyEdgeRef, FilletFeature } from "../../document/types.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { FilletEditor, type FilletDraft } from "./editor.ts";
import { draftOfSet, filletStep, type FilletSetDraft } from "./feature.ts";

export interface FilletHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Abrunden1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: FilletHost["names"]): FilletHost {
  const host = editorHostOf(model, "a fillet step");
  return { store: host.store, sync: host.sync, names };
}

/** A new set: the same radius along the whole chain, 10 mm, the edges given. */
export function defaultSetDraft(edges: readonly BodyEdgeRef[] = []): FilletSetDraft {
  return { edges, radius: { value: FEATURE_START_LENGTH_MM, unit: "mm" } };
}

/** The values of a new step: one set of the edges given. */
export function defaultDraft(edges: readonly BodyEdgeRef[] = []): FilletDraft {
  return { sets: [defaultSetDraft(edges)] };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startFillet(host: FilletHost, draft: FilletDraft): FilletEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new FilletEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "fillet")), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: FilletFeature): FilletDraft {
  return { sets: feature.sets.map(draftOfSet) };
}

/** The editor of an existing step; `deferred`: no preview before `resume()` (the dialog first asks for the body before the step). */
export function editFillet(host: FilletHost, featureId: string, options: { deferred?: boolean } = {}): FilletEditor {
  const feature = filletStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no fillet step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<FilletFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new FilletEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature), ...(options.deferred ? { deferred: true } : {}) });
}
