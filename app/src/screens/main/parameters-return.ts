// The way back from a jump of the parameter dialog (roadmap 2.3, Konzept E148): a click on a dimension or a field in the panel "Wird benutzt von" closes the dialog and
// shows that place in the window; this small store keeps the row the user came from, so the button "Zurück zu „Parameter ändern“" (ParametersBack.tsx) can open the
// dialog again with the same row chosen. It lives outside the components (like the command search's store), so the dialog's host sets it and the view area shows it.
import type { UsePlace } from "../../document/expression-bindings.ts";
import { createBackStore, type BackStore } from "./view-back.ts";

/** A place of the model the window can show: the sketch of a dimension (and the dimension in it) or the step of a field. */
export type ShowPlace = Exclude<UsePlace, { kind: "parameter" }>;

/** The window showed the place, or says why it could not (in the UI language, for the message line of the dialog). */
export type ShowResult = { ok: true } | { ok: false; reason: string };

/** The row the user came from: its key in the table and the name the button shows ("Breite", "Skizze1 › d1"). */
export interface ParametersJump {
  rowKey: string;
  label: string;
}

export type ParametersBackStore = BackStore<ParametersJump>;

export const createParametersBack = (): ParametersBackStore => createBackStore<ParametersJump>();
