// How a sweep step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds sweep rules.
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, ProfileRef, SweepFeature } from "../../document/types.ts";
import { bodyOf, newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { SweepEditor, type SweepDraft } from "./sweep-editor.ts";
import { sweepStep } from "./sweep-feature.ts";

export interface SweepHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Sweep1") and of the body it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: SweepHost["names"]): SweepHost {
  const host = editorHostOf(model, "a sweep step");
  return { store: host.store, sync: host.sync, names };
}

function bodyRecord(host: SweepHost, featureId: string): Body {
  return { id: host.store.newId("b"), name: host.names.body(nextBodyNumber(host.store.getSnapshot())), createdBy: featureId, visible: true };
}

/** The values of a new step: the chosen areas swept along the chosen path with the profile turning with it, kept in size, as a new body. */
export function defaultDraft(profiles: readonly ProfileRef[] = [], path: readonly GeomRef[] = []): SweepDraft {
  return {
    profiles,
    path,
    orientation: "frenet",
    twist: null,
    scale: null,
    choice: { operation: "newBody", targets: [] },
  };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startSweep(host: SweepHost, draft: SweepDraft): SweepEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new SweepEditor(
    { store: host.store, sync: host.sync },
    {
      id,
      name: host.names.step(nextNumber(doc, "sweep")),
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
export function draftOf(feature: SweepFeature): SweepDraft {
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return {
    profiles: feature.profiles,
    path: feature.path,
    orientation: feature.orientation,
    twist: feature.twist ?? null,
    scale: feature.scale ?? null,
    choice: { operation: feature.operation, targets },
  };
}

/** The editor of an existing step. */
export function editSweep(host: SweepHost, featureId: string): SweepEditor {
  const doc = host.store.getSnapshot();
  const feature = sweepStep(doc, featureId);
  if (!feature) throw new Error(`The document has no sweep step "${featureId}".`);
  const own = feature.operation === "newBody" ? bodyOf(doc, feature.body) : undefined;
  if (feature.operation === "newBody" && !own) throw new Error(`The document has no body "${feature.body}" for the step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<SweepFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new SweepEditor(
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
