// What the browser tree gets for the components: how they are drawn (the colours and the band of the active one), activating, naming, deleting and dragging.
// The tree draws and calls back; the decisions (the commands, the questions, the status line) live in use-components.tsx.
import type { Dragged, DropCheck, TreeAssembly } from "./component-model.ts";
import type { TreeRow } from "./tree-model.ts";

export interface ComponentsNodeProps {
  /** Null for a document with one component: the tree then looks like the tree of a single part. */
  assembly: TreeAssembly | null;
  /** `place`: where it is worked on from then on, the ids of the occurrences on the way. */
  onActivate: (componentId: string, place?: string) => void;
  /** The component row whose name is typed in the row. */
  renamingRowId: string | null;
  nameIssue: (row: TreeRow, draft: string) => string | null;
  onRename: (row: TreeRow, draft: string, focusBack: boolean) => Promise<boolean>;
  onStartRename: (row: TreeRow) => void;
  onCancelRename: (focusBack: boolean) => void;
  onAskDelete: (row: TreeRow) => void;
  /** A click on the sign of a part that comes from a file. */
  onOpenLinked: (row: TreeRow) => void;
  /** What a drag that begins on the row takes along, or null: it cannot be dragged. */
  dragOf: (row: TreeRow) => Dragged | null;
  /** What dropping on a component would do, in words. */
  checkDrop: (what: Dragged, componentId: string) => DropCheck;
  /** The name of what is dragged, for the chip at the pointer while it is over no component. */
  dragName: (what: Dragged) => string;
  onDrop: (what: Dragged, componentId: string) => void;
}
