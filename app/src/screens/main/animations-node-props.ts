// What the node "Animationen" of the browser tree gets from the window: the animations of the document, the one that is shown, what is open on one of them and
// the actions. The tree draws it and calls back; the decisions live in animation/use-animations-node.tsx.
import type { Animation } from "../../document/types.ts";

export interface AnimationsNodeProps {
  animations: readonly Animation[];
  /** The animations with a movement whose part, joint or view is gone. */
  lost: ReadonlySet<string>;
  expanded: boolean;
  onToggle: () => void;
  /** The animation the timeline shows; null outside the animation workspace. */
  current: string | null;
  /** The animation whose name is being typed. */
  renaming: string | null;
  menu: { readonly id: string; readonly x: number; readonly y: number } | null;
  onAdd: () => void;
  /** A click: in the animation workspace it is shown. */
  onChoose: (id: string) => void;
  /** A double-click: it is shown in the animation workspace, from wherever one is. */
  onOpen: (id: string) => void;
  onStartRename: (id: string) => void;
  /** Commits a typed name; with focusRow the focus goes back to the row. */
  onRename: (id: string, name: string, focusRow: boolean) => void;
  onCancelRename: (id: string, focusRow: boolean) => void;
  onDuplicate: (id: string) => void;
  onAskDelete: (id: string) => void;
  onOpenMenu: (id: string, x: number, y: number) => void;
  onCloseMenu: () => void;
}
