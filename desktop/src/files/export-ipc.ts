// IPC of the export function: the page hands over the bytes of an export file and asks to save them; the main process shows the
// system's save dialog (filtered to the format), writes the file and answers. Like files-ipc.ts, only the main frame of the
// program's own page may call, and every argument is validated here again (the preload's coercion is not a boundary).
//
// The page never sends a path. It names a format from a fixed table and may suggest a file name without any folder part;
// the extension is the table's, appended when the user typed another one. Nothing is written without the user's choice in
// the dialog, and only into a file that ends in the format's extension.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import {
  EXPORT_FORMATS,
  IPC_EXPORT_SAVE,
  isBidiControl,
  isExportFormat,
  type ExportError,
  type ExportErrorCode,
  type ExportFormatId,
  type ExportSaveResult,
} from "../../../app/src/files/export-types.ts";
import type { DialogLabels, FileErrorCode } from "../../../app/src/files/types.ts";
import { classifyWriteError, writeFileAtomically, type FsPort, type SystemPort } from "./file-service.ts";
import { isPlainObject, parseText, refuseUnknownKeys, type Frame } from "./files-ipc.ts";

const MAX_TEXT = 200;
/** What Windows refuses in a file name, plus the folder separators: a suggested name holds none of them. */
const NAME_FORBIDDEN = /[\\/:*?"<>|]/;
/** Names Windows treats as a device whatever the extension ("CON.csv" is the console), also with the superscript digits it accepts. */
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;

/** A request that passed the checks of parseExportRequest. */
export interface ExportRequest {
  format: ExportFormatId;
  bytes: Uint8Array;
  suggestedName?: string;
  labels?: DialogLabels;
}

export function parseLabels(value: unknown): DialogLabels | undefined {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) throw new TypeError("labels: an object is expected.");
  refuseUnknownKeys("labels", value, ["title", "filterName"]);
  const labels: DialogLabels = {};
  if (value.title !== undefined) labels.title = parseText("labels.title", value.title, MAX_TEXT);
  if (value.filterName !== undefined) labels.filterName = parseText("labels.filterName", value.filterName, MAX_TEXT);
  return labels;
}

/** A file name only: no folder part and none of the characters a file name cannot hold. */
export function parseSuggestedName(value: unknown): string {
  const name = parseText("suggestedName", value, MAX_TEXT);
  if (NAME_FORBIDDEN.test(name) || Array.from(name).some((ch) => isBidiControl(ch.codePointAt(0) ?? 0)) || name === "." || name === "..") throw new TypeError("suggestedName: a file name without a folder is expected.");
  return name;
}

/** The bytes must be what the format says they are, so a page cannot put anything else behind the extension. */
function checkContent(format: ExportFormatId, bytes: Uint8Array): void {
  switch (format) {
    case "bom-csv": {
      try {
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        if (text.includes("\u0000")) throw new Error("NUL");
      } catch {
        throw new TypeError("bytes: a CSV file is UTF-8 text without NUL characters.");
      }
    }
  }
}

export function parseExportRequest(raw: unknown, maxBytes: number): ExportRequest {
  if (!isPlainObject(raw)) throw new TypeError("export: an object is expected.");
  refuseUnknownKeys("export", raw, ["format", "bytes", "suggestedName", "labels"]);
  if (!isExportFormat(raw.format)) throw new TypeError("export.format: not a known format.");
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("export.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength === 0) throw new TypeError("export.bytes: the file is empty.");
  if (raw.bytes.byteLength > maxBytes) throw new TypeError(`export.bytes: more than ${maxBytes} bytes.`);
  checkContent(raw.format, raw.bytes);
  const request: ExportRequest = { format: raw.format, bytes: raw.bytes };
  if (raw.suggestedName !== undefined) request.suggestedName = parseSuggestedName(raw.suggestedName);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  return request;
}

/** The native save dialog; null when the user cancels. */
export interface ExportDialogPort {
  save(ownerId: number, options: { format: ExportFormatId; labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
}

export interface ExportServiceOptions {
  fs: FsPort;
  system: SystemPort;
  dialogs: ExportDialogPort;
  log: (line: string) => void;
}

/** The write failure codes of the file function, as the export names them. */
const WRITE_CODE: Partial<Record<FileErrorCode, ExportErrorCode>> = {
  "HC-FILE-010": "HC-EXPORT-001",
  "HC-FILE-011": "HC-EXPORT-002",
  "HC-FILE-012": "HC-EXPORT-003",
  "HC-FILE-013": "HC-EXPORT-004",
  "HC-FILE-014": "HC-EXPORT-005",
};

/** The path with the extension of the format: the dialog adds it on some systems and not on others, and a typed other one does not count. */
export function withExportExtension(path: string, extension: string): string {
  return extname(path).toLowerCase() === extension ? path : `${path}${extension}`;
}

/**
 * True when the chosen target cannot be a plain file of the system: on Windows a device name (CON, NUL, COM1 ... with any extension), a name with a
 * colon (an alternate data stream "x.csv:evil" would hide the data in a stream of another file) or a device path (the \\.\ and \\?\ prefixes).
 */
export function isUnsafeTarget(path: string, windows: boolean = process.platform === "win32"): boolean {
  if (!windows) return false;
  if (/^[\\/]{2}[.?][\\/]/.test(path)) return true;
  const name = basename(path);
  if (name.includes(":")) return true;
  const stem = (name.split(".")[0] ?? "").replace(/ +$/, "");
  return WINDOWS_DEVICE.test(stem);
}

export class ExportService {
  private readonly options: ExportServiceOptions;
  private lastDir: string | undefined;
  /** The windows whose save dialog is open: a second request from the same window is refused while it is. */
  private readonly asking = new Set<number>();

  constructor(options: ExportServiceOptions) {
    this.options = options;
  }

  async save(ownerId: number, request: ExportRequest): Promise<ExportSaveResult> {
    if (this.asking.has(ownerId)) throw new Error("An export is already waiting for the user's choice in this window.");
    this.asking.add(ownerId);
    try {
      return await this.write(ownerId, request);
    } finally {
      this.asking.delete(ownerId);
    }
  }

  private async write(ownerId: number, request: ExportRequest): Promise<ExportSaveResult> {
    const { dialogs, fs, system, log } = this.options;
    const extension = EXPORT_FORMATS[request.format].extension;
    const name = request.suggestedName === undefined ? "" : withExportExtension(request.suggestedName, extension);
    let defaultPath = this.lastDir !== undefined ? join(this.lastDir, name) : name === "" ? undefined : name;
    let path: string;
    for (;;) {
      const picked = await dialogs.save(ownerId, { format: request.format, labels: request.labels, defaultPath });
      if (picked === null) return { kind: "cancelled" };
      if (!isAbsolute(picked)) {
        log(`Export abgelehnt: das Speichern-Fenster nannte keinen vollständigen Pfad (${picked})`);
        return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: "The chosen target is not a full path.", path: picked } };
      }
      path = withExportExtension(picked, extension);
      if (isUnsafeTarget(path)) {
        log(`Export abgelehnt: das Ziel ist kein gewöhnlicher Dateiname (${path})`);
        return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: "The chosen name is a device name or a stream name.", path } };
      }
      // The dialog's overwrite question covered the name the user typed. When the extension is appended the file we would write is
      // another one and may exist: the dialog is asked again with that name, so the system asks about the real target.
      if (path === picked || !(await this.exists(path))) break;
      defaultPath = path;
    }
    try {
      await writeFileAtomically({ fs, system }, path, request.bytes);
    } catch (error) {
      const failure = classifyWriteError(error);
      const code = WRITE_CODE[failure.code] ?? "HC-EXPORT-005";
      log(`Export fehlgeschlagen (${code}, ${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      const exportError: ExportError = { code, systemCode: failure.systemCode, systemText: failure.systemText, path };
      return { kind: "error", error: exportError };
    }
    this.lastDir = dirname(path);
    return { kind: "saved", displayName: basename(path), displayPath: path };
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

export interface ExportIpcOptions {
  service: ExportService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  /** Largest byte count the page may hand over. */
  maxBytes: number;
  log: (line: string) => void;
}

export function installExportIpc(opts: ExportIpcOptions): void {
  ipcMain.handle(IPC_EXPORT_SAVE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<ExportSaveResult> => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      opts.log(`${IPC_EXPORT_SAVE} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
      throw new Error("Only the program's own page may export files.");
    }
    let request: ExportRequest;
    try {
      request = parseExportRequest(raw, opts.maxBytes);
    } catch (error) {
      opts.log(`${IPC_EXPORT_SAVE} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    return opts.service.save(event.sender.id, request);
  });
}
