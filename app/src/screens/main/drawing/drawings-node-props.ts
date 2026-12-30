// What the node "Zeichnungen" of the browser tree shows and does (use-drawing-workspace.ts makes it, DrawingsNode.tsx draws it).
import type { SheetScene } from "../../../drawing/types.ts";
import type { Drawing } from "../../../document/types.ts";

export interface DrawingsNodeProps {
  drawings: readonly Drawing[];
  expanded: boolean;
  /** The drawings whose views are folded away. */
  folded: ReadonlySet<string>;
  /** The drawing shown in the drawing workspace; null outside it. */
  current: string | null;
  /** The sheet whose views the row of its drawing lists. Absent: its first one. */
  sheet?: string | undefined;
  /** That sheet as it is drawn, for the names it gives its views. Absent: it is not drawn. */
  scene?: SheetScene | null | undefined;
  renaming: string | null;
  /** The menu of a drawing, or with `view` that of one of its views. */
  menu: { id: string; view?: string | undefined; x: number; y: number } | null;
  /** Why renaming and deleting are locked here, or null. */
  locked: string | null;
  onToggle: () => void;
  onToggleDrawing: (id: string) => void;
  /** A new drawing of the part that is worked on. */
  onAdd: () => void;
  /** `view`: the view whose row was used, to choose it on the sheet. */
  onOpen: (id: string, view?: string) => void;
  onStartRename: (id: string) => void;
  onRename: (id: string, name: string, focusRow: boolean) => void;
  onCancelRename: (id: string, focusRow: boolean) => void;
  onAskDelete: (id: string) => void;
  /** The eye of a view: takes it off its sheet (its dimensions are kept) or puts it back. */
  onToggleView: (drawing: string, view: string) => void;
  /** Deletes a view with its dimensions, in one undo step. */
  onRemoveView: (drawing: string, view: string) => void;
  /** The view chosen on the sheet, and choosing one by its row. */
  selectedView?: string | null | undefined;
  onOpenMenu: (id: string, x: number, y: number, view?: string) => void;
  onCloseMenu: () => void;
}
