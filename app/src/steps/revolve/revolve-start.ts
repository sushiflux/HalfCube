// How a revolve step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds revolve rules.
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, ProfileRef, RevolveFeature } from "../../document/types.ts";
import { bodyOf, newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { RevolveEditor, type RevolveDraft } from "./revolve-editor.ts";
import { revolveStep } from "./revolve-feature.ts";
import { REVOLVE_DEFAULT_ANGLE } from "./revolve-form.ts";

export interface RevolveHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Drehung1") and of the body it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: RevolveHost["names"]): RevolveHost {
  const host = editorHostOf(model, "a revolve step");
  return { store: host.store, sync: host.sync, names };
}

function bodyRecord(host: RevolveHost, featureId: string): Body {
  return { id: host.store.newId("b"), name: host.names.body(nextBodyNumber(host.store.getSnapshot())), createdBy: featureId, visible: true };
}

/** The values of a new step: a full turn of the chosen areas about the chosen axis, as a new body. */
export function defaultDraft(profiles: readonly ProfileRef[] = [], axis: GeomRef | null = null): RevolveDraft {
  return {
    profiles,
    axis,
    extent: "angle",
    angle: { value: REVOLVE_DEFAULT_ANGLE, unit: "deg" },
    angle2: null,
    choice: { operation: "newBody", targets: [] },
  };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startRevolve(host: RevolveHost, draft: RevolveDraft): RevolveEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new RevolveEditor(
    { store: host.store, sync: host.sync },
    {
      id,
      name: host.names.step(nextNumber(doc, "revolve")),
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
export function draftOf(feature: RevolveFeature): RevolveDraft {
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return {
    profiles: feature.profiles,
    axis: feature.axis,
    extent: feature.extent,
    angle: feature.angle,
    angle2: feature.angle2 ?? null,
    choice: { operation: feature.operation, targets },
  };
}

/** The editor of an existing step. */
export function editRevolve(host: RevolveHost, featureId: string): RevolveEditor {
  const doc = host.store.getSnapshot();
  const feature = revolveStep(doc, featureId);
  if (!feature) throw new Error(`The document has no revolve step "${featureId}".`);
  const own = feature.operation === "newBody" ? bodyOf(doc, feature.body) : undefined;
  if (feature.operation === "newBody" && !own) throw new Error(`The document has no body "${feature.body}" for the step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<RevolveFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new RevolveEditor(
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
