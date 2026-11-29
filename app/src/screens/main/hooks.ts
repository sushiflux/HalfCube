// React views on the model layer: each hook is one useSyncExternalStore over a store the model layer exposes.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { CommandWorkspace, WorkspaceState } from "../../commands/workspace.ts";
import type { HalfCubeDocument, SketchFeature } from "../../document/types.ts";
import type { ModelView, HalfCubeModel, SketchEditor, SketchView } from "../../model/index.ts";
import { ExtrudeCommand, type CommittedStep, type ExtrudeState } from "./extrude-command.ts";
import { ProfileCatalogue, type CatalogueEntry } from "./profile-catalogue.ts";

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
 * edit), and so is a sketch without any line or circle. Asked again when the engine becomes ready.
 */
export function useProfileCatalogue(model: HalfCubeModel, doc: HalfCubeDocument, openSketchId: string | null, engineReady: boolean): readonly CatalogueEntry[] {
  const catalogue = useMemo(() => new ProfileCatalogue((feature) => model.sketchProfiles(feature)), [model]);
  useEffect(() => {
    const finished = doc.timeline.filter(
      (f): f is SketchFeature => f.type === "sketch" && f.id !== openSketchId && f.sketch.lines.length + f.sketch.circles.length > 0,
    );
    catalogue.sync(finished, engineReady);
  }, [catalogue, doc, openSketchId, engineReady]);
  return useSyncExternalStore(catalogue.subscribe, catalogue.getSnapshot);
}

/** The extrude command of this model and its state; while it runs it holds the model preview in the command workspace. */
export function useExtrudeCommand(
  model: HalfCubeModel,
  workspace: CommandWorkspace,
  decimalComma: boolean,
  onCommitted: (step: CommittedStep) => void,
): { command: ExtrudeCommand; state: ExtrudeState } {
  const command = useMemo(() => new ExtrudeCommand(model, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace), [model, workspace]);
  useEffect(() => {
    command.configure({ decimalComma, onCommitted, settings: () => model.document.getSnapshot().settings });
  }, [command, model, decimalComma, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  return { command, state };
}
