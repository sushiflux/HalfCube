// The asking for the small window "Neue Komponente": the tool of the toolbar (and with it the command search and the repeat key) sends the event, the main
// window opens it (use-components.tsx). The same shape as the other dialogs' openings (commands/dialog-request.ts).
import { branding } from "../../branding.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "../../commands/dialog-request.ts";

/** The main window listens for this event and opens the window "Neue Komponente". */
export const OPEN_NEW_COMPONENT_EVENT = `${branding.slug}:open-new-component`;

/** Asks the main window for the window "Neue Komponente", for one in the active component. ok: false says why none opened. */
export const requestNewComponentWindow = (): DialogAnswer => askForDialog<DialogRequest>(OPEN_NEW_COMPONENT_EVENT, { handled: false });
