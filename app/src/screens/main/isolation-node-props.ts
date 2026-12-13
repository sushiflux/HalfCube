// What the browser tree gets for isolating (roadmap 3.7, E152): what is isolated, which rows are shown pale, the isolate button of a row and the bar's end button.
// The tree draws it and calls back; the decisions (the commands, the status line, the failure dialog) live in use-isolation.ts.
import type { IsolationTarget } from "../../commands/workspace.ts";
import type { TreeRow } from "./tree-model.ts";

export interface IsolationNodeProps {
  /** What is isolated now (null: nothing). */
  target: IsolationTarget | null;
  /** Its name for the bar ("Deckel"), null while nothing is isolated. */
  label: string | null;
  /** There is a 3D view to isolate in; without it the buttons are not offered. */
  available: boolean;
  /** The row is shown pale (it is hidden by the isolation). Its eye keeps showing the document's state. */
  isPale: (row: TreeRow) => boolean;
  /** What the row can be isolated as (a body, a sketch or a component), or null: the row has no isolate button. */
  targetOf: (row: TreeRow) => IsolationTarget | null;
  /** The button of a row: isolates it, or ends the isolation when that row is the isolated one. */
  onToggle: (row: TreeRow) => void;
  /** "Beenden" in the bar. */
  onEnd: () => void;
}
