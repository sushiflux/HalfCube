// Window events the material tools use to ask the main window for a dialog that another part of the program owns. Each event carries a request object:
// the window that opens the dialog sets handled (or refused, with the reason), so the sender knows whether anything listens. The same shape as the
// parameter dialog's opening (commands/builtin-parameters.ts). The export dialog's event is defined only here: the File menu, the command export.open and the
// bill of materials all send it.
import { branding } from "../branding.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "../commands/dialog-request.ts";
import type { ExportFormatId } from "../files/export-types.ts";
import type { ImportSource } from "../files/flow.ts";

/** The main window listens for this event and opens the export dialog. */
export const OPEN_EXPORT_EVENT = `${branding.slug}:open-export`;

/** What travels with OPEN_EXPORT_EVENT: what to preselect, and the answer of the window (handled when it opened the dialog, refused when it cannot, with why). */
export interface OpenExportRequest extends DialogRequest {
  /** The format the dialog starts with; absent: the first one. */
  format?: ExportFormatId;
  /** The ids of the bodies the dialog starts with chosen; absent: all of them. */
  bodies?: readonly string[];
}

/** Asks the main window to open the export dialog. ok: false says why none opened (no window listens, or a dialog or a function holds the preview). */
export function requestExportDialog(options: { format?: ExportFormatId; bodies?: readonly string[] } = {}): DialogAnswer {
  return askForDialog<OpenExportRequest>(OPEN_EXPORT_EVENT, { handled: false, ...options });
}

/** The main window listens for this event and opens the import dialog with a file. */
export const OPEN_IMPORT_EVENT = `${branding.slug}:open-import`;

/** What travels with OPEN_IMPORT_EVENT: the file to import, the target the dialog starts with (absent: the open document, or a new one when it is empty), and the answer of the window. */
export interface OpenImportRequest extends DialogRequest {
  source: ImportSource;
  target?: "new" | "insert";
  /** The question about unsaved changes was asked already (Open does that before the file dialog). */
  confirmed?: boolean;
}

/** Asks the main window to open the import dialog for a file. ok: false says why none opened (no window listens, or a dialog or a function holds the preview). */
export function requestImportDialog(request: { source: ImportSource; target?: "new" | "insert"; confirmed?: boolean }): DialogAnswer {
  return askForDialog<OpenImportRequest>(OPEN_IMPORT_EVENT, { handled: false, ...request });
}

/** The bill of materials dialog is asked for (the tool of the toolbar sends this). */
export const OPEN_BOM_EVENT = `${branding.slug}:open-bom`;

/** What travels with OPEN_BOM_EVENT: the window sets handled when it opened the dialog, or refused (and why) when it cannot. */
export type OpenBomRequest = DialogRequest;

/** Asks the main window to open the bill of materials. ok: false says why none opened (no window listens, or a dialog or a function holds the preview). */
export function requestBomDialog(): DialogAnswer {
  return askForDialog<OpenBomRequest>(OPEN_BOM_EVENT, { handled: false });
}
