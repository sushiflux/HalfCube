// How a scale step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default name) as a host, so no model class holds scale rules.
import type { GeomRef, ScaleFeature } from "../../document/types.ts";
import type { DocumentStore } from "../../document/store.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { ScaleEditor, type ScaleDraft } from "./editor.ts";
import { scaleStep } from "./feature.ts";
import { DEFAULT_SCALE_FACTOR } from "./spec.ts";

export interface ScaleHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Skalieren1"), translated by the caller. */
  names: { step(n: number): string };
}

/** The store and the engine side of a model, with the default name; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: ScaleHost["names"]): ScaleHost {
  const host = editorHostOf(model, "a scale step");
  return { store: host.store, sync: host.sync, names };
}

/** The reference point a new step starts with: the origin of the model. */
export const ORIGIN_POINT: GeomRef = { kind: "originPoint" };

/** The values of a new step: nothing chosen yet, about the origin, one factor of 2 (see DEFAULT_SCALE_FACTOR). */
export function defaultDraft(bodies: readonly string[] = []): ScaleDraft {
  return { bodies, point: ORIGIN_POINT, factors: { mode: "uniform", factor: { value: DEFAULT_SCALE_FACTOR } } };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startScale(host: ScaleHost, draft: ScaleDraft): ScaleEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new ScaleEditor({ store: host.store, sync: host.sync }, { id, name: host.names.step(nextNumber(doc, "scale")), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: ScaleFeature): ScaleDraft {
  const factors: ScaleDraft["factors"] = feature.factors
    ? { mode: "axes", x: feature.factors.x, y: feature.factors.y, z: feature.factors.z }
    : { mode: "uniform", factor: feature.factor ?? { value: DEFAULT_SCALE_FACTOR } };
  return { bodies: feature.bodies, point: feature.point, factors };
}

/** The editor of an existing step. */
export function editScale(host: ScaleHost, featureId: string): ScaleEditor {
  const feature = scaleStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no scale step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<ScaleFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new ScaleEditor({ store: host.store, sync: host.sync }, { id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
