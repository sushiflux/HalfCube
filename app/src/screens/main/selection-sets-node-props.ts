// What the folder "Auswahlsätze" of the browser tree gets from the window: the sets of the document with what the window knows about each (how many of its things
// are gone, whether it is the selection now), what is open on a set and the actions. The tree draws it and calls back; the decisions (commands, status line, failure
// dialogs, the questions before replacing and deleting) live in use-selection-sets.tsx.
import type { SelectionSet } from "../../document/types.ts";
import type { ActionOutcome } from "./use-view-actions.ts";

/** What the window knows about one set besides what the document stores. */
export interface SetInfo {
  /** How many of its things are gone (they stay in the set and are shown as missing). */
  missing: number;
  /** The set is exactly what is selected in the 3D view now (its row is marked). */
  selected: boolean;
}

/** An edit that is open: the name field of a set that is about to be made, or the inline rename of one. */
export type SetOpen = { kind: "new"; name: string } | { kind: "rename"; id: string };

/** The context menu of one set, at a point of the window. */
export interface SetMenuState {
  id: string;
  x: number;
  y: number;
}

export interface SelectionSetsNodeProps {
  sets: readonly SelectionSet[];
  info: ReadonlyMap<string, SetInfo>;
  expanded: boolean;
  onToggle: () => void;
  /** Why the plus cannot make a set now (nothing that a set can hold is selected), or null: it can. */
  addReason: string | null;
  /** Why "Ersetzen" cannot run now (nothing selected), or null: it can. */
  replaceReason: string | null;
  /** Why a set cannot be deleted now (the animation workspace), or null or absent: it can. */
  deleteReason?: string | null | undefined;
  open: SetOpen | null;
  menu: SetMenuState | null;
  /** The plus on the node: takes the things selected now and opens the name field of the new set. */
  onAdd: () => void;
  /** A click on a set: selects what it names in the 3D view. */
  onSelect: (id: string) => void;
  onStartRename: (id: string) => void;
  /** Commits the typed name of a new set; "busy" leaves the field open so the user can try again. */
  onCommitNew: (name: string, focusRow: boolean) => Promise<ActionOutcome>;
  /** Commits a typed name of a set; with focusRow the focus goes back to the row. */
  onRename: (id: string, name: string, focusRow: boolean) => Promise<ActionOutcome>;
  /** Closes the open field; `focusRow` gives the focus back to the row. */
  onCloseOpen: (focusRow: boolean) => void;
  /** Asks, then puts the things selected now into the set. */
  onAskReplace: (id: string) => void;
  /** Asks, then deletes the set (the things stay in the model). */
  onAskDelete: (id: string) => void;
  onIsolate: (id: string) => void;
  /** Hides the bodies the set holds as a whole; false when it holds none (the menu entry is disabled). */
  canHide: (id: string) => boolean;
  onHide: (id: string) => void;
  onOpenMenu: (id: string, x: number, y: number) => void;
  onCloseMenu: () => void;
}
