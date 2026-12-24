// Puts the file functions of the desktop program together for the running page: the flow, the autosave, the commands that
// call them, and the close question. Created once per model (like the model itself) on first use; null where there is no
// desktop bridge (unit tests, a page without the preload script), then the file commands stay unavailable.
import { useSyncExternalStore } from "react";
import { branding } from "../branding.ts";
import { createEmptyDocument } from "../document/create.ts";
import { i18n } from "../i18n/runtime.ts";
import type { CommandResult } from "../commands/registry.ts";
import type { FileService } from "../commands/workspace.ts";
import type { Translate } from "../i18n/core.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { EngineSession } from "../engine/index.ts";
import type { HalfCubeModelImpl } from "../model/index.ts";
import { requestImportDialog } from "../materials/dialog-events.ts";
import { linkSession } from "../model/engine-link.ts";
import { featureNames } from "../model/texts.ts";
import { getDesktopBridge } from "../platform.ts";
import { flushSessionDocument } from "../screens/main/autosave.ts";
import { currentVersion } from "../version.ts";
import { DocumentAutosave } from "./autosave-host.ts";
import { createBackupPacker } from "./backup-pack.ts";
import { createFileEngine } from "./file-engine.ts";
import { LINK_COMMANDS } from "./link-types.ts";
import { LinkWatch, nothingWatched, type LinkWatchState } from "./link-watch.ts";
import { FileFlow, noFile, type FileState, type IdentityStore, type ImportSource, type StoredIdentity } from "./flow.ts";
import { fileNotices, type NoticeStore } from "./notices.ts";
import { packDocument } from "./pack.ts";
import { filePrompts } from "./prompts.ts";

export interface FileServices {
  flow: FileFlow;
  autosave: DocumentAutosave;
  /** What is known about the files of the linked parts, and getting their new states; null where the program cannot look (the browser demo). */
  links: LinkWatch | null;
  /** Runs a file command through the command registry (the same path a test or a later search takes). */
  run(command: FileCommandId, source?: "ui" | "shortcut"): Promise<void>;
}

export type FileCommandId = "document.new" | "document.open" | "document.save" | "document.saveAs" | "import.open" | "export.open" | "print.open";

/** How often a file command is tried again while a gesture's undo group is open, and the pause between the tries. */
export const FILE_COMMAND_ATTEMPTS = 8;
export const FILE_COMMAND_RETRY_MS = 120;
/**
 * Code of the quiet notice for a file command that did not run: another change was still in progress after several tries (a
 * gesture's undo group), or the command answered with an unexpected failure. Nothing was changed. A notice only, never a
 * problem dialog, so it is not part of FileErrorCode.
 */
export const FILE_COMMAND_CODE = "HC-FILE-040";
/** Key of the quiet notice for a file command that did not run. */
export const FILE_COMMAND_NOTICE_KEY = "file-command";

const COMMAND_LABEL: Record<FileCommandId, MessageKey> = {
  "document.new": "files.menu.new",
  "document.open": "files.menu.open",
  "document.save": "files.menu.save",
  "document.saveAs": "files.menu.saveAs",
  "import.open": "steps.import.menu",
  "export.open": "steps.export.menu",
  "print.open": "steps.print.fileMenu",
};

export interface FileCommandDeps {
  commands: { run(id: string, params: Record<string, unknown>, options: { source: "ui" | "shortcut" }): Promise<CommandResult> };
  notices: Pick<NoticeStore, "show" | "clear">;
  text: () => { t: Translate };
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

/**
 * Runs a file command through the registry. A command is refused ("busy") while another change is in progress (an open undo
 * group lasts a moment): it is tried again shortly. A command that still does not run is never silent: a quiet notice says
 * which one did not run and why (the registry's complete text is the copyable detail).
 */
export async function runFileCommand(deps: FileCommandDeps, command: FileCommandId, source: "ui" | "shortcut" = "ui"): Promise<void> {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let last: CommandResult | null = null;
  for (let attempt = 0; attempt < FILE_COMMAND_ATTEMPTS; attempt++) {
    last = await deps.commands.run(command, {}, { source });
    if (last.ok) {
      deps.notices.clear(FILE_COMMAND_NOTICE_KEY);
      return;
    }
    if (last.error.code !== "busy") break;
    await wait(FILE_COMMAND_RETRY_MS);
  }
  if (last === null || last.ok) return;
  const { t } = deps.text();
  const { code, message } = last.error;
  deps.log?.(`${command}: ${message}`);
  const action = t(COMMAND_LABEL[command]).replace(/…$/, "");
  // Shown every time: a notice the user closed earlier must not hide a later failure.
  deps.notices.clear(FILE_COMMAND_NOTICE_KEY);
  deps.notices.show({
    key: FILE_COMMAND_NOTICE_KEY,
    code: FILE_COMMAND_CODE,
    headline: t(code === "busy" ? "files.notice.commandBusyTitle" : "files.notice.commandFailedTitle", { action }),
    details: [
      { kind: "text", text: t(code === "busy" ? "files.notice.commandBusyText" : "files.notice.commandFailedText", { action }) },
      { kind: "code", text: message },
    ],
  });
}

/**
 * Opens the import dialog for a file. When the window cannot open it now (a dialog, a sketch or a running change is in the way) a quiet notice says why, like
 * for any file command that did not run; nothing is imported. True when the dialog opened.
 */
export function showImportDialog(source: ImportSource, preset: { target?: "new" | "insert"; confirmed?: boolean } = {}): boolean {
  const answer = requestImportDialog({ source, ...preset });
  if (answer.ok) {
    fileNotices.clear(FILE_COMMAND_NOTICE_KEY);
    return true;
  }
  const { t } = i18n.getState();
  const action = t("steps.import.menu").replace(/…$/, "");
  fileNotices.clear(FILE_COMMAND_NOTICE_KEY);
  fileNotices.show({
    key: FILE_COMMAND_NOTICE_KEY,
    code: FILE_COMMAND_CODE,
    headline: t("files.notice.commandBusyTitle", { action }),
    details: [{ kind: "text", text: t("files.notice.commandBusyText", { action }) }, { kind: "code", text: answer.reason }],
  });
  return false;
}

const identityKey = `${branding.slug}.session.file`;

/** The identity of the open document's file in the tab's session storage, so a reload of the page keeps it. */
export function sessionIdentityStore(storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = safeSessionStorage()): IdentityStore {
  return {
    read() {
      try {
        const text = storage?.getItem(identityKey);
        if (!text) return null;
        const value = JSON.parse(text) as Partial<StoredIdentity> | null;
        const file = value?.file;
        const textOrNull = (x: unknown): string | null => (typeof x === "string" ? x : null);
        if (!value || typeof value.recoveryId !== "string" || typeof value.dirty !== "boolean" || !file) return null;
        return { file: { token: textOrNull(file.token), displayName: textOrNull(file.displayName), displayPath: textOrNull(file.displayPath) }, dirty: value.dirty, recoveryId: value.recoveryId };
      } catch {
        return null;
      }
    },
    write(identity) {
      try {
        if (identity === null) storage?.removeItem(identityKey);
        else storage?.setItem(identityKey, JSON.stringify(identity));
      } catch {
        // Storage refused: the file just is not found again after a reload.
      }
    },
  };
}

function safeSessionStorage(): Storage | undefined {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

/** What whenShown needs of the model. */
export interface ShownModel {
  getView(): { pending: boolean; error?: unknown };
  shownDocument(): { documentId: string } | null;
  subscribe(listener: () => void): () => void;
}

/** After the next picture is drawn, when the page has nothing more urgent to do. */
const afterPicture = (run: () => void): void => void requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(run, { timeout: 1000 })));

/**
 * Calls back once the model of the open document was computed (or could not be) and its picture is drawn, so nothing that can wait gets between the user and the first
 * picture. Returns what ends the waiting.
 */
export function whenShown(sync: ShownModel, documentId: () => string, run: () => void, drawn: (run: () => void) => void = afterPicture): () => void {
  let waiting = true;
  let off: () => void = () => undefined;
  const look = (): void => {
    const { pending, error } = sync.getView();
    if (!waiting || pending || (error === undefined && sync.shownDocument()?.documentId !== documentId())) return;
    waiting = false;
    off();
    drawn(() => {
      if (!ended) run();
    });
  };
  let ended = false;
  off = sync.subscribe(look);
  look();
  return () => {
    ended = true;
    waiting = false;
    off();
  };
}

let cached: { model: HalfCubeModelImpl; session: EngineSession | null; services: FileServices | null; off: () => void } | undefined;

export function getFileServices(model: HalfCubeModelImpl, session: EngineSession | null): FileServices | null {
  if (cached && cached.model === model && cached.session === session) return cached.services;
  cached?.off();
  const bridge = getDesktopBridge()?.files;
  if (!bridge || session === null) {
    cached = { model, session, services: null, off: () => undefined };
    return null;
  }

  const text = () => {
    const { t, language } = i18n.getState();
    return { t, language };
  };
  const engine = createFileEngine(() => session.client, (checksum) => model.meshes.bytesOf(checksum));
  const holder: { flow?: FileFlow } = {};
  // A reloaded page has the document but not the files of its meshes: they are fetched as soon as an engine can read them, and before a backup without them.
  const bringBackMeshes = async () => {
    if (await holder.flow?.bringBackMeshes()) void model.sync.refresh();
  };
  // The pictures of the project are not in the page's memory after a reload either; a save would wait for them.
  const bringBack = () => {
    void bringBackMeshes();
    void holder.flow?.bringBackPictures();
  };
  const autosave = new DocumentAutosave({
    store: model.document,
    recovery: bridge.recovery,
    engine: {
      pack: createBackupPacker({
        packLarge: async (doc, meshFile) => (await packDocument(session.client, doc, undefined, meshFile)).bytes,
        meshFile: (checksum) => model.meshes.bytesOf(checksum),
        findMeshes: bringBackMeshes,
        isLost: (checksum) => holder.flow?.isMeshLost(checksum) ?? false,
        version: currentVersion().id,
      }),
    },
    notices: fileNotices,
    getFile: () => ({ displayName: holder.flow?.name ?? "", token: holder.flow?.getState().token ?? null }),
    text,
    log: (line) => console.warn(line),
  });
  const flow = new FileFlow({
    store: model.document,
    bridge,
    engine,
    asker: filePrompts,
    notices: fileNotices,
    createDocument: () => createEmptyDocument({ rootName: featureNames(i18n.getState().t).root }),
    text,
    autosave,
    modelGuard: model.sync,
    identity: sessionIdentityStore(),
    meshes: model.meshes,
    pictures: model.pictures,
    replaced: () => model.render.reset(),
    importDialog: showImportDialog,
    log: (line) => console.warn(line),
  });
  holder.flow = flow;
  // A just opened document whose computation was cancelled or refused is the flow's business (closed again, HC-FILE-007).
  const offModelTrouble = model.sync.onEngineEvent((event) => void flow.modelTrouble(event));
  autosave.start(flow.documentRecoveryId, flow.inheritedEntry);
  const link = linkSession(session);
  const offReady = link.onReady(bringBack);
  if (link.isReady()) bringBack();

  const links =
    bridge.sources === undefined
      ? null
      : new LinkWatch({
          store: model.document,
          sources: bridge.sources,
          flow,
          takeOver: (component) => model.commands.run(LINK_COMMANDS.takeOver, { component, known: true }, { source: "ui" }),
          claim: () => model.commands.workspace.claimDialog("linkedPart"),
          whenShown: (run) => whenShown(model.sync, () => model.document.getSnapshot().documentId, run),
          log: (line) => console.warn(line),
        });
  if (links) window.addEventListener("focus", links.focused);

  const service: FileService = {
    newDocument: () => flow.newDocument(),
    open: ({ token }) => flow.open({ token }),
    save: () => flow.save(),
    saveAs: ({ token }) => flow.saveAs({ token }),
    importFile: async () => {
      const source = await flow.pickImport();
      if (source !== null) showImportDialog(source);
    },
    pickProject: () => flow.pickProject(),
    ...(links ? { linked: links } : {}),
  };
  model.commands.workspace.provideFiles(service);
  // A save writes the file and, with it, what the page keeps for a reload: nothing may still be waiting there.
  const offSaving = flow.subscribe(() => {
    if (flow.getSavingSince() !== null) flushSessionDocument();
  });
  // The window asks before it closes; the flow answers after the "save changes?" question.
  const offClose = bridge.onCloseRequest(() => {
    flushSessionDocument();
    return flow.closeRequest();
  });

  const services: FileServices = {
    flow,
    autosave,
    links,
    run: (command, source = "ui") =>
      runFileCommand({ commands: model.commands, notices: fileNotices, text, log: (line) => console.warn(line) }, command, source),
  };
  cached = {
    model,
    session,
    services,
    off: () => {
      offClose();
      offSaving();
      offModelTrouble();
      offReady();
      if (links) window.removeEventListener("focus", links.focused);
      links?.dispose();
      model.commands.workspace.provideFiles(null);
      autosave.stop();
      flow.dispose();
    },
  };
  return services;
}

/** The file state of the document for the title bar and the dialogs; the unsaved dot comes from the document store. */
export function useFileState(flow: FileFlow | null): FileState {
  return useSyncExternalStore(flow ? flow.subscribe : noSubscribe, flow ? flow.getState : () => noFile);
}

/** Since when a save has been at work (performance.now), null when none is. */
export function useSavingSince(flow: FileFlow | null): number | null {
  return useSyncExternalStore(flow ? flow.subscribe : noSubscribe, flow ? flow.getSavingSince : () => null);
}

/** What is known about the files of the linked parts (link-watch.ts). */
export function useLinkWatch(links: LinkWatch | null): LinkWatchState {
  return useSyncExternalStore(links ? links.subscribe : noSubscribe, links ? links.getState : () => nothingWatched);
}

const noSubscribe = () => () => undefined;
