// How a chamfer step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they need
// from the model (its document, the engine side, the default names) as a host, so no model class holds chamfer rules.
import type { DocumentStore } from "../../document/store.ts";
import type { BodyEdgeRef, ChamferFeature } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { ChamferEditor, type ChamferDraft } from "./editor.ts";
import { chamferStep, draftOfSet, type ChamferSetDraft } from "./feature.ts";
import { CHAMFER_START_ANGLE_DEG } from "./spec.ts";

export interface ChamferHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Fase1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: ChamferHost["names"]): ChamferHost {
  const host = editorHostOf(model, "a chamfer step");
  return { store: host.store, sync: host.sync, names };
}

/** A new set: the same distance on both faces, 10 mm, the edges given. */
export function defaultSetDraft(edges: readonly BodyEdgeRef[] = []): ChamferSetDraft {
  return { edges, kind: "equal", distance: { value: FEATURE_START_LENGTH_MM, unit: "mm" }, flip: false };
}

/** The values of a new step: one set of the edges given. */
export function defaultDraft(edges: readonly BodyEdgeRef[] = []): ChamferDraft {
  return { sets: [defaultSetDraft(edges)] };
}

/** The start values of the second distance and the angle, for a kind switched to one that uses them (the dialog holds the texts; commands use these). */
export const START_DISTANCE2 = { value: FEATURE_START_LENGTH_MM, unit: "mm" } as const;
export const START_ANGLE = { value: CHAMFER_START_ANGLE_DEG, unit: "deg" } as const;

/** A new step; `draft` replaces the default values (a command with parameters). `deferred`: no preview before `resume()`. */
export function startChamfer(host: ChamferHost, draft: ChamferDraft): ChamferEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new ChamferEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "chamfer")), rest: newStepBase(host.store), draft, editing: false });
}

/** The draft an existing step stands for. */
export function draftOf(feature: ChamferFeature): ChamferDraft {
  return { sets: feature.sets.map(draftOfSet) };
}

/** The editor of an existing step. */
export function editChamfer(host: ChamferHost, featureId: string, options: { deferred?: boolean } = {}): ChamferEditor {
  const doc = host.store.getSnapshot();
  const feature = chamferStep(doc, featureId);
  if (!feature) throw new Error(`The document has no chamfer step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<ChamferFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new ChamferEditor(
    { store: host.store, sync: host.sync },
    { id: feature.id, name: feature.name, rest, draft: draftOf(feature), editing: true, ...(options.deferred ? { deferred: true } : {}) },
  );
}
