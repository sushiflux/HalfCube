// The contract for saving a PDF between the desktop main process (desktop/src/files/pdf-ipc.ts) and the page: the page writes the file (app/src/drawing/pdf/) and
// hands over its bytes; the system's own save dialog picks the target. Like the export, the page never names a path: it hands over bytes and at most a file name to
// suggest, and gets the name and path of the saved file back to show.
import { branding } from "../branding.ts";
import type { ExportSaveResult } from "./export-types.ts";
import type { DialogLabels } from "./types.ts";

export const IPC_PDF_SAVE = `${branding.slug}:pdf-save`;

export const IPC_PDF_SHOW = `${branding.slug}:pdf-show`;

/** What of the PDF saved last can be opened: the file itself, or its folder with the file marked. */
export type PdfShowTarget = "file" | "folder";
export type PdfShowResult = { ok: true } | { ok: false; message: string };

/** The one extension, with the dot (lower case). */
export const PDF_FILE_EXTENSION = ".pdf";

/** The largest PDF the program saves (96 MiB, as for a picture; a sheet is a few kilobytes, one with a large logo a few megabytes). */
export const MAX_PDF_BYTES = 96 * 1024 * 1024;

export interface PdfSaveRequest {
  bytes: Uint8Array;
  /** A file name (no folder) the dialog starts with; the extension .pdf is added when it is missing. */
  suggestedName?: string;
  labels?: DialogLabels;
}

/** The answer of a save is that of the export: saved (name and path to show), cancelled, or an error with its HC-EXPORT code. */
export type PdfSaveResult = ExportSaveResult;

/** The PDF call of the desktop bridge. */
export interface PdfFileBridge {
  save(request: PdfSaveRequest): Promise<PdfSaveResult>;
  /** Opens the PDF this window saved last, or shows it in its folder. */
  show(target: PdfShowTarget): Promise<PdfShowResult>;
}
