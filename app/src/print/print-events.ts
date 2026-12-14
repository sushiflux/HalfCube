// The window event of "3D drucken": the button in the tab row, its arrow menu, the File menu entry and the command print.open all send it; the
// print host of the main window (PrintHost.tsx) answers. One shape with the other dialogs that open through a window event (commands/dialog-request.ts).
import { branding } from "../branding.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "../commands/dialog-request.ts";
import type { SlicerId } from "./print-types.ts";

export const PRINT_EVENT = `${branding.slug}:print`;

/**
 * What the host is asked to do:
 * - quick: the click on the button: send with what is remembered; the first time ask for the slicer.
 * - dialog: "Körper und Qualität…" (and the File menu entry): the short dialog with the bodies and the mesh quality.
 * - open: open in this program (an entry of the arrow menu) and remember it.
 * - pick: "Anderes Programm wählen…": the system's file dialog, then send.
 * - settings: the settings page "Drucken".
 */
export type PrintAction = { action: "quick" } | { action: "dialog" } | { action: "open"; slicer: SlicerId } | { action: "pick" } | { action: "settings" };

export type PrintRequest = DialogRequest & PrintAction;

export function requestPrintDialog(action: PrintAction): DialogAnswer {
  return askForDialog<PrintRequest>(PRINT_EVENT, { handled: false, ...action });
}
