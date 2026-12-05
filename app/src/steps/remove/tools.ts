// The two tools next to "Entfernen" that are no step kind of their own, "Löschen" and "Alle berechnen", as the toolbar tools see them: the
// remove kind's command in the window's list also carries these two actions, because only a step UI module has the window's selection, the question
// dialog and the status line. The tools (screens/main/toolbar/delete.ts) find it by its type and this guard, like the construction tools find theirs.
import type { StepCommandUi } from "../ui-types.ts";

export interface RemoveStepUi extends StepCommandUi {
  /** "Löschen": asks, then deletes the creating steps of the bodies that are selected in the view (or offers "Entfernen"). */
  deleteSelected: () => void;
  /** Why "Löschen" cannot start now (the engine is not ready, the document has no body); null: it can. A missing selection is said when it is pressed. */
  readonly deleteUnavailable: string | null;
  /** "Alle berechnen": rebuilds every step without the engine's cache; the progress and the result stand in the status line. */
  recomputeAll: () => void;
  /** Why "Alle berechnen" cannot start now (the engine is not ready, the document has no step); null: it can. */
  readonly recomputeUnavailable: string | null;
}

/** Whether a step command is the one of the remove kind with the two tools (the toolbar tools find it in the window's list by its type). */
export const isRemoveStepUi = (command: StepCommandUi | undefined): command is RemoveStepUi => typeof (command as Partial<RemoveStepUi> | undefined)?.deleteSelected === "function";
