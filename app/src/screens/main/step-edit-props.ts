// What the timeline and the browser tree get from the window for editing steps: the rollback marker, the menu, the name typed in a row, the
// delete question, and the words for a step that is switched off or behind the marker. The decisions (commands, status line, failure dialogs,
// the question) live in use-timeline-edit.tsx; the components draw and call back.
import type { TimelineGroup } from "../../document/types.ts";
import type { StepLook } from "./timeline-edit-model.ts";
import type { PlaySpeed } from "./timeline-play-model.ts";
import type { TreeRow } from "./tree-model.ts";

type At = { x: number; y: number };

/** The playback bar at the end of the timeline (use-timeline-play.ts). */
export interface PlayProps {
  /** A run is going on: the marker moves by itself. */
  on: boolean;
  speed: PlaySpeed;
  /** The seconds one step takes at this speed (the tooltip of the tempo button). */
  seconds: number;
  /** Why nothing can be played or moved now (an open sketch, a running step), in words; null: it can. The buttons are off with this as their tooltip. */
  blocked: string | null;
  /** Which buttons do something: the marker is not at the start (first, back) or not at the end (forward, last). */
  canFirst: boolean;
  canBack: boolean;
  canForward: boolean;
  canLast: boolean;
  onFirst: () => void;
  onBack: () => void;
  onForward: () => void;
  onLast: () => void;
  /** Play, or pause while it runs. */
  onToggle: () => void;
  /** The next tempo. */
  onSpeed: () => void;
}

/** What a move of steps would do at a gap, for the insert mark while dragging and for the status line. */
export type MoveCheck =
  | { ok: true; same: boolean }
  /** text: the whole sentence of the refusal; blocker: the step in the way, which blinks once when the drop is refused. */
  | { ok: false; text: string; blocker: string | null };

/** Moving steps by dragging and by Alt + arrow (use-timeline-arrange.ts). */
export interface MoveProps {
  /** Why no move can begin now (the marker is not at the end, a sketch is open, a step runs), in words; null: it can. */
  blocked: string | null;
  /** A drag or a key tried to begin while it is blocked: the reason goes to the status line. */
  onBlocked: () => void;
  /** What putting the block `ids` in front of the step `before` (null: at the end) would do. */
  check: (ids: readonly string[], before: string | null) => MoveCheck;
  /** The status line while the block is dragged over a gap: where releasing would put it, or why not. */
  hover: (ids: readonly string[], before: string | null) => void;
  /** The block was dropped at a gap: in front of `before` (null: at the end). One undo step. */
  onMove: (ids: readonly string[], before: string | null) => void;
  /** Alt + arrow: the block goes to this gap (the key already found it). */
  onKeyMove: (ids: readonly string[], before: string | null) => void;
}

/** Groups of steps (use-timeline-arrange.ts). */
export interface GroupProps {
  groups: readonly TimelineGroup[];
  /** The steps chosen for grouping (Shift + click for a range, Ctrl + click one by one), in timeline order. Empty: none. */
  picked: readonly string[];
  onPick: (ids: readonly string[]) => void;
  /** The ids of the groups that are unfolded (not stored in the document). */
  open: ReadonlySet<string>;
  onToggle: (groupId: string) => void;
  /** Why the steps cannot be made a group now, in words; null: they can. */
  why: (ids: readonly string[]) => string | null;
  /** Ctrl + G or the menu entry: groups the steps (a refusal goes to the status line). */
  onGroup: (ids: readonly string[]) => void;
  onUngroup: (groupId: string) => void;
  onMenu: (groupId: string, at: At) => void;
  /** The group whose name is typed in a field over the timeline (a new group starts with it). */
  renamingId: string | null;
  nameIssue: (groupId: string, draft: string) => string | null;
  onRename: (groupId: string, draft: string, focusBack: boolean) => Promise<boolean>;
  onStartRename: (groupId: string) => void;
  onCancelRename: (focusBack: boolean) => void;
  /** The group has been chosen (a click on its name): F2 and the menu act on it. */
  onSelect?: ((groupId: string | null) => void) | undefined;
}

export interface TimelineEditProps {
  play: PlayProps;
  move: MoveProps;
  grouping: GroupProps;
  /** The step the rollback marker stands before; null: it stands at the end. */
  markerBefore: string | null;
  /**
   * Why the marker cannot be moved now (an open sketch, a running step), in words; null: it can. The marker is then drawn as off, with this as
   * its tooltip, and a drag does not start (the menu's entries are off for the same reason).
   */
  markerBlocked: string | null;
  /** A drag or a key tried to move the marker while it is blocked: the reason goes to the status line. */
  onMarkerBlocked: () => void;
  /** The marker was moved (by dragging, the arrow keys or the menu): before this step, or null for the end. One undo step. */
  onMarker: (before: string | null) => void;
  /** The menu of a step was asked for (right button, menu key, Shift + F10). */
  onMenu: (featureId: string, at: At) => void;
  /** The step whose name is typed in a field over the timeline. */
  renamingId: string | null;
  nameIssue: (featureId: string, draft: string) => string | null;
  onRename: (featureId: string, draft: string, focusBack: boolean) => Promise<boolean>;
  onStartRename: (featureId: string) => void;
  onCancelRename: (focusBack: boolean) => void;
  onAskDelete: (featureId: string) => void;
  /** The words for a step that is switched off or behind the marker ("unterdrückt, weil Skizze1 unterdrückt ist"). */
  lookText: (look: NonNullable<StepLook>) => string;
}

export interface TreeEditProps {
  /** The id of the row whose name is typed in the row. */
  renamingRowId: string | null;
  nameIssue: (row: TreeRow, draft: string) => string | null;
  onRename: (row: TreeRow, draft: string, focusBack: boolean) => Promise<boolean>;
  onStartRename: (row: TreeRow) => void;
  onCancelRename: (focusBack: boolean) => void;
  onAskDelete: (row: TreeRow) => void;
  lookText: (look: NonNullable<StepLook>) => string;
}
