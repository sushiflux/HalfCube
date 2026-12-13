// The command that opens the list of broken references (roadmap 3.2, Konzept E150): steps whose stored face, edge, corner, profile or body is gone or ambiguous. The status
// bar button, the way back over the view and scripts (the AI interface) open it the same way, through a window event the main window answers (commands/dialog-request.ts). The list only reads the model: choosing
// again is the "Neu wählen" of the step itself (an undo step of its own), never done here.
import { branding } from "../branding.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "./dialog-request.ts";
import { object } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";

/** The main window listens for this and opens the list (the status bar button, the way back and the command brokenReferences.open send it). */
export const OPEN_BROKEN_REFERENCES_EVENT = `${branding.slug}:open-broken-references`;

/** What travels with the event: the window sets handled when it opened the list, or refused when it cannot (and says why). */
export interface OpenBrokenReferencesRequest extends DialogRequest {
  /** The step whose row to choose when the list opens (the way back from "Zeigen" or "Neu wählen"). */
  select?: string;
  /** Where that row stood in the list: when the step is repaired by now, the row that stands at its place is chosen. */
  index?: number;
}

/** Asks the main window to open the list. ok: false says why none opened (no window listens, or a dialog or a function holds the preview). */
export function requestBrokenReferencesDialog(select?: { step: string; index: number }): DialogAnswer {
  return askForDialog<OpenBrokenReferencesRequest>(OPEN_BROKEN_REFERENCES_EVENT, { handled: false, ...(select ? { select: select.step, index: select.index } : {}) });
}

export function defineBrokenReferenceCommands(registry: CommandRegistry): void {
  registry.define({
    id: "brokenReferences.open",
    title: "commands.brokenReferences.open",
    params: object({}),
    undo: "none",
    // Opening a list changes nothing in the document, so it works while a gesture or another dialog holds the preview.
    duringDialog: "run",
    duringGesture: "run",
    run: () => {
      const r = requestBrokenReferencesDialog();
      if (!r.ok) fail("unavailable", `The list of broken references cannot be opened: ${r.reason}`, { reason: "no_window" });
      return {};
    },
  });
}
