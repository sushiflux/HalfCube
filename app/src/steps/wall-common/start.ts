// How a wall step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they need
// from the model (its document, the engine side, the default names) as a host, so no model class holds wall rules.
import type { DocumentStore } from "../../document/store.ts";
import type { GeomRef } from "../../document/types.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { WallEditor, type WallDraft } from "./editor.ts";
import { wallStep } from "./feature.ts";
import type { WallType } from "./spec.ts";

export interface WallHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Rippe1"), translated by the caller. */
  names: { step(type: WallType, n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: WallHost["names"]): WallHost {
  const host = editorHostOf(model, "a wall step");
  return { store: host.store, sync: host.sync, names };
}

/** The values of a new step: the thickness 10 mm, on both sides of the sketch plane, growing in it until the body closes the wall in. */
export function defaultDraft(curves: readonly GeomRef[], body: string | null): WallDraft {
  return { curves, body, thickness: { value: FEATURE_START_LENGTH_MM, unit: "mm" }, side: "symmetric", direction: "inPlane" };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startWall(host: WallHost, type: WallType, draft: WallDraft): WallEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new WallEditor({ store: host.store, sync: host.sync }, { type, id, name: host.names.step(type, nextNumber(doc, type)), rest: newStepBase(host.store), draft });
}

/** The draft an existing step stands for. */
export function draftOf(feature: ReturnType<typeof wallStep> & object): WallDraft {
  return {
    curves: feature.curves,
    body: feature.body,
    thickness: feature.thickness,
    side: feature.side,
    direction: feature.direction,
    ...(feature.depth ? { depth: feature.depth } : {}),
  };
}

/** The editor of an existing step. */
export function editWall(host: WallHost, featureId: string): WallEditor {
  const feature = wallStep(host.store.getSnapshot(), featureId);
  if (!feature) throw new Error(`The document has no wall step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<typeof feature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new WallEditor({ store: host.store, sync: host.sync }, { type: feature.type, id: feature.id, name: feature.name, rest, draft: draftOf(feature) });
}
