// The extrude command of a model as a React hook: the command object and its state.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { CommandWorkspace } from "../../commands/workspace.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { ExtrudeCommand, type CommittedStep, type ExtrudeState } from "./extrude-command.ts";

/** The extrude command of this model and its state; while it runs it holds the model preview in the command workspace. */
export function useExtrudeCommand(
  model: HalfCubeModel,
  workspace: CommandWorkspace,
  decimalComma: boolean,
  onCommitted: (step: CommittedStep) => void,
): { command: ExtrudeCommand; state: ExtrudeState } {
  // The names a formula in the distance field may use: the document's, with this step's own distance as the value being edited.
  // The same for the fields beyond the distance (taper, second side, offset): each one's own slot is the value being edited.
  const scope = useCallback(
    (featureId: string | null, field: string = "distance") => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])),
    [model],
  );
  const command = useMemo(() => new ExtrudeCommand(model, { decimalComma: false, settings: () => model.document.getSnapshot().settings, scope }, workspace), [model, workspace, scope]);
  useEffect(() => {
    command.configure({ decimalComma, onCommitted, settings: () => model.document.getSnapshot().settings, scope });
  }, [command, model, decimalComma, onCommitted, scope]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  return { command, state };
}
