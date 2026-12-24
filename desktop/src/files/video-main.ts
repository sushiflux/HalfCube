// Puts the video file function together for the Electron main process: the real file system, the native save dialog and the file manager behind the
// video service, and the IPC. main.ts calls installVideo() and forwards the window and the end of the program.
import { BrowserWindow, dialog, shell, webContents } from "electron";
import { MAX_VIDEO_BYTES, VIDEO_FILE_EXTENSION } from "../../../app/src/files/video-types.ts";
import type { Frame } from "./files-ipc.ts";
import { nodeSystem, nodeVideoFs } from "./node-ports.ts";
import { installVideoIpc, VideoFileService, type VideoDialogPort, type VideoIpcHandle } from "./video-ipc.ts";

/** The window that belongs to a web contents id, so the dialog is modal to it. */
function parentWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  return (contents && BrowserWindow.fromWebContents(contents)) ?? undefined;
}

/** The native save dialog, filtered to videos; the texts come from the page (the main process has no translations). */
export const electronVideoDialogs: VideoDialogPort = {
  async save(ownerId, { labels, defaultPath }) {
    const options: Electron.SaveDialogOptions = {
      title: labels?.title,
      defaultPath,
      filters: [{ name: labels?.filterName ?? "MP4", extensions: [VIDEO_FILE_EXTENSION.slice(1)] }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  },
};

export interface VideoRuntime extends VideoIpcHandle {
  /** app "will-quit": removes the part file of a video that is still being written. */
  onWillQuit(): void;
}

export function installVideo(opts: { isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): VideoRuntime {
  const service = new VideoFileService({
    fs: nodeVideoFs,
    system: nodeSystem,
    dialogs: electronVideoDialogs,
    showItem: (path) => shell.showItemInFolder(path),
    maxBytes: MAX_VIDEO_BYTES,
    log: opts.log,
  });
  const ipc = installVideoIpc({ service, isTrustedFrame: opts.isTrustedFrame, log: opts.log });
  return { attachWindow: (win) => ipc.attachWindow(win), onWillQuit: () => service.releaseAllSync() };
}
