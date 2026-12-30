// IPC of saving a PDF (the sheet of a drawing). Like export-ipc.ts, only the main frame of the program's own page may call and every argument is validated here
// again (the preload's coercion is not a boundary). The page never sends a path: it names at most a file name to suggest; the system's save dialog is the only way to a
// file, the extension is .pdf, a file over MAX_PDF_BYTES is not written, and the target is either the old file or the complete new one.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { basename, dirname } from "node:path";
import type { ExportError, ExportErrorCode } from "../../../app/src/files/export-types.ts";
import { IPC_PDF_SAVE, IPC_PDF_SHOW, MAX_PDF_BYTES, PDF_FILE_EXTENSION, type PdfSaveRequest, type PdfSaveResult, type PdfShowResult } from "../../../app/src/files/pdf-file-types.ts";
import type { DialogLabels, FileErrorCode } from "../../../app/src/files/types.ts";
import { parseLabels, parseSuggestedName, pickSaveTarget } from "./export-ipc.ts";
import { classifyWriteError, writeFileAtomically, type FsPort, type SystemPort } from "./file-service.ts";
import { isPlainObject, refuseUnknownKeys, type Frame } from "./files-ipc.ts";

/** The write failure codes of the file function, as the export names them (a PDF is written like an export file). */
const WRITE_CODE: Partial<Record<FileErrorCode, ExportErrorCode>> = {
  "HC-FILE-010": "HC-EXPORT-001",
  "HC-FILE-011": "HC-EXPORT-002",
  "HC-FILE-012": "HC-EXPORT-003",
  "HC-FILE-013": "HC-EXPORT-004",
  "HC-FILE-014": "HC-EXPORT-005",
};

const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

/** A request that passed the checks of parsePdfSaveRequest. */
export function parsePdfSaveRequest(raw: unknown, maxBytes: number): PdfSaveRequest {
  if (!isPlainObject(raw)) throw new TypeError("pdfSave: an object is expected.");
  refuseUnknownKeys("pdfSave", raw, ["bytes", "suggestedName", "labels"]);
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("pdfSave.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength === 0) throw new TypeError("pdfSave.bytes: the file is empty.");
  if (raw.bytes.byteLength > maxBytes) throw new TypeError(`pdfSave.bytes: more than ${maxBytes} bytes.`);
  // The frame of the format, so a page cannot put anything else behind ".pdf".
  const { bytes } = raw;
  if (!/^%PDF-1\.[0-7]/.test(latin1(bytes.subarray(0, 8))) || !/%%EOF\r?\n?$/.test(latin1(bytes.subarray(Math.max(0, bytes.byteLength - 16))))) {
    throw new TypeError("pdfSave.bytes: a PDF file starts with \"%PDF-1.\" and ends with \"%%EOF\".");
  }
  const request: PdfSaveRequest = { bytes };
  if (raw.suggestedName !== undefined) request.suggestedName = parseSuggestedName(raw.suggestedName);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  return request;
}

/** The native save dialog; null when the user cancels. */
export interface PdfDialogPort {
  save(ownerId: number, options: { labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
}

/** Opening a saved file or its folder; `openPath` answers with an error text, empty when it worked. */
export interface PdfShellPort {
  openPath(path: string): Promise<string>;
  showItem(path: string): void;
}

export interface PdfServiceOptions {
  shell?: PdfShellPort;
  fs: FsPort;
  system: SystemPort;
  dialogs: PdfDialogPort;
  log: (line: string) => void;
}

export class PdfFileService {
  private readonly options: PdfServiceOptions;
  private lastDir: string | undefined;
  /** The file each window saved last: the only one it may open. The page never names a path. */
  private readonly saved = new Map<number, string>();
  /** The windows whose dialog is open: a second request from the same window is refused while it is. */
  private readonly asking = new Set<number>();

  constructor(options: PdfServiceOptions) {
    this.options = options;
  }

  async show(ownerId: number, target: unknown): Promise<PdfShowResult> {
    if (target !== "file" && target !== "folder") throw new TypeError("pdfShow: \"file\" or \"folder\" is expected.");
    const path = this.saved.get(ownerId);
    const { shell } = this.options;
    if (path === undefined || !shell) return { ok: false, message: "No PDF was saved in this window." };
    if (target === "folder") {
      shell.showItem(path);
      return { ok: true };
    }
    const failure = await shell.openPath(path);
    return failure === "" ? { ok: true } : { ok: false, message: failure };
  }

  async save(ownerId: number, request: PdfSaveRequest): Promise<PdfSaveResult> {
    if (this.asking.has(ownerId)) throw new Error("A PDF is already waiting for the user's choice in this window.");
    this.asking.add(ownerId);
    try {
      return await this.write(ownerId, request);
    } finally {
      this.asking.delete(ownerId);
    }
  }

  private async write(ownerId: number, request: PdfSaveRequest): Promise<PdfSaveResult> {
    const { dialogs, fs, system, log } = this.options;
    const target = await pickSaveTarget({
      ask: (defaultPath) => dialogs.save(ownerId, { labels: request.labels, defaultPath }),
      fs,
      extension: PDF_FILE_EXTENSION,
      lastDir: this.lastDir,
      suggestedName: request.suggestedName,
      what: "PDF-Export",
      log,
    });
    if (target.kind === "cancelled") return target;
    const { path } = target;
    if (target.kind === "refused") return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: target.reason, path } };
    try {
      await writeFileAtomically({ fs, system }, path, request.bytes);
    } catch (error) {
      const failure = classifyWriteError(error);
      const code = WRITE_CODE[failure.code] ?? "HC-EXPORT-005";
      log(`PDF-Export fehlgeschlagen (${code}, ${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      const exportError: ExportError = { code, systemCode: failure.systemCode, systemText: failure.systemText, path };
      return { kind: "error", error: exportError };
    }
    this.lastDir = dirname(path);
    this.saved.set(ownerId, path);
    return { kind: "saved", displayName: basename(path), displayPath: path };
  }
}

export interface PdfIpcOptions {
  service: PdfFileService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
}

export function installPdfIpc(opts: PdfIpcOptions): void {
  ipcMain.handle(IPC_PDF_SAVE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<PdfSaveResult> => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      opts.log(`${IPC_PDF_SAVE} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
      throw new Error("Only the program's own page may save PDF files.");
    }
    let request: PdfSaveRequest;
    try {
      request = parsePdfSaveRequest(raw, MAX_PDF_BYTES);
    } catch (error) {
      opts.log(`${IPC_PDF_SAVE} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    return opts.service.save(event.sender.id, request);
  });
  ipcMain.handle(IPC_PDF_SHOW, async (event: IpcMainInvokeEvent, raw: unknown): Promise<PdfShowResult> => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      opts.log(`${IPC_PDF_SHOW} abgelehnt: Anfrage aus einem fremden Frame`);
      throw new Error("Only the program's own page may open a PDF.");
    }
    return opts.service.show(event.sender.id, raw);
  });
}
