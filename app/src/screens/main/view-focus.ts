// Gives the focus back to the row of a saved view in the browser tree once the control that had it (a rename field, a picker, a
// menu) is gone, so the keyboard carries on where it was.
import { viewRowId } from "./tree-model.ts";
import { focusLater } from "../../ui/focus-later.ts";

export function focusViewRow(id: string): void {
  focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(viewRowId(id))}"]`));
}
