// Puts the export function together for the Electron main process: the real file system and the native save dialog behind the
// export service, and the IPC. main.ts only calls installExport().
import { BrowserWindow, dialog, webContents } from "electron";
import { EXPORT_FORMATS, MAX_EXPORT_BYTES } from "../../../app/src/files/export-types.ts";
import { installExportIpc, ExportService, type ExportDialogPort } from "./export-ipc.ts";
import type { Frame } from "./files-ipc.ts";
import { nodeFs, nodeSystem } from "./node-ports.ts";

/** The window that belongs to a web contents id, so the dialog is modal to it. */
function parentWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  return (contents && BrowserWindow.fromWebContents(contents)) ?? undefined;
}

/** The native save dialog, filtered to the one extension of the format, and the one for a folder; the texts come from the page (the main process has no translations). */
export const electronExportDialogs: ExportDialogPort = {
  async save(ownerId, { format, labels, defaultPath }) {
    const options: Electron.SaveDialogOptions = {
      title: labels?.title,
      defaultPath,
      filters: [{ name: labels?.filterName ?? format.toUpperCase(), extensions: [EXPORT_FORMATS[format].extension.slice(1)] }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  },
  async folder(ownerId, { labels, defaultPath }) {
    const options: Electron.OpenDialogOptions = { title: labels?.title, defaultPath, properties: ["openDirectory", "createDirectory"] };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
};

export function installExport(opts: { isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): ExportService {
  const service = new ExportService({ fs: nodeFs, system: nodeSystem, dialogs: electronExportDialogs, log: opts.log });
  installExportIpc({ service, isTrustedFrame: opts.isTrustedFrame, maxBytes: MAX_EXPORT_BYTES, log: opts.log });
  return service;
}
