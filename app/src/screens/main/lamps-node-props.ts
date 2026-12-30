// What the node "Leuchten" of the browser tree gets from the window: the lamps of the document, what is open on one of them and the actions. The tree draws it and
// calls back; the decisions live in render/lights/use-lamps-node.ts.
import type { LampKind } from "../../document/lights.ts";

export interface LampNodeEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: LampKind;
  /** Its own switch; `quiet`: its group is off, so it is dark all the same. */
  readonly on: boolean;
  readonly quiet: boolean;
  /** What it has lost, in words. */
  readonly missing: string | null;
  /** Why it cannot be changed: it belongs to a part from a file. */
  readonly locked: string | null;
}

export interface LampsNodeProps {
  lamps: readonly LampNodeEntry[];
  expanded: boolean;
  onToggle: () => void;
  /** The one lamp that is chosen in the list of lights. */
  current: string | null;
  renaming: string | null;
  menu: { readonly id: string; readonly x: number; readonly y: number } | null;
  /** A click: in the render workspace the list of lights shows it, elsewhere it only marks the row. */
  onChoose: (id: string) => void;
  /** A double-click: into the render workspace, with this lamp chosen. */
  onOpen: (id: string) => void;
  onSwitch: (id: string, on: boolean) => void;
  onStartRename: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onCancelRename: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenMenu: (id: string, x: number, y: number) => void;
  onCloseMenu: () => void;
}
