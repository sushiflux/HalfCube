// React views on the model layer: each hook is one useSyncExternalStore over a store the model layer exposes.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { CommandWorkspace, WorkspaceState } from "../../commands/workspace.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { ModelView, HalfCubeModel, SketchEditor, SketchView } from "../../model/index.ts";
import { ProfileCatalogue, followFinishedSketches, type CatalogueEntry } from "./profile-catalogue.ts";

export function useDocument(model: HalfCubeModel): HalfCubeDocument {
  return useSyncExternalStore(model.document.subscribe, model.document.getSnapshot);
}

export function useModelView(model: HalfCubeModel): ModelView {
  return useSyncExternalStore(model.subscribeModel, model.getModelView);
}

/** The sketch editor the command workspace has open (opened by the UI, a command or a test), or null. */
export function useOpenSketch(workspace: CommandWorkspace): SketchEditor | null {
  const read = useCallback(() => workspace.sketch, [workspace]);
  return useSyncExternalStore(workspace.subscribe, read);
}

/** Undo, redo, the open sketch and the open dialog as the commands see them. */
export function useWorkspaceState(workspace: CommandWorkspace): WorkspaceState {
  return useSyncExternalStore(workspace.subscribe, workspace.getState);
}

/** The view of the open sketch, or null while no sketch is open. */
export function useSketchView(editor: SketchEditor | null): SketchView | null {
  const subscribe = useCallback((listener: () => void) => (editor ? editor.subscribe(listener) : () => undefined), [editor]);
  const read = useCallback(() => (editor ? editor.getView() : null), [editor]);
  return useSyncExternalStore(subscribe, read);
}

/**
 * The closed areas of the finished sketches (see profile-catalogue.ts). The open sketch is left out (its data changes with every
 * edit), and so is a sketch without any line or circle. Asked again when the engine becomes ready, and for a sketch on a body face
 * when its frame or projected edges in the shown model change (while a sketch is open, a later face sketch keeps the plane of the shown
 * model: nothing is rebuilt then, see ModelSync.planeSteps). While `saving`, no further sketch is asked, so the save has the engine to itself.
 */
export function useProfileCatalogue(model: HalfCubeModel, doc: HalfCubeDocument, openSketchId: string | null, engineReady: boolean, saving: boolean): readonly CatalogueEntry[] {
  const catalogue = useMemo(() => new ProfileCatalogue((feature) => model.sketchProfiles(feature)), [model]);
  const modelView = useModelView(model);
  useEffect(() => {
    followFinishedSketches(catalogue, doc, openSketchId, engineReady, (id) => model.sketchPlane(id));
  }, [catalogue, doc, openSketchId, engineReady, model, modelView]);
  useEffect(() => catalogue.setPaused(saving), [catalogue, saving]);
  return useSyncExternalStore(catalogue.subscribe, catalogue.getSnapshot);
}
