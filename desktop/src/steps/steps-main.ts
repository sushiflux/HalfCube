// The saved steps of documents (steps-store.ts) in the Electron main process: where the folder is, the clean-up at the start, and the two calls of
// the settings page (how much is kept, delete it). The page never names a file or a document here. main.ts only calls installSavedSteps().
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import { IPC_STEPS_CLEAR, IPC_STEPS_STATE, type SavedStepsCleared, type SavedStepsState } from "../../../app/src/engine/saved-steps-types.ts";
import type { Frame } from "../files/files-ipc.ts";
import { StepsStore } from "./steps-store.ts";

/** Below the folder for session data, so nothing of it lands in the roaming profile and it goes when the program is uninstalled. */
export const SAVED_STEPS_FOLDER = "saved-steps";

export function installSavedSteps(opts: { sessionFolder: string; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): StepsStore {
  const store = new StepsStore({ folder: join(opts.sessionFolder, SAVED_STEPS_FOLDER), log: opts.log });
  const handle = <T>(channel: string, run: () => Promise<T>) =>
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<T> => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} refused: request from an untrusted frame (${event.senderFrame?.url ?? "unknown"})`);
        throw new Error("Only the program's own page may use the saved steps.");
      }
      if (args.length > 0) throw new TypeError(`${channel}: no arguments are expected.`);
      return run();
    });
  handle(IPC_STEPS_STATE, (): Promise<SavedStepsState> => store.size());
  handle(IPC_STEPS_CLEAR, async (): Promise<SavedStepsCleared> => {
    try {
      return { kind: "cleared", files: await store.clear() };
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      return { kind: "error", systemCode: typeof code === "string" ? code : "", systemText: error instanceof Error ? error.message : String(error) };
    }
  });
  void store.tidy();
  return store;
}
