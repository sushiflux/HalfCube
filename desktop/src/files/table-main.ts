// Puts the table files (CSV) together for the Electron main process: the real file system and the native dialogs behind the table service, and the IPC. main.ts only
// calls installTables().
import { BrowserWindow, dialog, webContents } from "electron";
import { MAX_TABLE_BYTES, TABLE_FILE_EXTENSION } from "../../../app/src/files/table-file-types.ts";
import type { Frame } from "./files-ipc.ts";
import { nodeFs, nodeSystem } from "./node-ports.ts";
import { installTableIpc, TableFileService, type TableDialogPort } from "./table-ipc.ts";

/** The window that belongs to a web contents id, so the dialog is modal to it. */
function parentWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  return (contents && BrowserWindow.fromWebContents(contents)) ?? undefined;
}

/** The native dialogs, filtered to CSV files; the texts come from the page (the main process has no translations). */
export const electronTableDialogs: TableDialogPort = {
  async open(ownerId, { labels, defaultDir }) {
    const options: Electron.OpenDialogOptions = {
      title: labels?.title,
      defaultPath: defaultDir,
      properties: ["openFile"],
      filters: [{ name: labels?.filterName ?? "CSV", extensions: [TABLE_FILE_EXTENSION.slice(1), "txt"] }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
  async save(ownerId, { labels, defaultPath }) {
    const options: Electron.SaveDialogOptions = {
      title: labels?.title,
      defaultPath,
      filters: [{ name: labels?.filterName ?? "CSV", extensions: [TABLE_FILE_EXTENSION.slice(1)] }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  },
};

export function installTables(opts: { isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): TableFileService {
  const service = new TableFileService({ fs: nodeFs, system: nodeSystem, dialogs: electronTableDialogs, maxBytes: MAX_TABLE_BYTES, log: opts.log });
  installTableIpc({ service, isTrustedFrame: opts.isTrustedFrame, log: opts.log });
  return service;
}
