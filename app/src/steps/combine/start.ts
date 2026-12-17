// How a combine step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default name) as a host, so no model class holds combine rules.
import type { DocumentStore } from "../../document/store.ts";
import type { CombineFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { CombineEditor, type CombineDraft } from "./editor.ts";
import { combineStep } from "./feature.ts";

export interface CombineHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Kombinieren1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default name; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: CombineHost["names"]): CombineHost {
  const host = editorHostOf(model, "a combine step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: a join, nothing chosen yet, the tools ending with the step. */
export function defaultDraft(seed: Partial<CombineDraft> = {}): CombineDraft {
  return { target: seed.target ?? null, tools: seed.tools ?? [], operation: seed.operation ?? "join", keepTools: seed.keepTools ?? false };
}

/** A new step; `draft` replaces the default values (a command with parameters, bodies that were selected). */
export function startCombine(host: CombineHost, draft: CombineDraft): CombineEditor {
  const doc = host.store.getSnapshot();
  return new CombineEditor(
    { store: host.store, sync: host.sync },
    { id: host.store.newId("f"), name: host.names.step(nextNumber(doc, "combine")), rest: newStepBase(host.store), draft, editing: false },
  );
}

/** The draft an existing step stands for. */
export function draftOf(feature: CombineFeature): CombineDraft {
  return { target: feature.target, tools: feature.tools, operation: feature.operation, keepTools: feature.keepTools };
}

/** The editor of an existing step. */
export function editCombine(host: CombineHost, featureId: string): CombineEditor {
  const feature = combineStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no combine step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<CombineFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new CombineEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature), editing: true });
}
