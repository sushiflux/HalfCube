// How a thread step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default names) as a host, so no model class holds thread rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, ThreadFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { ThreadEditor, type ThreadDraft } from "./editor.ts";
import { threadStep } from "./feature.ts";
import { chosenOf } from "./form.ts";
import { DEFAULT_STANDARD, fitOf, standardOf } from "./standards.ts";

export interface ThreadHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Gewinde1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: ThreadHost["names"]): ThreadHost {
  const host = editorHostOf(model, "a thread step");
  return { store: host.store, sync: host.sync, names };
}

/** The size a new thread starts with before the face says better (the command suggests one from the face's diameter). */
export const START_SIZE = "M10";

/** The values of a new step: the size M10 of ISO metric coarse (until the face suggests one), over the whole face, cosmetic. */
export function defaultDraft(face: BodyFaceRef | null, internal: boolean): ThreadDraft {
  const size = chosenOf(START_SIZE)!;
  return {
    face,
    standard: size.standard,
    size: size.name,
    pitch: size.pitch,
    fit: fitOf(standardOf(DEFAULT_STANDARD)!, internal),
    ...(size.diameter ? { diameter: size.diameter } : {}),
    internal,
    extent: { full: true },
    modelled: false,
  };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startThread(host: ThreadHost, draft: ThreadDraft): ThreadEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new ThreadEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "thread")), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: ThreadFeature): ThreadDraft {
  return {
    face: feature.face,
    standard: feature.standard,
    size: feature.size,
    pitch: feature.pitch,
    fit: feature.fit,
    ...(feature.diameter ? { diameter: feature.diameter } : {}),
    internal: feature.internal,
    extent: feature.full
      ? { full: true }
      : { full: false, length: feature.length ?? { value: 0, unit: "mm" }, ...(feature.offset ? { offset: feature.offset } : {}), ...(feature.reversed ? { reversed: true } : {}) },
    modelled: feature.modelled,
  };
}

/** The editor of an existing step. */
export function editThread(host: ThreadHost, featureId: string): ThreadEditor {
  const feature = threadStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no thread step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<ThreadFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new ThreadEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
