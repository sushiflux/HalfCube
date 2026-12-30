// Preload script (sandboxed, context-isolated). Exposes the smallest possible bridge: static facts, one call to
// (re)start the engine, the installer's first-start choices, and two calls that open something outside the window
// (an https address, the Chromium licence file), the updater calls (app/src/updates/types.ts), the file calls (app/src/files/types.ts), the export call and the printing of drawing sheets (app/src/files/export-types.ts), the calls of "3D drucken" (app/src/print/print-types.ts), the table file calls (app/src/files/table-file-types.ts), the calls that save and open a PDF (app/src/files/pdf-file-types.ts), the own logo of the drawings (app/src/files/drawing-logo-types.ts), the call for pictures that give light (app/src/files/light-file-types.ts), the video file calls (app/src/files/video-types.ts), the film calls (app/src/film/bridge.ts),
// the program settings (app/src/prefs/settings-bridge.ts: read once synchronously, written in the background) and the events of panel windows
// (app/src/screens/main/panels/panel-window-bridge.ts). Engine messages never pass through this script; they
// travel on a MessagePort that is handed straight to the page, so no generic IPC channel is reachable from the page.
import { contextBridge, ipcRenderer } from "electron";
import {
  IPC_ENGINE_PORT,
  IPC_OPEN_CHROMIUM_LICENCES,
  IPC_OPEN_EXTERNAL,
  IPC_OPEN_MANUAL,
  IPC_SETUP_CHOICES,
  IPC_START_ENGINE,
  ENGINE_START_LIMIT_MS,
  IPC_START_STEP,
  type EnginePortEnvelope,
  type StartEngineResult,
} from "../../app/src/engine/bridge.ts";
import { IPC_RENDER_PORT, IPC_START_RENDER, type RenderPortEnvelope, type StartRenderResult } from "../../app/src/render/bridge.ts";
import { IPC_STEPS_CLEAR, IPC_STEPS_STATE, type SavedStepsBridge, type SavedStepsCleared, type SavedStepsState } from "../../app/src/engine/saved-steps-types.ts";
import { createCloseResponder } from "../../app/src/files/close-responder.ts";
import { IPC_EXPORT_CHOOSE_FOLDER, IPC_EXPORT_SAVE, IPC_EXPORT_SAVE_PART, IPC_SHEET_PRINT, type ExportBridge, type ExportFolderResult, type ExportPartResult, type ExportSaveResult, type SheetPrintResult } from "../../app/src/files/export-types.ts";
import {
  IPC_PRINT_CHOOSE,
  IPC_PRINT_CLEAR,
  IPC_PRINT_PICK,
  IPC_PRINT_RESCAN,
  IPC_PRINT_REVEAL,
  IPC_PRINT_SEND,
  IPC_PRINT_STATE,
  type PrintBridge,
  type PrintClearResult,
  type PrintPickResult,
  type PrintRevealResult,
  type PrintSendResult,
  type PrintState,
} from "../../app/src/print/print-types.ts";
import {
  IPC_NET_SURFACES_CANCEL,
  IPC_NET_SURFACES_LOAD,
  IPC_NET_SURFACES_PROGRESS,
  IPC_NET_SURFACES_SEARCH,
  type NetLoadResult,
  type NetProgress,
  type NetSearchResult,
  type NetSurfacesBridge,
} from "../../app/src/net-surfaces/types.ts";
import {
  IPC_SOURCES_FOLDERS,
  IPC_SOURCES_LOOK,
  IPC_SOURCES_OPEN,
  IPC_SOURCES_READ,
  IPC_SOURCES_REMEMBER,
  type SourceFolder,
  type SourceLook,
  type SourceRead,
  type SourceRemembered,
  type SourcesBridge,
} from "../../app/src/files/source-types.ts";
import { IPC_LIGHT_OPEN, type LightFileBridge, type LightOpenResult } from "../../app/src/files/light-file-types.ts";
import { IPC_PDF_SAVE, IPC_PDF_SHOW, type PdfFileBridge, type PdfSaveResult, type PdfShowResult } from "../../app/src/files/pdf-file-types.ts";
import { IPC_LOGO_LOAD, IPC_LOGO_REMOVE, IPC_LOGO_SAVE, type DrawingLogoBridge, type DrawingLogoResult } from "../../app/src/files/drawing-logo-types.ts";
import { IPC_TABLE_OPEN, IPC_TABLE_SAVE, type TableFileBridge, type TableOpenResult, type TableSaveResult } from "../../app/src/files/table-file-types.ts";
import {
  IPC_VIDEO_ABORT,
  IPC_VIDEO_BEGIN,
  IPC_VIDEO_FINISH,
  IPC_VIDEO_REVEAL,
  IPC_VIDEO_WRITE,
  type VideoBeginResult,
  type VideoBridge,
  type VideoFinishResult,
  type VideoRevealResult,
  type VideoWriteResult,
} from "../../app/src/files/video-types.ts";
import {
  IPC_FILM_BEGIN,
  IPC_FILM_COMMIT,
  IPC_FILM_DELETE,
  IPC_FILM_DISCARD,
  IPC_FILM_LIST,
  IPC_FILM_PAUSE,
  IPC_FILM_PICTURE,
  IPC_FILM_RESUME,
  IPC_FILM_STATE,
  IPC_FILM_WRITE,
  type FilmAnswer,
  type FilmBeginAnswer,
  type FilmBridge,
  type FilmListing,
  type FilmPictureAnswer,
} from "../../app/src/film/bridge.ts";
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
import { createSettingsClient } from "../../app/src/prefs/settings-client.ts";
import {
  IPC_REPORT_INFO,
  IPC_REPORT_REDACT,
  IPC_REPORT_SAVE,
  IPC_REPORT_SEND,
  type ReportBridge,
  type ReportInfo,
  type ReportSaveResult,
  type ReportSendResult,
} from "../../app/src/report/report-types.ts";
import { IPC_PANEL_MAIN_BOUNDS, IPC_PANEL_WINDOW_EVENT, type PanelWindowEvent, type PanelWindowsBridge, type ScreenBounds } from "../../app/src/screens/main/panels/panel-window-bridge.ts";
import type { SetupChoices } from "../../app/src/setup-choices.ts";
import {
  IPC_UPDATES_CHANNEL,
  IPC_UPDATES_CHECK,
  IPC_UPDATES_DOWNLOAD,
  IPC_UPDATES_GET,
  IPC_UPDATES_ON_EXIT,
  IPC_UPDATES_RESTART,
  IPC_UPDATES_STATE,
  type ChannelChangeResult,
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
  setChannel: (channel) => ipcRenderer.invoke(IPC_UPDATES_CHANNEL, channel) as Promise<ChannelChangeResult>,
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

// Thin wrapper over the channels for the files of linked parts; the main process checks the sender and the arguments again and never gives out a path.
const sources: SourcesBridge = {
  look: (request) => ipcRenderer.invoke(IPC_SOURCES_LOOK, request) as Promise<SourceLook[]>,
  remember: (request) => ipcRenderer.invoke(IPC_SOURCES_REMEMBER, request) as Promise<SourceRemembered>,
  folders: (request) => ipcRenderer.invoke(IPC_SOURCES_FOLDERS, request) as Promise<SourceFolder[]>,
  read: (source) => ipcRenderer.invoke(IPC_SOURCES_READ, source) as Promise<SourceRead>,
  open: (source) => ipcRenderer.invoke(IPC_SOURCES_OPEN, source) as Promise<FileOpenResult>,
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
  sources,
};

// Thin wrapper over the export channel and the one that prints sheets of a drawing; the main process checks the sender and the arguments again.
const exporter: ExportBridge = {
  save: (request) => ipcRenderer.invoke(IPC_EXPORT_SAVE, request) as Promise<ExportSaveResult>,
  chooseFolder: (request) => ipcRenderer.invoke(IPC_EXPORT_CHOOSE_FOLDER, request) as Promise<ExportFolderResult>,
  savePart: (request) => ipcRenderer.invoke(IPC_EXPORT_SAVE_PART, request) as Promise<ExportPartResult>,
  printSheets: (request) => ipcRenderer.invoke(IPC_SHEET_PRINT, request) as Promise<SheetPrintResult>,
};

// Thin wrapper over the channels of "3D drucken"; the main process checks the sender and the arguments again and never takes a program or a path.
const print: PrintBridge = {
  state: () => ipcRenderer.invoke(IPC_PRINT_STATE) as Promise<PrintState>,
  choose: (slicer) => ipcRenderer.invoke(IPC_PRINT_CHOOSE, { slicer }) as Promise<PrintState>,
  pickProgram: (labels) => ipcRenderer.invoke(IPC_PRINT_PICK, labels === undefined ? undefined : { labels }) as Promise<PrintPickResult>,
  rescan: () => ipcRenderer.invoke(IPC_PRINT_RESCAN) as Promise<PrintState>,
  send: (request) => ipcRenderer.invoke(IPC_PRINT_SEND, request) as Promise<PrintSendResult>,
  reveal: (request) => ipcRenderer.invoke(IPC_PRINT_REVEAL, request) as Promise<PrintRevealResult>,
  clear: () => ipcRenderer.invoke(IPC_PRINT_CLEAR) as Promise<PrintClearResult>,
};

// The kept computed steps: how much, and delete them.
const savedSteps: SavedStepsBridge = {
  state: () => ipcRenderer.invoke(IPC_STEPS_STATE) as Promise<SavedStepsState>,
  clear: () => ipcRenderer.invoke(IPC_STEPS_CLEAR) as Promise<SavedStepsCleared>,
};

// Opens a picture that gives the light of a rendered picture; the main process checks the sender and the arguments again.
const light: LightFileBridge = {
  open: (request) => ipcRenderer.invoke(IPC_LIGHT_OPEN, request) as Promise<LightOpenResult>,
};

// Thin wrapper over the table file channels (the parameter table as CSV); the main process checks the sender and the arguments again.
const tables: TableFileBridge = {
  save: (request) => ipcRenderer.invoke(IPC_TABLE_SAVE, request) as Promise<TableSaveResult>,
  open: (request) => ipcRenderer.invoke(IPC_TABLE_OPEN, request) as Promise<TableOpenResult>,
};

// Saves the PDF of a drawing; the main process checks the sender and the arguments again.
const pdf: PdfFileBridge = {
  save: (request) => ipcRenderer.invoke(IPC_PDF_SAVE, request) as Promise<PdfSaveResult>,
  show: (target) => ipcRenderer.invoke(IPC_PDF_SHOW, target) as Promise<PdfShowResult>,
};

// The own logo of the drawings, kept by the main process in the data folder.
const drawingLogo: DrawingLogoBridge = {
  load: () => ipcRenderer.invoke(IPC_LOGO_LOAD) as Promise<Uint8Array | null>,
  save: (bytes) => ipcRenderer.invoke(IPC_LOGO_SAVE, bytes) as Promise<DrawingLogoResult>,
  remove: () => ipcRenderer.invoke(IPC_LOGO_REMOVE) as Promise<DrawingLogoResult>,
};

// Thin wrapper over the video file channels; the main process checks the sender and the arguments again and gives out an id, never a path.
const video: VideoBridge = {
  begin: (request) => ipcRenderer.invoke(IPC_VIDEO_BEGIN, request) as Promise<VideoBeginResult>,
  write: (request) => ipcRenderer.invoke(IPC_VIDEO_WRITE, request) as Promise<VideoWriteResult>,
  finish: (request) => ipcRenderer.invoke(IPC_VIDEO_FINISH, request) as Promise<VideoFinishResult>,
  abort: (id) => ipcRenderer.invoke(IPC_VIDEO_ABORT, id) as Promise<void>,
  reveal: (id) => ipcRenderer.invoke(IPC_VIDEO_REVEAL, id) as Promise<VideoRevealResult>,
};

// Thin wrapper over the film channels; the main process checks the sender and the arguments again and gives out ids, never a path.
const films: FilmBridge = {
  list: () => ipcRenderer.invoke(IPC_FILM_LIST) as Promise<FilmListing>,
  begin: (request) => ipcRenderer.invoke(IPC_FILM_BEGIN, request) as Promise<FilmBeginAnswer>,
  write: (request) => ipcRenderer.invoke(IPC_FILM_WRITE, request) as Promise<FilmAnswer>,
  commit: (id) => ipcRenderer.invoke(IPC_FILM_COMMIT, id) as Promise<FilmAnswer>,
  discard: (id) => ipcRenderer.invoke(IPC_FILM_DISCARD, id) as Promise<void>,
  pause: (id) => ipcRenderer.invoke(IPC_FILM_PAUSE, id) as Promise<FilmAnswer>,
  resume: (id) => ipcRenderer.invoke(IPC_FILM_RESUME, id) as Promise<FilmAnswer>,
  delete: (id) => ipcRenderer.invoke(IPC_FILM_DELETE, id) as Promise<FilmAnswer>,
  picture: (id, index) => ipcRenderer.invoke(IPC_FILM_PICTURE, { id, index }) as Promise<FilmPictureAnswer>,
  onState: (listener) => {
    const handler = (_event: unknown, listing: FilmListing) => listener(listing);
    ipcRenderer.on(IPC_FILM_STATE, handler);
    return () => {
      ipcRenderer.removeListener(IPC_FILM_STATE, handler);
    };
  },
};

// Thin wrapper over the channels of the bug report; the main process checks the sender and the arguments again and alone knows the address.
const report: ReportBridge = {
  info: () => ipcRenderer.invoke(IPC_REPORT_INFO) as Promise<ReportInfo>,
  redact: (request) => ipcRenderer.invoke(IPC_REPORT_REDACT, request) as Promise<string>,
  send: (payload) => ipcRenderer.invoke(IPC_REPORT_SEND, payload) as Promise<ReportSendResult>,
  saveText: (request) => ipcRenderer.invoke(IPC_REPORT_SAVE, request) as Promise<ReportSaveResult>,
};

// Surfaces from the net: words or the id of a find go out, never an address; the main process alone knows the service.
const netSurfaces: NetSurfacesBridge = {
  search: (request) => ipcRenderer.invoke(IPC_NET_SURFACES_SEARCH, request) as Promise<NetSearchResult>,
  load: (id) => ipcRenderer.invoke(IPC_NET_SURFACES_LOAD, id) as Promise<NetLoadResult>,
  cancel: (what) => ipcRenderer.invoke(IPC_NET_SURFACES_CANCEL, what) as Promise<void>,
  onProgress: (listener) => {
    const handler = (_event: unknown, payload: NetProgress) => listener(payload);
    ipcRenderer.on(IPC_NET_SURFACES_PROGRESS, handler);
    return () => {
      ipcRenderer.removeListener(IPC_NET_SURFACES_PROGRESS, handler);
    };
  },
};

// The program settings: the values of this page, read synchronously before the page's own scripts run; the rules are in
// settings-client.ts, the main process checks every write again.
const settings = createSettingsClient({
  sendSync: (channel) => ipcRenderer.sendSync(channel) as unknown,
  invoke: (channel, payload) => ipcRenderer.invoke(channel, payload),
  send: (channel) => ipcRenderer.send(channel),
  defer: (run) => queueMicrotask(run),
});

// Panel windows: the main process tells where they are and when the user closed one; the page asks where its own window is.
const panels: PanelWindowsBridge = {
  onEvent: (listener) => {
    const handler = (_event: unknown, payload: PanelWindowEvent) => listener(payload);
    ipcRenderer.on(IPC_PANEL_WINDOW_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PANEL_WINDOW_EVENT, handler);
    };
  },
  mainBounds: () => ipcRenderer.invoke(IPC_PANEL_MAIN_BOUNDS) as Promise<ScreenBounds | null>,
};

/** Asks the main process for an engine. Without an answer the loading screen would wait for good, so that is a failed start too. */
function startEngine(): Promise<StartEngineResult> {
  const limitMs = ENGINE_START_LIMIT_MS + 10_000;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The main process did not answer the request to start the engine within ${limitMs / 1000} s.`)), limitMs);
    (ipcRenderer.invoke(IPC_START_ENGINE) as Promise<StartEngineResult>).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

const bridge: DesktopBridge = {
  kind: "electron",
  os: process.platform,
  versions: {
    electron: process.versions.electron ?? "",
    chrome: process.versions.chrome ?? "",
    node: process.versions.node ?? "",
  },
  startEngine,
  render: { start: () => ipcRenderer.invoke(IPC_START_RENDER) as Promise<StartRenderResult> },
  startStep: (step, state) => ipcRenderer.send(IPC_START_STEP, step, state),
  // Already validated by the main process (null when absent or malformed).
  setupChoices: ipcRenderer.sendSync(IPC_SETUP_CHOICES) as SetupChoices | null,
  openExternal: (url) => ipcRenderer.invoke(IPC_OPEN_EXTERNAL, url) as Promise<OpenResult>,
  openChromiumLicences: () => ipcRenderer.invoke(IPC_OPEN_CHROMIUM_LICENCES) as Promise<OpenResult>,
  openManual: (request) => ipcRenderer.invoke(IPC_OPEN_MANUAL, request) as Promise<OpenResult>,
  updates,
  files,
  exporter,
  print,
  savedSteps,
  tables,
  pdf,
  drawingLogo,
  light,
  video,
  films,
  report,
  netSurfaces,
  settings,
  panels,
};

contextBridge.exposeInMainWorld("desktopBridge", bridge);

ipcRenderer.on(IPC_ENGINE_PORT, (event, generation: number) => {
  const envelope: EnginePortEnvelope = { halfcube: "engine-port", generation };
  // Same-window hand-over from the isolated world to the page; the port is transferred, not copied.
  window.postMessage(envelope, window.location.origin, event.ports);
});

ipcRenderer.on(IPC_RENDER_PORT, (event, generation: number) => {
  const envelope: RenderPortEnvelope = { halfcube: "render-port", generation };
  window.postMessage(envelope, window.location.origin, event.ports);
});
