// Preload script (sandboxed, context-isolated). Exposes the smallest possible bridge: static facts, one call to
// (re)start the engine, the installer's first-start choices, and two calls that open something outside the window
// (an https address, the Chromium licence file), the updater calls (app/src/updates/types.ts), the file calls (app/src/files/types.ts) and the export call (app/src/files/export-types.ts). Engine messages never pass through this script; they
// travel on a MessagePort that is handed straight to the page, so no generic IPC channel is reachable from the page.
import { contextBridge, ipcRenderer } from "electron";
import {
  IPC_ENGINE_PORT,
  IPC_OPEN_CHROMIUM_LICENCES,
  IPC_OPEN_EXTERNAL,
  IPC_SETUP_CHOICES,
  IPC_START_ENGINE,
  type EnginePortEnvelope,
  type StartEngineResult,
} from "../../app/src/engine/bridge.ts";
import { createCloseResponder } from "../../app/src/files/close-responder.ts";
import { IPC_EXPORT_SAVE, type ExportBridge, type ExportSaveResult } from "../../app/src/files/export-types.ts";
import {
  IPC_FILES_CLOSE_ACK,
  IPC_FILES_CLOSE_ANSWER,
  IPC_FILES_CLOSE_QUERY,
  IPC_FILES_OPEN,
  IPC_FILES_OPEN_MESH,
  IPC_FILES_RELEASE,
  IPC_FILES_SAVE,
  IPC_RECOVERY_DISCARD,
  IPC_RECOVERY_LIST,
  IPC_RECOVERY_RESTORE,
  IPC_RECOVERY_WRITE,
  type FileOpenResult,
  type FileSaveResult,
  type FilesBridge,
  type MeshOpenResult,
  type RecoveryBridge,
  type RecoveryDiscardResult,
  type RecoveryListResult,
  type RecoveryRestoreResult,
  type RecoveryWriteResult,
} from "../../app/src/files/types.ts";
import type { DesktopBridge, OpenResult } from "../../app/src/platform.ts";
import type { SetupChoices } from "../../app/src/setup-choices.ts";
import {
  IPC_UPDATES_CHECK,
  IPC_UPDATES_DOWNLOAD,
  IPC_UPDATES_GET,
  IPC_UPDATES_ON_EXIT,
  IPC_UPDATES_RESTART,
  IPC_UPDATES_STATE,
  type UpdateCheckResult,
  type UpdateError,
  type UpdateState,
  type UpdatesBridge,
} from "../../app/src/updates/types.ts";

// Thin wrapper over the update channels; the main process checks the sender and the arguments again.
const updates: UpdatesBridge = {
  get: () => ipcRenderer.invoke(IPC_UPDATES_GET) as Promise<UpdateState>,
  onState: (listener) => {
    const handler = (_event: unknown, state: UpdateState) => listener(state);
    ipcRenderer.on(IPC_UPDATES_STATE, handler);
    return () => {
      ipcRenderer.removeListener(IPC_UPDATES_STATE, handler);
    };
  },
  check: (manual) => ipcRenderer.invoke(IPC_UPDATES_CHECK, manual === true) as Promise<UpdateCheckResult>,
  download: () => ipcRenderer.invoke(IPC_UPDATES_DOWNLOAD) as Promise<void>,
  restartNow: () => ipcRenderer.invoke(IPC_UPDATES_RESTART) as Promise<{ ok: false; error: UpdateError }>,
  setInstallOnExit: (on) => ipcRenderer.invoke(IPC_UPDATES_ON_EXIT, on === true) as Promise<UpdateState>,
};

// The close question: the main process asks, the page's handler (if any) decides; the rules are in close-responder.ts.
const closeResponder = createCloseResponder({
  ack: (requestId) => ipcRenderer.send(IPC_FILES_CLOSE_ACK, requestId),
  answer: (requestId, allow, keepBackups) => ipcRenderer.send(IPC_FILES_CLOSE_ANSWER, requestId, allow, keepBackups),
});
ipcRenderer.on(IPC_FILES_CLOSE_QUERY, (_event, requestId: string) => closeResponder.onQuery(requestId));

// Thin wrapper over the crash recovery channels; the main process checks the sender and the arguments again.
const recovery: RecoveryBridge = {
  list: () => ipcRenderer.invoke(IPC_RECOVERY_LIST) as Promise<RecoveryListResult>,
  write: (request) => ipcRenderer.invoke(IPC_RECOVERY_WRITE, request) as Promise<RecoveryWriteResult>,
  restore: (request) => ipcRenderer.invoke(IPC_RECOVERY_RESTORE, request) as Promise<RecoveryRestoreResult>,
  discard: (id) => ipcRenderer.invoke(IPC_RECOVERY_DISCARD, id) as Promise<RecoveryDiscardResult>,
};

// Thin wrapper over the file channels; the main process checks the sender and the arguments again.
const files: FilesBridge = {
  open: (request) => ipcRenderer.invoke(IPC_FILES_OPEN, request) as Promise<FileOpenResult>,
  openMesh: (request) => ipcRenderer.invoke(IPC_FILES_OPEN_MESH, request) as Promise<MeshOpenResult>,
  save: (request) => ipcRenderer.invoke(IPC_FILES_SAVE, request) as Promise<FileSaveResult>,
  release: (token) => ipcRenderer.invoke(IPC_FILES_RELEASE, token) as Promise<void>,
  onCloseRequest: (handler) => closeResponder.setHandler(handler),
  markCrashed: () => closeResponder.markCrashed(),
  recovery,
};

// Thin wrapper over the export channel; the main process checks the sender and the arguments again.
const exporter: ExportBridge = {
  save: (request) => ipcRenderer.invoke(IPC_EXPORT_SAVE, request) as Promise<ExportSaveResult>,
};

const bridge: DesktopBridge = {
  kind: "electron",
  os: process.platform,
  versions: {
    electron: process.versions.electron ?? "",
    chrome: process.versions.chrome ?? "",
    node: process.versions.node ?? "",
  },
  startEngine: () => ipcRenderer.invoke(IPC_START_ENGINE) as Promise<StartEngineResult>,
  // Already validated by the main process (null when absent or malformed).
  setupChoices: ipcRenderer.sendSync(IPC_SETUP_CHOICES) as SetupChoices | null,
  openExternal: (url) => ipcRenderer.invoke(IPC_OPEN_EXTERNAL, url) as Promise<OpenResult>,
  openChromiumLicences: () => ipcRenderer.invoke(IPC_OPEN_CHROMIUM_LICENCES) as Promise<OpenResult>,
  updates,
  files,
  exporter,
};

contextBridge.exposeInMainWorld("desktopBridge", bridge);

ipcRenderer.on(IPC_ENGINE_PORT, (event, generation: number) => {
  const envelope: EnginePortEnvelope = { halfcube: "engine-port", generation };
  // Same-window hand-over from the isolated world to the page; the port is transferred, not copied.
  window.postMessage(envelope, window.location.origin, event.ports);
});
