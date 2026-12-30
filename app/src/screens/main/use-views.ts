// The saved camera views in the main window, in one place: gives the viewport's camera to the commands, wires the digit keys, and
// builds what the node "Ansichten" of the browser tree needs, plus the status line they share.
import { useEffect } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { Viewport } from "../../viewport/index.ts";
import { cameraServiceOf } from "./camera-bridge.ts";
import type { Failure } from "./report.tsx";
import { useNamedViews } from "./use-named-views.tsx";
import type { StatusMessage } from "./use-status-line.ts";
import { useStatusLine } from "./use-status-line.ts";
import { useViewActions } from "./use-view-actions.ts";
import { useViewKeys } from "./use-view-keys.ts";
import type { ViewsNodeProps } from "./views-node-props.ts";

export interface ViewsOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  viewport: Viewport | null;
  /** True while a sketch tool is under way (its digits are typed values). Read when a key arrives. */
  sketchToolRunning: () => boolean;
  report: (failure: Failure) => Promise<void>;
}

export interface ViewsState {
  /** The line the status bar shows (null when none). */
  statusMessage: StatusMessage | null;
  /** Puts a line into the status bar (one owner for every action of the window that has something to say there). */
  show: (message: StatusMessage) => void;
  /** Takes a line away before its time, if it is still the one shown. */
  dropStatus: (message: StatusMessage) => void;
  /** The line stays while the user is on it (reading, selecting, "Copy") and runs out its time afterwards. */
  holdStatus: (held: boolean) => void;
  /** The node "Ansichten" of the browser tree. */
  tree: ViewsNodeProps;
}

export function useViews({ model, doc, viewport, sketchToolRunning, report }: ViewsOptions): ViewsState {
  const status = useStatusLine();
  const workspace = model.commands.workspace;

  // The camera of the 3D view is what the commands read and move.
  useEffect(() => {
    if (!viewport) return;
    workspace.provideCamera(cameraServiceOf(viewport));
    return () => workspace.provideCamera(null);
  }, [workspace, viewport]);

  const actions = useViewActions({ model, show: status.show, report });
  useViewKeys({ actions, sketchToolRunning });
  const tree = useNamedViews({ doc, viewport, actions });
  return { statusMessage: status.message, show: status.show, dropStatus: status.drop, holdStatus: status.hold, tree };
}
