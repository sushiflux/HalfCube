// IPC of the file function: the page asks to open, save or release a file, and answers the close question. Like
// updates-ipc.ts, only the main frame of the program's own page may call, and every argument is validated here again
// (the preload's coercion is not a boundary). The page never sends a path, only the opaque tokens issued here.
import { ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import {
  IPC_FILES_CLOSE_ACK,
  IPC_FILES_CLOSE_ANSWER,
  IPC_FILES_OPEN,
  IPC_FILES_OPEN_MESH,
  IPC_FILES_RELEASE,
  IPC_FILES_SAVE,
  type DialogLabels,
  type FileOpenResult,
  type FileSaveResult,
  type MeshOpenRequest,
  type MeshOpenResult,
} from "../../../app/src/files/types.ts";
import { MAX_DOCUMENT_LINKS, MAX_LINK_DOCUMENT_ID_CHARS, MAX_LINK_FILE_NAME_CHARS, MAX_LINK_FOLDER_CHARS } from "../../../app/src/engine/generated/protocol.ts";
import {
  IPC_SOURCES_FOLDERS,
  IPC_SOURCES_LOOK,
  IPC_SOURCES_OPEN,
  IPC_SOURCES_READ,
  IPC_SOURCES_REMEMBER,
  type SourceFoldersRequest,
  type SourceLink,
  type SourceLookRequest,
  type SourceRememberRequest,
} from "../../../app/src/files/source-types.ts";
import type { CloseGuard } from "./close-guard.ts";
import type { FileService, OpenRequest, SaveRequest } from "./file-service.ts";
import type { UserInput } from "./user-input.ts";

export type Frame = { url: string; parent: unknown } | null;

export interface FilesIpcOptions {
  service: FileService;
  guard: CloseGuard;
  /** Told what the user does in the windows. */
  input: Pick<UserInput, "event">;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  /** Largest byte count the page may hand over for saving. */
  maxFileBytes: number;
  log: (line: string) => void;
}

export interface FilesIpcHandle {
  /** Puts a window under the close guard and releases its tokens and locks when it is gone. */
  attachWindow(win: BrowserWindow): void;
}

const TOKEN = /^[0-9a-f]{32}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_TEXT = 200;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

export function refuseUnknownKeys(what: string, value: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new TypeError(`${what}: unknown field "${key}".`);
}

export function parseToken(what: string, value: unknown): string {
  if (typeof value !== "string" || !TOKEN.test(value)) throw new TypeError(`${what}: not a file token.`);
  return value;
}

export function parseFlag(what: string, value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError(`${what}: a boolean is expected.`);
  return value;
}

export function parseText(what: string, value: unknown, maxLength: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength || CONTROL.test(value)) {
    throw new TypeError(`${what}: a short text without control characters is expected.`);
  }
  return value;
}

function parseLabels(value: unknown): DialogLabels | undefined {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) throw new TypeError("labels: an object is expected.");
  refuseUnknownKeys("labels", value, ["title", "filterName", "importFilterName"]);
  const labels: DialogLabels = {};
  if (value.title !== undefined) labels.title = parseText("labels.title", value.title, MAX_TEXT);
  if (value.filterName !== undefined) labels.filterName = parseText("labels.filterName", value.filterName, MAX_TEXT);
  if (value.importFilterName !== undefined) labels.importFilterName = parseText("labels.importFilterName", value.importFilterName, MAX_TEXT);
  return labels;
}

/** A file name only: no folder part, so the page cannot steer the dialog's folder or name a path. */
function parseSuggestedName(value: unknown): string {
  const name = parseText("suggestedName", value, MAX_TEXT);
  if (/[\\/:]/.test(name) || name === "." || name === "..") throw new TypeError("suggestedName: a file name without a folder is expected.");
  return name;
}

export function parseOpenRequest(raw: unknown): OpenRequest {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) throw new TypeError("open: an object is expected.");
  refuseUnknownKeys("open", raw, ["token", "force", "labels", "importOnly", "projectOnly"]);
  const request: OpenRequest = {};
  if (raw.token !== undefined) request.token = parseToken("open.token", raw.token);
  if (raw.force !== undefined) request.force = parseFlag("open.force", raw.force);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  if (request.force === true && request.token === undefined) throw new TypeError("open.force: needs the token of a \"locked\" answer.");
  if (raw.importOnly !== undefined) request.importOnly = parseFlag("open.importOnly", raw.importOnly);
  if (request.importOnly === true && request.token !== undefined) throw new TypeError("open.importOnly: not together with a token.");
  if (raw.projectOnly !== undefined) request.projectOnly = parseFlag("open.projectOnly", raw.projectOnly);
  if (request.projectOnly === true && (request.token !== undefined || request.importOnly === true)) throw new TypeError("open.projectOnly: not together with a token or importOnly.");
  return request;
}

export function parseMeshOpenRequest(raw: unknown): MeshOpenRequest {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) throw new TypeError("openMesh: an object is expected.");
  refuseUnknownKeys("openMesh", raw, ["labels"]);
  const labels = parseLabels(raw.labels);
  return labels ? { labels } : {};
}

export function parseSaveRequest(raw: unknown, maxFileBytes: number): SaveRequest {
  if (!isPlainObject(raw)) throw new TypeError("save: an object is expected.");
  refuseUnknownKeys("save", raw, ["token", "saveAs", "bytes", "suggestedName", "force", "labels"]);
  const token = raw.token === null ? null : parseToken("save.token", raw.token);
  const saveAs = parseFlag("save.saveAs", raw.saveAs);
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("save.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength > maxFileBytes) throw new TypeError(`save.bytes: more than ${maxFileBytes} bytes.`);
  const request: SaveRequest = { token, saveAs, bytes: raw.bytes };
  if (raw.suggestedName !== undefined) request.suggestedName = parseSuggestedName(raw.suggestedName);
  if (raw.force !== undefined) request.force = parseFlag("save.force", raw.force);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  return request;
}

// ---- the files of linked parts (app/src/files/source-types.ts). No message here repeats a value: a folder or a file name never gets into the log.

/** The form only. Whether the names are usable is for source-path.ts, so one bad link does not keep the others from an answer. */
function parseSourceLink(what: string, value: unknown): SourceLink {
  if (!isPlainObject(value)) throw new TypeError(`${what}: an object is expected.`);
  for (const key of Object.keys(value)) if (key !== "document" && key !== "file" && key !== "folder") throw new TypeError(`${what}: an unknown field.`);
  // The limits count characters, a text two units for some of them.
  const text = (field: string, x: unknown, maxChars: number): string => {
    if (typeof x !== "string" || x.length > 2 * maxChars) throw new TypeError(`${what}.${field}: a text of at most ${maxChars} characters is expected.`);
    return x;
  };
  const link: SourceLink = { document: text("document", value.document, MAX_LINK_DOCUMENT_ID_CHARS), file: text("file", value.file, MAX_LINK_FILE_NAME_CHARS) };
  if (value.folder !== undefined) link.folder = text("folder", value.folder, MAX_LINK_FOLDER_CHARS);
  return link;
}

function parseList<T>(what: string, value: unknown, parse: (what: string, item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > MAX_DOCUMENT_LINKS) throw new TypeError(`${what}: a list of at most ${MAX_DOCUMENT_LINKS} entries is expected.`);
  return value.map((item: unknown) => parse(what, item));
}

const parseTokenOrNull = (what: string, value: unknown): string | null => (value === null ? null : parseToken(what, value));

export function parseSourceLookRequest(raw: unknown): SourceLookRequest {
  if (!isPlainObject(raw)) throw new TypeError("look: an object is expected.");
  refuseUnknownKeys("look", raw, ["token", "links", "asked"]);
  return { token: parseTokenOrNull("look.token", raw.token), links: parseList("look.links", raw.links, parseSourceLink), asked: parseFlag("look.asked", raw.asked) };
}

export function parseSourceRememberRequest(raw: unknown): SourceRememberRequest {
  if (!isPlainObject(raw)) throw new TypeError("remember: an object is expected.");
  refuseUnknownKeys("remember", raw, ["source", "document", "digest"]);
  if (typeof raw.digest !== "string" || !/^[0-9a-f]{64}$/.test(raw.digest)) throw new TypeError("remember.digest: 64 lowercase hex characters are expected.");
  return { source: parseToken("remember.source", raw.source), document: parseText("remember.document", raw.document, 2 * MAX_LINK_DOCUMENT_ID_CHARS), digest: raw.digest };
}

export function parseSourceFoldersRequest(raw: unknown): SourceFoldersRequest {
  if (!isPlainObject(raw)) throw new TypeError("folders: an object is expected.");
  refuseUnknownKeys("folders", raw, ["token", "from", "files"]);
  const files = parseList("folders.files", raw.files, (what, item): SourceLink | { source: string } =>
    isPlainObject(item) && Object.keys(item).join() === "source" ? { source: parseToken(`${what}.source`, item.source) } : parseSourceLink(what, item),
  );
  return { token: parseTokenOrNull("folders.token", raw.token), ...(raw.from !== undefined ? { from: parseTokenOrNull("folders.from", raw.from) } : {}), files };
}

export function installFilesIpc(opts: FilesIpcOptions): FilesIpcHandle {
  const { service, guard } = opts;

  /** Throws for a request from anywhere but our own page; the promise of the caller then rejects. */
  const requireOwnPage = (channel: string, frame: Frame): void => {
    if (opts.isTrustedFrame(frame)) return;
    opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${frame?.url ?? "unbekannt"})`);
    throw new Error("Only the program's own page may use the files.");
  };
  /** Runs a validator and logs a refusal before it rethrows. */
  const validated = <T>(channel: string, parse: () => T): T => {
    try {
      return parse();
    } catch (error) {
      opts.log(`${channel} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  };

  ipcMain.handle(IPC_FILES_OPEN, async (event: IpcMainInvokeEvent, raw: unknown): Promise<FileOpenResult> => {
    requireOwnPage(IPC_FILES_OPEN, event.senderFrame);
    const request = validated(IPC_FILES_OPEN, () => parseOpenRequest(raw));
    return service.open(event.sender.id, request);
  });
  ipcMain.handle(IPC_FILES_OPEN_MESH, async (event: IpcMainInvokeEvent, raw: unknown): Promise<MeshOpenResult> => {
    requireOwnPage(IPC_FILES_OPEN_MESH, event.senderFrame);
    const request = validated(IPC_FILES_OPEN_MESH, () => parseMeshOpenRequest(raw));
    return service.openMesh(event.sender.id, request);
  });
  ipcMain.handle(IPC_FILES_SAVE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<FileSaveResult> => {
    requireOwnPage(IPC_FILES_SAVE, event.senderFrame);
    const request = validated(IPC_FILES_SAVE, () => parseSaveRequest(raw, opts.maxFileBytes));
    return service.save(event.sender.id, request);
  });
  ipcMain.handle(IPC_FILES_RELEASE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<void> => {
    requireOwnPage(IPC_FILES_RELEASE, event.senderFrame);
    const token = validated(IPC_FILES_RELEASE, () => parseToken("release", raw));
    await service.release(event.sender.id, token);
  });

  /** A request about the files of linked parts: the same checks, and an answer from the service. */
  const onSources = <T>(channel: string, parse: (raw: unknown) => T, answer: (ownerId: number, request: T) => Promise<unknown>): void =>
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, raw: unknown): Promise<unknown> => {
      requireOwnPage(channel, event.senderFrame);
      return answer(event.sender.id, validated(channel, () => parse(raw)));
    });
  onSources(IPC_SOURCES_LOOK, parseSourceLookRequest, (id, request) => service.lookAtSources(id, request));
  onSources(IPC_SOURCES_REMEMBER, parseSourceRememberRequest, (id, request) => service.rememberSource(id, request));
  onSources(IPC_SOURCES_FOLDERS, parseSourceFoldersRequest, (id, request) => service.sourceFolders(id, request));
  onSources(IPC_SOURCES_READ, (raw) => parseToken("read", raw), (id, source) => service.readSource(id, source));
  onSources(IPC_SOURCES_OPEN, (raw) => parseToken("open", raw), (id, source) => service.openSource(id, source));

  // The close question's answers are one-way messages from the page; a bad one is dropped, never thrown at the sender.
  const onCloseMessage = (channel: string, handle: (webContentsId: number, requestId: string, flag: boolean, keep: boolean) => void, withFlag: boolean) => {
    ipcMain.on(channel, (event: IpcMainEvent, requestId: unknown, flag: unknown, keep: unknown) => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} abgelehnt: Nachricht aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
        return;
      }
      if (
        typeof requestId !== "string" ||
        requestId.length === 0 ||
        requestId.length > 100 ||
        (withFlag && typeof flag !== "boolean") ||
        (keep !== undefined && typeof keep !== "boolean")
      ) {
        opts.log(`${channel} abgelehnt: ungültige Argumente`);
        return;
      }
      handle(event.sender.id, requestId, flag === true, keep === true);
    });
  };
  onCloseMessage(IPC_FILES_CLOSE_ACK, (id, requestId) => guard.onAck(id, requestId), false);
  // The optional third argument says "close, but nobody decided about the unsaved work": the autosave entries stay.
  onCloseMessage(IPC_FILES_CLOSE_ANSWER, (id, requestId, allow, keep) => guard.onAnswer(id, requestId, allow, keep), true);

  return {
    attachWindow(win) {
      const windowId = win.id;
      // Read once: the web contents are gone when "closed" arrives.
      const contentsId = win.webContents.id;
      let gone = false;
      win.webContents.on("input-event", (_event, input) => opts.input.event(contentsId, input));
      // A panel in a window of its own belongs to the same page, which makes the requests.
      win.webContents.on("did-create-window", (panel) => panel.webContents.on("input-event", (_event, input) => opts.input.event(contentsId, input)));
      win.webContents.on("render-process-gone", () => {
        gone = true;
        guard.abandon(windowId);
      });
      // A reload throws the page's close handler away, so its question can never be answered. Only a navigation of the
      // main frame to another document counts (not "#" or pushState changes).
      win.webContents.on("did-start-navigation", (details) => {
        if (details.isMainFrame && !details.isSameDocument) guard.drop(windowId);
      });
      win.webContents.on("unresponsive", () => guard.drop(windowId));
      win.on("close", (event) => {
        guard.onWindowClose(
          {
            id: windowId,
            close: () => win.close(),
            isDestroyed: () => win.isDestroyed(),
            webContents: {
              id: contentsId,
              isDestroyed: () => win.webContents.isDestroyed(),
              isGone: () => gone,
              send: (channel, requestId) => win.webContents.send(channel, requestId),
            },
          },
          () => event.preventDefault(),
        );
      });
      win.on("closed", () => {
        guard.forget(windowId);
        void service.releaseOwner(contentsId).catch((error: unknown) => opts.log(`Sperrdateien nicht freigegeben: ${error instanceof Error ? error.message : String(error)}`));
      });
    },
  };
}
