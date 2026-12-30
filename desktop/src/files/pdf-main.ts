// Puts saving a PDF together for the Electron main process: the real file system and the native save dialog behind the PDF service, and the IPC. main.ts only calls
// installPdf().
import { BrowserWindow, dialog, shell, webContents } from "electron";
import { PDF_FILE_EXTENSION } from "../../../app/src/files/pdf-file-types.ts";
import type { Frame } from "./files-ipc.ts";
import { nodeFs, nodeSystem } from "./node-ports.ts";
import { installPdfIpc, PdfFileService, type PdfDialogPort } from "./pdf-ipc.ts";

/** The window that belongs to a web contents id, so the dialog is modal to it. */
function parentWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  return (contents && BrowserWindow.fromWebContents(contents)) ?? undefined;
}

/** The native save dialog, filtered to PDF files; the texts come from the page (the main process has no translations). */
export const electronPdfDialogs: PdfDialogPort = {
  async save(ownerId, { labels, defaultPath }) {
    const options: Electron.SaveDialogOptions = {
      title: labels?.title,
      defaultPath,
      filters: [{ name: labels?.filterName ?? "PDF", extensions: [PDF_FILE_EXTENSION.slice(1)] }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  },
};

export function installPdf(opts: { isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): PdfFileService {
  const service = new PdfFileService({ fs: nodeFs, system: nodeSystem, dialogs: electronPdfDialogs, shell: { openPath: (path) => shell.openPath(path), showItem: (path) => shell.showItemInFolder(path) }, log: opts.log });
  installPdfIpc({ service, isTrustedFrame: opts.isTrustedFrame, log: opts.log });
  return service;
}
