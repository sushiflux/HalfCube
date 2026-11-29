// What the node "Ansichten" of the browser tree gets from the window: the saved views, what is open on one of them and the actions.
// The tree draws it and calls back; the decisions (commands, status line, failure dialogs, the delete question) live in
// use-named-views.tsx.
import type { NamedView } from "../../document/types.ts";
import type { ViewKey } from "../../document/views.ts";
import type { ActionOutcome } from "./use-view-actions.ts";
import type { ViewOp } from "./url-state.ts";

/** An edit that is open on one view: the inline rename or the key picker (the delete question is a dialog, not part of the tree). */
export interface ViewOpen {
  id: string;
  kind: Exclude<ViewOp, "delete">;
}

/** The context menu of one view, at a point of the window. */
export interface ViewMenuState {
  id: string;
  x: number;
  y: number;
}

export interface ViewsNodeProps {
  views: readonly NamedView[];
  expanded: boolean;
  onToggle: () => void;
  /** There is a 3D view to take the camera from and to move; without it saving and jumping are disabled. */
  hasCamera: boolean;
  /** Ids of the views the camera stands on. */
  current: ReadonlySet<string>;
  open: ViewOpen | null;
  menu: ViewMenuState | null;
  /** A key of the strip was clicked: a free key saves the camera there, a used one jumps (with Ctrl it updates that view). */
  onKeyCap: (key: ViewKey, ctrl: boolean) => void;
  /** The plus on the node: adds a view without a key and opens its name for typing. */
  onAdd: () => void;
  onJump: (id: string) => void;
  onStartRename: (id: string) => void;
  /** Commits a typed name; with focusRow the focus goes back to the row. "busy" leaves the field open so the user can try again. */
  onRename: (id: string, name: string, focusRow: boolean) => Promise<ActionOutcome>;
  /** Closes the open rename or picker; `focusRow` gives the focus back to the row. */
  onCloseOpen: (focusRow: boolean) => void;
  onUpdate: (id: string) => void;
  onStartKeyPicker: (id: string) => void;
  onAssignKey: (id: string, key: ViewKey | null) => void;
  onAskDelete: (id: string) => void;
  onOpenMenu: (id: string, x: number, y: number) => void;
  onCloseMenu: () => void;
}
