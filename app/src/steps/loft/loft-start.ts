// How a loft step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds loft rules.
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, LoftFeature } from "../../document/types.ts";
import { bodyOf, newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { LoftEditor, type LoftDraft } from "./loft-editor.ts";
import { loftStep, type LoftSection } from "./loft-feature.ts";

export interface LoftHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Erhebung1") and of the body it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: LoftHost["names"]): LoftHost {
  const host = editorHostOf(model, "a loft step");
  return { store: host.store, sync: host.sync, names };
}

function bodyRecord(host: LoftHost, featureId: string): Body {
  return { id: host.store.newId("b"), name: host.names.body(nextBodyNumber(host.store.getSnapshot())), createdBy: featureId, visible: true };
}

/** The values of a new step: the chosen sections, smooth, open, without a guide, as a new body. */
export function defaultDraft(sections: readonly LoftSection[] = []): LoftDraft {
  return { sections, ruled: false, closed: false, guide: "none", rails: [], centreLine: [], choice: { operation: "newBody", targets: [] } };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startLoft(host: LoftHost, draft: LoftDraft): LoftEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new LoftEditor(
    { store: host.store, sync: host.sync },
    {
      id,
      name: host.names.step(nextNumber(doc, "loft")),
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
export function draftOf(feature: LoftFeature): LoftDraft {
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return {
    sections: feature.sections,
    ruled: feature.ruled,
    closed: feature.closed,
    guide: feature.guide,
    rails: (feature.rails ?? []).map((r): readonly GeomRef[] => r.curves),
    centreLine: feature.centreLine ?? [],
    choice: { operation: feature.operation, targets },
  };
}

/** The editor of an existing step. */
export function editLoft(host: LoftHost, featureId: string): LoftEditor {
  const doc = host.store.getSnapshot();
  const feature = loftStep(doc, featureId);
  if (!feature) throw new Error(`The document has no loft step "${featureId}".`);
  const own = feature.operation === "newBody" ? bodyOf(doc, feature.body) : undefined;
  if (feature.operation === "newBody" && !own) throw new Error(`The document has no body "${feature.body}" for the step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<LoftFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new LoftEditor(
    { store: host.store, sync: host.sync },
    {
      id: feature.id,
      name: feature.name,
      rest,
      draft: draftOf(feature),
      body: own ?? (() => bodyRecord(host, featureId)),
      editing: true,
      madeBefore: own ? own.id : null,
    },
  );
}
