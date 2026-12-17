// How a step that inserts a mesh is started and reopened. The functions take what they need from the model as a host, so no model class holds rules of
// this step.
import type { Body, MeshImportFeature } from "../../document/types.ts";
import type { DocumentStore } from "../../document/store.ts";
import { bodyOf, newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import type { ModelMeshes } from "../../model/meshes.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { MeshImportEditor } from "./editor.ts";
import { meshImportStep, type MeshDraft } from "./feature.ts";

export interface MeshImportHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  meshes: ModelMeshes;
  /** The default names of a new step and its body, translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** What the step needs from a model; null when the model has no engine side (a stand-in). */
export function hostOf(model: HalfCubeModel, names: MeshImportHost["names"]): MeshImportHost | null {
  if (!model.meshes) return null;
  const host = editorHostOf(model, "a mesh step");
  return { store: host.store, sync: host.sync, meshes: model.meshes, names };
}

export function startMeshImport(host: MeshImportHost, draft: MeshDraft): MeshImportEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  const body: Body = { id: host.store.newId("b"), name: host.names.body(nextBodyNumber(doc)), createdBy: id, visible: true };
  return new MeshImportEditor(host, { id, name: host.names.step(nextNumber(doc, "meshImport")), body, rest: newStepBase(host.store), draft });
}

export const draftOf = (feature: MeshImportFeature): MeshDraft => ({ checksum: feature.checksum, format: feature.format, unit: feature.unit, placement: feature.placement });

export function editMeshImport(host: MeshImportHost, featureId: string): MeshImportEditor {
  const doc = host.store.getSnapshot();
  const feature = meshImportStep(doc, featureId);
  const body = feature && bodyOf(doc, feature.body);
  if (!feature || !body) throw new Error(`The document has no mesh step "${featureId}".`);
  const rest: StepBase<MeshImportFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new MeshImportEditor(host, { id: feature.id, name: feature.name, body, rest, draft: draftOf(feature) });
}
