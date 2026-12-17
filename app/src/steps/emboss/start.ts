// How an emboss step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default name) as a host, so no model class holds emboss rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, EmbossFeature, ProfileRef } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { EmbossEditor, type EmbossDraft } from "./editor.ts";
import { embossStep } from "./feature.ts";

export interface EmbossHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Prägung1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: EmbossHost["names"]): EmbossHost {
  const host = editorHostOf(model, "an emboss step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: raised by 10 mm along the sketch normal. */
export function defaultDraft(profiles: readonly ProfileRef[] = [], faces: readonly BodyFaceRef[] = []): EmbossDraft {
  return { profiles, faces, depth: { value: FEATURE_START_LENGTH_MM, unit: "mm" }, mode: "emboss", direction: null };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startEmboss(host: EmbossHost, draft: EmbossDraft): EmbossEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new EmbossEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "emboss")), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: EmbossFeature): EmbossDraft {
  return { profiles: feature.profiles, faces: feature.faces, depth: feature.depth, mode: feature.mode, direction: feature.direction ?? null };
}

/** The editor of an existing step. */
export function editEmboss(host: EmbossHost, featureId: string): EmbossEditor {
  const feature = embossStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no emboss step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<EmbossFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new EmbossEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
