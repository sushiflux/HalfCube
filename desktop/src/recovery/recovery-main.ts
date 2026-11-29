// Puts crash recovery together for the Electron main process: the real file system behind the recovery service, and its
// IPC. main.ts calls installRecovery() once, hands every window to attachWindow() and forwards the app's will-quit.
import type { BrowserWindow } from "electron";
import { MAX_PROJECT_FILE_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import type { FileService } from "../files/file-service.ts";
import { nodeRecoveryFs, nodeSystem, systemBootTimeMs } from "../files/node-ports.ts";
import { installRecoveryIpc } from "./recovery-ipc.ts";
import { RecoveryService } from "./recovery-service.ts";

export interface RecoveryRuntime {
  /** The window's documents are decided when it is gone: their entries are deleted. */
  attachWindow(win: BrowserWindow): void;
  /** app "will-quit": a clean end removes this instance's entries (not the kept ones) and marker. */
  onWillQuit(): void;
  /** The window of this web contents closes without the page's decision (crash, no answer): its entries stay for the next start. */
  keepBackups(webContentsId: number): void;
}

export function installRecovery(opts: {
  files: FileService;
  /** The recovery folder, e.g. <userData>/recovery. */
  folder: string;
  isTrustedFrame: (frame: { url: string; parent: unknown } | null) => boolean;
  log: (line: string) => void;
}): RecoveryRuntime {
  const service = new RecoveryService({
    fs: nodeRecoveryFs,
    system: nodeSystem,
    files: opts.files,
    folder: opts.folder,
    maxEntryBytes: MAX_PROJECT_FILE_BYTES,
    bootTimeMs: systemBootTimeMs,
    log: opts.log,
  });
  installRecoveryIpc({ service, isTrustedFrame: opts.isTrustedFrame, maxEntryBytes: MAX_PROJECT_FILE_BYTES, log: opts.log });
  // Announce this instance and clean up in the background; a failure is logged there and shows up on the first write.
  void service.start();
  return {
    attachWindow(win) {
      // Read once: the web contents are gone when "closed" arrives.
      const contentsId = win.webContents.id;
      win.on("closed", () => {
        void service.releaseOwner(contentsId).catch((error: unknown) => opts.log(`Wiederherstellungseinträge nicht gelöscht: ${error instanceof Error ? error.message : String(error)}`));
      });
    },
    onWillQuit: () => service.shutdownSync(),
    keepBackups: (webContentsId) => service.keepOwner(webContentsId),
  };
}
