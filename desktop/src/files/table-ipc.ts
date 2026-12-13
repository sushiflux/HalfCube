// IPC of the table files (CSV): the parameter dialog saves its table to a CSV file and reads one back. Like export-ipc.ts, only the main frame of the program's own
// page may call and every argument is validated here again (the preload's coercion is not a boundary). The page never sends a path: a save names at most a file name to
// suggest, an open names nothing; the system's own dialog is the only way to a file, the extension is .csv (or .txt for reading), and a file over MAX_TABLE_BYTES is
// neither written nor read (a file that grew since its size was checked is cut at the limit while reading, never read whole). The errors carry the file's name only,
// never its folder.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import type { ExportError, ExportErrorCode } from "../../../app/src/files/export-types.ts";
import {
  IPC_TABLE_OPEN,
  IPC_TABLE_SAVE,
  MAX_TABLE_BYTES,
  TABLE_FILE_EXTENSION,
  type TableOpenRequest,
  type TableOpenResult,
  type TableSaveRequest,
  type TableSaveResult,
} from "../../../app/src/files/table-file-types.ts";
import type { DialogLabels, FileError, FileErrorCode } from "../../../app/src/files/types.ts";
import { isUnsafeTarget, parseLabels, parseSuggestedName, withExportExtension } from "./export-ipc.ts";
import { classifyWriteError, errorCode, errorText, writeFileAtomically, type FsPort, type SystemPort } from "./file-service.ts";
import { isPlainObject, refuseUnknownKeys, type Frame } from "./files-ipc.ts";

/** The extensions a table file may be read with. */
const READ_EXTENSIONS: readonly string[] = [TABLE_FILE_EXTENSION, ".txt"];

/** The write failure codes of the file function, as the export names them (a table is written like an export file). */
const WRITE_CODE: Partial<Record<FileErrorCode, ExportErrorCode>> = {
  "HC-FILE-010": "HC-EXPORT-001",
  "HC-FILE-011": "HC-EXPORT-002",
  "HC-FILE-012": "HC-EXPORT-003",
  "HC-FILE-013": "HC-EXPORT-004",
  "HC-FILE-014": "HC-EXPORT-005",
};

/** A request that passed the checks of parseTableSaveRequest. */
export function parseTableSaveRequest(raw: unknown, maxBytes: number): TableSaveRequest {
  if (!isPlainObject(raw)) throw new TypeError("tableSave: an object is expected.");
  refuseUnknownKeys("tableSave", raw, ["bytes", "suggestedName", "labels"]);
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("tableSave.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength === 0) throw new TypeError("tableSave.bytes: the file is empty.");
  if (raw.bytes.byteLength > maxBytes) throw new TypeError(`tableSave.bytes: more than ${maxBytes} bytes.`);
  // The bytes must be what the extension says: UTF-8 text without NUL characters, so a page cannot put anything else behind ".csv".
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw.bytes);
    if (text.includes("\u0000")) throw new Error("NUL");
  } catch {
    throw new TypeError("tableSave.bytes: a CSV file is UTF-8 text without NUL characters.");
  }
  const request: TableSaveRequest = { bytes: raw.bytes };
  if (raw.suggestedName !== undefined) request.suggestedName = parseSuggestedName(raw.suggestedName);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  return request;
}

export function parseTableOpenRequest(raw: unknown): TableOpenRequest {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) throw new TypeError("tableOpen: an object is expected.");
  refuseUnknownKeys("tableOpen", raw, ["labels"]);
  const labels = parseLabels(raw.labels);
  return labels ? { labels } : {};
}

/** The native dialogs for table files; null when the user cancels. */
export interface TableDialogPort {
  open(ownerId: number, options: { labels?: DialogLabels; defaultDir?: string }): Promise<string | null>;
  save(ownerId: number, options: { labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
}

export interface TableServiceOptions {
  fs: FsPort;
  system: SystemPort;
  dialogs: TableDialogPort;
  maxBytes: number;
  log: (line: string) => void;
}

export class TableFileService {
  private readonly options: TableServiceOptions;
  private lastDir: string | undefined;
  /** The windows whose dialog is open: a second request from the same window is refused while it is. */
  private readonly asking = new Set<number>();

  constructor(options: TableServiceOptions) {
    this.options = options;
  }

  private async exclusive<T>(ownerId: number, work: () => Promise<T>): Promise<T> {
    if (this.asking.has(ownerId)) throw new Error("A table file is already waiting for the user's choice in this window.");
    this.asking.add(ownerId);
    try {
      return await work();
    } finally {
      this.asking.delete(ownerId);
    }
  }

  save(ownerId: number, request: TableSaveRequest): Promise<TableSaveResult> {
    return this.exclusive(ownerId, () => this.write(ownerId, request));
  }

  open(ownerId: number, request: TableOpenRequest): Promise<TableOpenResult> {
    return this.exclusive(ownerId, () => this.read(ownerId, request));
  }

  private async write(ownerId: number, request: TableSaveRequest): Promise<TableSaveResult> {
    const { dialogs, fs, system, log } = this.options;
    const name = request.suggestedName === undefined ? "" : withExportExtension(request.suggestedName, TABLE_FILE_EXTENSION);
    let defaultPath = this.lastDir !== undefined ? join(this.lastDir, name) : name === "" ? undefined : name;
    let path: string;
    for (;;) {
      const picked = await dialogs.save(ownerId, { labels: request.labels, defaultPath });
      if (picked === null) return { kind: "cancelled" };
      if (!isAbsolute(picked)) {
        log(`Tabellen-Export abgelehnt: das Speichern-Fenster nannte keinen vollständigen Pfad (${picked})`);
        return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: "The chosen target is not a full path.", path: picked } };
      }
      path = withExportExtension(picked, TABLE_FILE_EXTENSION);
      if (isUnsafeTarget(path)) {
        log(`Tabellen-Export abgelehnt: das Ziel ist kein gewöhnlicher Dateiname (${path})`);
        return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: "The chosen name is a device name or a stream name.", path } };
      }
      // The dialog's overwrite question covered the name the user typed; a name with the extension appended is another file that may exist: ask again with it.
      if (path === picked || !(await this.exists(path))) break;
      defaultPath = path;
    }
    try {
      await writeFileAtomically({ fs, system }, path, request.bytes);
    } catch (error) {
      const failure = classifyWriteError(error);
      const code = WRITE_CODE[failure.code] ?? "HC-EXPORT-005";
      log(`Tabellen-Export fehlgeschlagen (${code}, ${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      const exportError: ExportError = { code, systemCode: failure.systemCode, systemText: failure.systemText, path };
      return { kind: "error", error: exportError };
    }
    this.lastDir = dirname(path);
    return { kind: "saved", displayName: basename(path), displayPath: path };
  }

  private async read(ownerId: number, request: TableOpenRequest): Promise<TableOpenResult> {
    const { dialogs, fs, maxBytes } = this.options;
    const path = await dialogs.open(ownerId, { labels: request.labels, defaultDir: this.lastDir });
    if (path === null) return { kind: "cancelled" };
    const name = basename(path);
    const failed = (code: FileErrorCode, systemCode: string, systemText: string, extra: Partial<FileError> = {}): TableOpenResult => ({
      kind: "error",
      error: { code, systemCode, systemText: systemText.replaceAll(path, name), path: name, ...extra },
    });
    // Only text files are read, whatever the dialog let the user type.
    if (!READ_EXTENSIONS.includes(extname(path).toLowerCase())) return failed("HC-FILE-001", "", `Only ${READ_EXTENSIONS.join(" and ")} files can be read here.`);
    try {
      const info = await fs.stat(path);
      if (!info.isFile) return failed("HC-FILE-001", "EISDIR", "The chosen path is not a file.");
      if (info.size > maxBytes) return failed("HC-FILE-002", "", `The file has ${info.size} bytes; at most ${maxBytes} bytes can be opened.`, { size: info.size, maxSize: maxBytes });
      // limit + 1 bytes at most: a file that grew since the size check is refused here, not after it filled the memory.
      const bytes = await fs.readFile(path, maxBytes + 1);
      if (bytes.byteLength > maxBytes) return failed("HC-FILE-002", "", `The file has more than ${maxBytes} bytes; at most ${maxBytes} bytes can be opened.`, { size: bytes.byteLength, maxSize: maxBytes });
      this.lastDir = dirname(path);
      return { kind: "opened", displayName: name, bytes };
    } catch (error) {
      return failed("HC-FILE-001", errorCode(error), errorText(error));
    }
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await this.options.fs.stat(path);
      return true;
    } catch {
      // Not there, or not readable: either way the write that follows reports a real problem with its own code.
      return false;
    }
  }
}

export interface TableIpcOptions {
  service: TableFileService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
}

export function installTableIpc(opts: TableIpcOptions): void {
  const { service } = opts;
  const own = (channel: string, frame: Frame): void => {
    if (opts.isTrustedFrame(frame)) return;
    opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${frame?.url ?? "unbekannt"})`);
    throw new Error("Only the program's own page may use table files.");
  };
  const validated = <T>(channel: string, parse: () => T): T => {
    try {
      return parse();
    } catch (error) {
      opts.log(`${channel} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  };
  ipcMain.handle(IPC_TABLE_SAVE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<TableSaveResult> => {
    own(IPC_TABLE_SAVE, event.senderFrame);
    return service.save(event.sender.id, validated(IPC_TABLE_SAVE, () => parseTableSaveRequest(raw, MAX_TABLE_BYTES)));
  });
  ipcMain.handle(IPC_TABLE_OPEN, async (event: IpcMainInvokeEvent, raw: unknown): Promise<TableOpenResult> => {
    own(IPC_TABLE_OPEN, event.senderFrame);
    return service.open(event.sender.id, validated(IPC_TABLE_OPEN, () => parseTableOpenRequest(raw)));
  });
}
