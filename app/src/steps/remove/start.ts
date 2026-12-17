// How a remove step is started and reopened: a new step with its bodies, and the editor of an existing step. The functions take what they need from
// the model (its document, the engine side, the default names) as a host, so no model class holds remove rules.
import type { DocumentStore } from "../../document/store.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { RemoveEditor, type RemoveDraft } from "./editor.ts";
import { removeStep } from "./feature.ts";

export interface RemoveHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Entfernen1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: RemoveHost["names"]): RemoveHost {
  const host = editorHostOf(model, "a remove step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: the bodies that are chosen, none while the dialog waits for clicks. */
export function defaultDraft(bodies: readonly string[]): RemoveDraft {
  return { bodies };
}

/** A new step; `draft` carries the bodies (a command with parameters, or the selection the tool started from). */
export function startRemove(host: RemoveHost, draft: RemoveDraft): RemoveEditor {
  const doc = host.store.getSnapshot();
  return new RemoveEditor(
    { store: host.store, sync: host.sync },
    { id: host.store.newId("f"), name: host.names.step(nextNumber(doc, "remove")), rest: newStepBase(host.store), draft, editing: false },
  );
}

/** The draft an existing step stands for. */
export function draftOf(bodies: readonly string[]): RemoveDraft {
  return { bodies };
}

/** The editor of an existing step. */
export function editRemove(host: RemoveHost, featureId: string): RemoveEditor {
  const feature = removeStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no remove step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new RemoveEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature.bodies), editing: true });
}
