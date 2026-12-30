// The change between the design, the animation, the render and the drawing workspace in the main window: why it cannot be changed now, what closes on the way,
// where the window was, and the address that keeps the workspace across a reload. What a workspace allows is workspace-lock.ts; the
// state itself lives in the command workspace, never in the document.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CommandWorkspace } from "../../commands/workspace.ts";
import { ROOT_COMPONENT } from "../../document/components.ts";
import type { DocumentStore } from "../../document/store.ts";
import { useT } from "../../i18n/runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { patchUrl, readUrlState } from "./url-state.ts";
import type { Workspace } from "./workspace-lock.ts";

export interface WorkspaceSwitchOptions {
  workspace: CommandWorkspace;
  store: DocumentStore;
  mode: Workspace;
  /** A sketch is open: it has to be finished first. */
  sketchOpen: boolean;
  /** A command or a dialog is running, or a plane is being chosen: it has to be confirmed or cancelled first. */
  commandRunning: boolean;
  /** Finishes what has to end before the workspace is left (an open sketch on a sheet), then goes on; at once when there is nothing. */
  finishFirst: (then: () => void) => void;
  /** Closes what the workspace that is entered has no place for (a measurement, the bar of a connection, in the animation the exploded view too). */
  onEnter: (mode: Exclude<Workspace, "design">) => void;
  /** Lets go of what was chosen in the workspace that is left. */
  onLeave: (mode: Exclude<Workspace, "design">) => void;
}

export interface WorkspaceSwitch {
  /** Why the workspace cannot be changed now, or null. */
  blocked: string | null;
  change: (mode: Workspace) => void;
}

export function useWorkspaceSwitch({ workspace, store, mode, sketchOpen, commandRunning, finishFirst, onEnter, onLeave }: WorkspaceSwitchOptions): WorkspaceSwitch {
  const t = useT();
  // A reload stays in the workspace it was in (the address remembers it); opening a document always starts in the design workspace.
  const [fromUrl] = useState(() => readUrlState().workspace);
  useLayoutEffect(() => {
    if (fromUrl !== undefined && lockedReason("workspace", fromUrl) === undefined) workspace.setMode(fromUrl);
  }, [fromUrl, workspace]);
  useEffect(() => patchUrl({ workspace: mode === "design" ? null : mode }), [mode]);
  // The part that was active in the design workspace: the others show the whole assembly, and going back returns there.
  const designPlace = useRef<{ document: string; component: string; place: string } | null>(null);

  const blocked = mode === "animation" ? null : sketchOpen ? t("main.workspace.lockedSketch") : commandRunning ? t("main.workspace.lockedCommand") : null;

  const change = (next: Workspace): void => {
    if (next !== mode && blocked === null) finishFirst(() => changeNow(next));
  };
  const changeNow = (next: Workspace): void => {
    if (next === "design") {
      if (mode !== "design") onLeave(mode);
      workspace.setMode("design");
      const back = designPlace.current;
      designPlace.current = null;
      if (back && back.document === store.getSnapshot().documentId) store.activateComponent(back.component, back.place);
      return;
    }
    // A gesture or a command that is still being carried out: nothing closes, the next click works.
    if (workspace.claimBlock !== null) return;
    if (mode !== "design") onLeave(mode);
    onEnter(next);
    if (mode === "design") {
      const component = store.activeComponent;
      designPlace.current = component === ROOT_COMPONENT ? null : { document: store.getSnapshot().documentId, component, place: store.activePlace };
      if (designPlace.current) store.activateComponent(ROOT_COMPONENT);
    }
    workspace.setMode(next);
  };

  return { blocked, change };
}
