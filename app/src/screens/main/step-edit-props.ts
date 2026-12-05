// What the timeline and the browser tree get from the window for editing steps: the rollback marker, the menu, the name typed in a row, the
// delete question, and the words for a step that is switched off or behind the marker. The decisions (commands, status line, failure dialogs,
// the question) live in use-timeline-edit.tsx; the components draw and call back.
import type { StepLook } from "./timeline-edit-model.ts";
import type { TreeRow } from "./tree-model.ts";

type At = { x: number; y: number };

export interface TimelineEditProps {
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
