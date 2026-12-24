// Puts the file function together for the Electron main process: the real file system and dialogs behind the file
// service, the close guard, and the IPC. main.ts only calls installFiles() and forwards the app's quit events.
import { join } from "node:path";
import { app, BrowserWindow, dialog, webContents } from "electron";
import { branding } from "../../../app/src/branding.ts";
import { MAX_CAD_FILE_BYTES, MAX_MESH_BYTES, MAX_PROJECT_FILE_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import { IMPORT_FILE_EXTENSIONS, MESH_FILE_FORMATS, PROJECT_FILE_EXTENSION } from "../../../app/src/files/types.ts";
import { CloseGuard } from "./close-guard.ts";
import { FileService, type DialogPort } from "./file-service.ts";
import { installFilesIpc, type FilesIpcHandle } from "./files-ipc.ts";
import { loadOrCreateLockKey } from "./lock-owner.ts";
import { nodeDrives, nodeFs, nodeProbeFs, nodeSystem } from "./node-ports.ts";
import { SourceFiles } from "./source-files.ts";
import { SourceMemory } from "./source-memory.ts";
import { SourceProbe } from "./source-probe.ts";
import { UserInput } from "./user-input.ts";

const extensions = [PROJECT_FILE_EXTENSION.slice(1)];

/** Where the files of linked parts are on this computer (source-memory.ts). */
export const SOURCE_MEMORY_FILE = "linked-files.json";

/** The window that belongs to a web contents id, so the dialog is modal to it. */
function parentWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  return (contents && BrowserWindow.fromWebContents(contents)) ?? undefined;
}

/** Native dialogs filtered to project files and to mesh files; the texts come from the page (the main process has no translations). */
export const electronDialogs: DialogPort = {
  async open(ownerId, { labels, defaultDir, importOnly, projectOnly }) {
    const projectFilter = { name: labels?.filterName ?? `${branding.name} project`, extensions };
    // "Importieren" takes a project too (it is inserted as a component); in "Öffnen" a project has its own filter.
    const importFilter = { name: labels?.importFilterName ?? "STEP, IGES, 3MF, STL, OBJ", extensions: [...(importOnly === true ? extensions : []), ...IMPORT_FILE_EXTENSIONS] };
    const options: Electron.OpenDialogOptions = {
      title: labels?.title,
      defaultPath: defaultDir,
      properties: ["openFile"],
      filters: projectOnly === true ? [projectFilter] : importOnly === true ? [importFilter] : [projectFilter, importFilter],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
  async openMesh(ownerId, { labels, defaultDir }) {
    const options: Electron.OpenDialogOptions = {
      title: labels?.title,
      defaultPath: defaultDir,
      properties: ["openFile"],
      filters: [{ name: labels?.filterName ?? "STL, OBJ", extensions: [...MESH_FILE_FORMATS] }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
  async save(ownerId, { labels, defaultPath }) {
    const options: Electron.SaveDialogOptions = {
      title: labels?.title,
      defaultPath,
      filters: [{ name: labels?.filterName ?? `${branding.name} project`, extensions }],
    };
    const parent = parentWindow(ownerId);
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  },
};

export interface FilesRuntime extends FilesIpcHandle {
  /** The file service itself, for the parts of the main process that bind files by token (crash recovery). */
  service: FileService;
  /** app "before-quit": the close guard stops vetoing. */
  onBeforeQuit(): void;
  /** app "will-quit": removes the lock files that are still ours. */
  onWillQuit(): void;
  /** Registers who is told when a window closes without the page's decision (its autosave entries must then stay). */
  onKeepBackups(listener: (webContentsId: number) => void): void;
}

export function installFiles(opts: { isTrustedFrame: (frame: { url: string; parent: unknown } | null) => boolean; log: (line: string) => void }): FilesRuntime {
  const input = new UserInput(() => performance.now());
  const sources = new SourceFiles({
    input,
    // With the session data: that folder is one of this computer, where the user data can travel with a roaming profile.
    memory: new SourceMemory({ file: join(app.getPath("sessionData"), SOURCE_MEMORY_FILE), fs: nodeFs, system: nodeSystem, log: opts.log }),
    probe: new SourceProbe(nodeProbeFs),
    drives: nodeDrives,
    privacy: () => ({ user: nodeSystem.userName(), host: nodeSystem.hostName(), home: app.getPath("home") }),
    randomHex: (bytes) => nodeSystem.randomHex(bytes),
    now: () => nodeSystem.now(),
    maxFileBytes: MAX_PROJECT_FILE_BYTES,
    log: opts.log,
  });
  const service = new FileService({
    sources,
    input,
    fs: nodeFs,
    dialogs: electronDialogs,
    system: nodeSystem,
    appName: branding.name,
    // The secret of the lock files' owner marks lives in the user data folder (read when the first lock is made).
    lockKey: () => {
      const { key, problem } = loadOrCreateLockKey(join(app.getPath("userData"), "lock-key"));
      if (problem) opts.log(`Sperrdatei-Schlüssel: ${problem}`);
      return key;
    },
    maxFileBytes: MAX_PROJECT_FILE_BYTES,
    maxMeshBytes: MAX_MESH_BYTES,
    // A 3MF file goes to the engine as a mesh file (at most MAX_MESH_BYTES), STEP and IGES as CAD files; the engine checks its own limit per format.
    maxImportBytes: Math.max(MAX_CAD_FILE_BYTES, MAX_MESH_BYTES),
    log: opts.log,
  });
  const keepBackupsListeners = new Set<(webContentsId: number) => void>();
  const guard = new CloseGuard({
    log: opts.log,
    onKeepBackups: (webContentsId) => {
      for (const listener of keepBackupsListeners) listener(webContentsId);
    },
  });
  const ipc = installFilesIpc({ service, guard, input, isTrustedFrame: opts.isTrustedFrame, maxFileBytes: MAX_PROJECT_FILE_BYTES, log: opts.log });
  return {
    service,
    attachWindow: (win) => ipc.attachWindow(win),
    onBeforeQuit: () => guard.onBeforeQuit(),
    onWillQuit: () => service.releaseAllSync(),
    onKeepBackups: (listener) => {
      keepBackupsListeners.add(listener);
    },
  };
}
