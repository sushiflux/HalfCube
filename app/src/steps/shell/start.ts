// How a shell step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they need
// from the model (its document, the engine side, the default names) as a host, so no model class holds shell rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, ShellFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { ShellEditor, type ShellDraft } from "./editor.ts";
import { shellStep } from "./feature.ts";

export interface ShellHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Schale1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: ShellHost["names"]): ShellHost {
  const host = editorHostOf(model, "a shell step");
  return { store: host.store, sync: host.sync, names };
}

/**
 * The values of a new step: the wall 10 mm, into the body. The body is the one of the open faces given, else the one given (a body chosen
 * beforehand), else none yet.
 */
export function defaultDraft(input: { body?: string | null; openFaces?: readonly BodyFaceRef[] } = {}): ShellDraft {
  const openFaces = input.openFaces ?? [];
  return { body: openFaces[0]?.body ?? input.body ?? null, openFaces, thickness: { value: FEATURE_START_LENGTH_MM, unit: "mm" }, side: "inside" };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startShell(host: ShellHost, draft: ShellDraft): ShellEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new ShellEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "shell")), rest: newStepBase(host.store), draft, editing: false });
}

/** The draft an existing step stands for. */
export function draftOf(feature: ShellFeature): ShellDraft {
  return { body: feature.body, openFaces: feature.openFaces, thickness: feature.thickness, side: feature.side };
}

/** The editor of an existing step. */
export function editShell(host: ShellHost, featureId: string): ShellEditor {
  const feature = shellStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no shell step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<ShellFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new ShellEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature), editing: true });
}
