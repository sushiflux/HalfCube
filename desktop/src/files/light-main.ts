// Puts the opening of pictures that give light (.hdr, .exr) together for the Electron main process: the real file system, the native dialog and the IPC. main.ts only
// calls installLight().
import { BrowserWindow, dialog, webContents } from "electron";
import { LIGHT_FILE_EXTENSIONS, MAX_LIGHT_FILE_BYTES } from "../../../app/src/files/light-file-types.ts";
import type { Frame } from "./files-ipc.ts";
import { installLightIpc, LightFileService, type LightDialogPort } from "./light-ipc.ts";
import { nodeFs } from "./node-ports.ts";

const electronLightDialog: LightDialogPort = async (ownerId, { labels, defaultDir }) => {
  const contents = webContents.fromId(ownerId);
  const parent = contents && BrowserWindow.fromWebContents(contents);
  const extensions = LIGHT_FILE_EXTENSIONS.map((extension) => extension.slice(1));
  const options: Electron.OpenDialogOptions = {
    title: labels?.title,
    defaultPath: defaultDir,
    properties: ["openFile"],
    filters: [{ name: labels?.filterName ?? extensions.join(", ").toUpperCase(), extensions }],
  };
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
};

export function installLight({ isTrustedFrame, log }: { isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): void {
  installLightIpc({ service: new LightFileService({ fs: nodeFs, dialog: electronLightDialog, maxBytes: MAX_LIGHT_FILE_BYTES }), isTrustedFrame, log });
}
