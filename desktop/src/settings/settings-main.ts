// Puts the program settings together for the Electron main process: opens the settings file in the data folder and installs the IPC.
// main.ts only calls installSettings() (before the window exists, so the page's synchronous load finds the handler) and closes the
// file when the program ends.
import type { Frame } from "../files/files-ipc.ts";
import { SettingsDb, settingsFileIn } from "./settings-db.ts";
import { installSettingsIpc, type SettingsIpcOptions } from "./settings-ipc.ts";

export interface SettingsHandle {
  /** Full path of the settings file (also when the program had to fall back to memory). */
  file: string;
  /** Closes the file; called at will-quit. */
  close(): void;
}

export function installSettings(opts: {
  dataFolder: string;
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
  onLoaded?: SettingsIpcOptions["onLoaded"];
  onWritten?: SettingsIpcOptions["onWritten"];
}): SettingsHandle {
  const file = settingsFileIn(opts.dataFolder);
  const { db, problem } = SettingsDb.open({ file, log: opts.log });
  opts.log(db.persistent ? `Einstellungen: ${file}` : `Einstellungen nur im Speicher (${problem?.code ?? "?"}); Datei: ${file}`);
  installSettingsIpc({ db, problem, isTrustedFrame: opts.isTrustedFrame, log: opts.log, ...(opts.onLoaded ? { onLoaded: opts.onLoaded } : {}), ...(opts.onWritten ? { onWritten: opts.onWritten } : {}) });
  return { file, close: () => db.close() };
}
