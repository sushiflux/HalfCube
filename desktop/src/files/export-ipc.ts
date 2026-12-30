// IPC of the export function: the page hands over the bytes of an export file and asks to save them; the main process shows the
// system's save dialog (filtered to the format), writes the file and answers. Like files-ipc.ts, only the main frame of the
// program's own page may call, and every argument is validated here again (the preload's coercion is not a boundary).
//
// The page never sends a path. It names a format from a fixed table and may suggest a file name without any folder part;
// the extension is the table's, appended when the user typed another one. Nothing is written without the user's choice in
// the dialog, and only into a file that ends in the format's extension.
//
// Several files at once go into one folder the user chooses. The page names them before that dialog opens; afterwards it can only say which of
// these files comes next, never another name, and each is written once.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { isUtf8 } from "node:buffer";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import {
  EXPORT_FORMATS,
  IPC_EXPORT_CHOOSE_FOLDER,
  IPC_EXPORT_SAVE,
  IPC_EXPORT_SAVE_PART,
  MAX_FOLDER_EXPORT_FILES,
  isBidiControl,
  isExportFormat,
  type ExportError,
  type ExportErrorCode,
  type ExportFolderResult,
  type ExportFormatId,
  type ExportPartResult,
  type ExportSaveResult,
} from "../../../app/src/files/export-types.ts";
import { checkSheetSvg } from "../../../app/src/drawing/svg/check.ts";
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

/** A request that passed the checks of parseFolderRequest: the names carry the extension. */
export interface FolderRequest {
  format: ExportFormatId;
  names: string[];
  labels?: DialogLabels;
}

/** A request that passed the checks of parsePartRequest. */
export interface PartRequest {
  ticket: string;
  index: number;
  bytes: Uint8Array;
  replace: boolean;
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

/**
 * True when the bytes are UTF-8 text without NUL characters. Both are checked on the bytes (the validator and the search are native), so no
 * string of the size of the file, up to 256 MiB, is made just to look at it.
 */
function isText(bytes: Uint8Array): boolean {
  return isUtf8(bytes) && bytes.indexOf(0) === -1;
}

/** The first or last bytes of a file as text, one character per byte: all that the frame of a text format needs, and cheap whatever the file's size. */
const HEAD_BYTES = 256;
const TAIL_BYTES = 64;
const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

const startsWith = (bytes: Uint8Array, ascii: string): boolean => bytes.byteLength >= ascii.length && Array.from(ascii).every((ch, i) => bytes[i] === ch.charCodeAt(0));

/**
 * The bytes must be what the format says they are, so a page cannot put anything else behind the extension. A check of the frame of the format, not a
 * full reader: the engine wrote the file, the main process only makes sure a text format is text and a binary one has its signature and size.
 */
function checkContent(format: ExportFormatId, bytes: Uint8Array): void {
  switch (format) {
    case "bom-csv":
      if (!isText(bytes)) throw new TypeError("bytes: a CSV file is UTF-8 text without NUL characters.");
      return;
    case "obj":
      if (!isText(bytes)) throw new TypeError("bytes: an OBJ file is UTF-8 text without NUL characters.");
      return;
    case "dxf": {
      // The frame is the start and the end: the first group of the file opens a section, the last one is the end of the file.
      const head = latin1(bytes.subarray(0, HEAD_BYTES));
      const tail = latin1(bytes.subarray(Math.max(0, bytes.byteLength - TAIL_BYTES)));
      if (!isText(bytes) || !/^\s*0\r?\nSECTION\r?\n/.test(head) || !/\r?\nEOF\r?\n?$/.test(tail)) throw new TypeError("bytes: a DXF file is text from \"0 SECTION\" to \"0 EOF\".");
      return;
    }
    case "step":
      if (!startsWith(bytes, "ISO-10303-21;") || !isText(bytes)) throw new TypeError("bytes: a STEP file is text that starts with \"ISO-10303-21;\".");
      return;
    case "iges":
      // The start line of IGES: 80 columns, the section letter S in column 73.
      if (bytes.byteLength < 80 || bytes[72] !== "S".charCodeAt(0) || !isText(bytes)) throw new TypeError("bytes: an IGES file is text whose first line is a start line (S in column 73).");
      return;
    case "stl": {
      // Binary STL: an 80-byte header that does not start with "solid" (that is the text form), the triangle count, 50 bytes per triangle.
      const count = bytes.byteLength >= 84 ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true) : -1;
      if (count < 0 || startsWith(bytes, "solid") || bytes.byteLength !== 84 + 50 * count) throw new TypeError("bytes: a binary STL file has an 80-byte header, the triangle count and 50 bytes per triangle.");
      return;
    }
    case "png":
      if (!startsWith(bytes, "\u0089PNG\r\n\u001a\n")) throw new TypeError("bytes: a PNG file starts with its signature.");
      return;
    case "svg":
      // Not only the frame: an SVG file can carry scripts and links, so every element of it is checked against what the drawing writes.
      checkSheetSvg(bytes);
      return;
    case "3mf":
      if (!startsWith(bytes, "PK\u0003\u0004")) throw new TypeError("bytes: a 3MF file is a ZIP package.");
      return;
  }
}

function parseContent(format: ExportFormatId, bytes: unknown, maxBytes: number): Uint8Array {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("export.bytes: a Uint8Array is expected.");
  if (bytes.byteLength === 0) throw new TypeError("export.bytes: the file is empty.");
  // The smaller of the limit of the call and the one of the format (a table is never as large as a mesh).
  const limit = Math.min(maxBytes, EXPORT_FORMATS[format].maxBytes);
  if (bytes.byteLength > limit) throw new TypeError(`export.bytes: more than ${limit} bytes.`);
  checkContent(format, bytes);
  return bytes;
}

export function parseExportRequest(raw: unknown, maxBytes: number): ExportRequest {
  if (!isPlainObject(raw)) throw new TypeError("export: an object is expected.");
  refuseUnknownKeys("export", raw, ["format", "bytes", "suggestedName", "labels"]);
  if (!isExportFormat(raw.format)) throw new TypeError("export.format: not a known format.");
  const request: ExportRequest = { format: raw.format, bytes: parseContent(raw.format, raw.bytes, maxBytes) };
  if (raw.suggestedName !== undefined) request.suggestedName = parseSuggestedName(raw.suggestedName);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  return request;
}

/** The names of several files for one folder. Every one is checked before the user is asked for the folder. */
export function parseFolderRequest(raw: unknown, windows: boolean = process.platform === "win32"): FolderRequest {
  if (!isPlainObject(raw)) throw new TypeError("export: an object is expected.");
  refuseUnknownKeys("export", raw, ["format", "names", "labels"]);
  if (!isExportFormat(raw.format)) throw new TypeError("export.format: not a known format.");
  if (!Array.isArray(raw.names) || raw.names.length === 0 || raw.names.length > MAX_FOLDER_EXPORT_FILES) throw new TypeError(`export.names: from 1 to ${MAX_FOLDER_EXPORT_FILES} names are expected.`);
  const { extension } = EXPORT_FORMATS[raw.format];
  const seen = new Set<string>();
  const names = raw.names.map((value: unknown) => {
    const name = withExportExtension(parseSuggestedName(value), extension);
    if (isUnsafeTarget(name, windows)) throw new TypeError("export.names: a device name is not a file name.");
    // Many file systems take names that differ only in upper and lower case, or in how an accent is stored, for the same file.
    const same = name.normalize("NFC").toLowerCase();
    if (seen.has(same)) throw new TypeError("export.names: two files have the same name.");
    seen.add(same);
    return name;
  });
  const labels = parseLabels(raw.labels);
  return { format: raw.format, names, ...(labels ? { labels } : {}) };
}

/** Which of the files of a chosen folder, and its content; what the content has to be is known by the choice (`format`). */
export function parsePartRequest(raw: unknown): Omit<PartRequest, "bytes"> & { bytes: unknown } {
  if (!isPlainObject(raw)) throw new TypeError("export: an object is expected.");
  refuseUnknownKeys("export", raw, ["ticket", "index", "bytes", "replace"]);
  const ticket = parseText("export.ticket", raw.ticket, MAX_TEXT);
  if (typeof raw.index !== "number" || !Number.isInteger(raw.index) || raw.index < 0) throw new TypeError("export.index: the place of a file is expected.");
  if (typeof raw.replace !== "boolean") throw new TypeError("export.replace: true or false is expected.");
  return { ticket, index: raw.index, replace: raw.replace, bytes: raw.bytes };
}

/** The native save dialog and the one for a folder; null when the user cancels. */
export interface ExportDialogPort {
  save(ownerId: number, options: { format: ExportFormatId; labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
  folder(ownerId: number, options: { labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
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

/** What came out of a save dialog: a full path with the extension, a cancel, or a target that cannot be a plain file (reason: English, for the details). */
export type SaveTarget = { kind: "picked"; path: string } | { kind: "cancelled" } | { kind: "refused"; path: string; reason: string };

/**
 * Asks for the target of a file in the system's save dialog and checks the answer. Every function that writes a file the page made goes through here
 * (export, tables, video). `ask` shows the dialog, `what` names the function in the log.
 */
export async function pickSaveTarget(options: {
  ask: (defaultPath: string | undefined) => Promise<string | null>;
  fs: Pick<FsPort, "stat">;
  extension: string;
  /** The folder of the last file, where the dialog starts. */
  lastDir: string | undefined;
  suggestedName: string | undefined;
  what: string;
  log: (line: string) => void;
}): Promise<SaveTarget> {
  const { ask, fs, extension, lastDir, suggestedName, what, log } = options;
  const name = suggestedName === undefined ? "" : withExportExtension(suggestedName, extension);
  let defaultPath = lastDir !== undefined ? join(lastDir, name) : name === "" ? undefined : name;
  for (;;) {
    const picked = await ask(defaultPath);
    if (picked === null) return { kind: "cancelled" };
    if (!isAbsolute(picked)) {
      log(`${what} abgelehnt: das Speichern-Fenster nannte keinen vollständigen Pfad (${picked})`);
      return { kind: "refused", path: picked, reason: "The chosen target is not a full path." };
    }
    const path = withExportExtension(picked, extension);
    if (isUnsafeTarget(path)) {
      log(`${what} abgelehnt: das Ziel ist kein gewöhnlicher Dateiname (${path})`);
      return { kind: "refused", path, reason: "The chosen name is a device name or a stream name." };
    }
    // The dialog's overwrite question covered the name the user typed. When the extension is appended the file we would write is
    // another one and may exist: the dialog is asked again with that name, so the system asks about the real target.
    if (path === picked || !(await exists(fs, path))) return { kind: "picked", path };
    defaultPath = path;
  }
}

async function exists(fs: Pick<FsPort, "stat">, path: string): Promise<boolean> {
  try {
    await fs.stat(path);
    return true;
  } catch {
    // Not there, or not readable: either way the write that follows reports a real problem with its own code.
    return false;
  }
}

/** A folder the user chose for named files. */
interface FolderChoice {
  readonly ticket: string;
  readonly format: ExportFormatId;
  readonly folder: string;
  readonly names: readonly string[];
  /** The files that were there when the folder was chosen: only these may be replaced. */
  readonly existing: ReadonlySet<number>;
  /** The files that may still be written. */
  readonly open: Set<number>;
}

export class ExportService {
  private readonly options: ExportServiceOptions;
  private lastDir: string | undefined;
  /** The windows whose save dialog is open: a second request from the same window is refused while it is. */
  private readonly asking = new Set<number>();
  /** The last folder of each window, until all its files are written. */
  private readonly folders = new Map<number, FolderChoice>();

  constructor(options: ExportServiceOptions) {
    this.options = options;
  }

  save(ownerId: number, request: ExportRequest): Promise<ExportSaveResult> {
    return this.alone(ownerId, () => this.write(ownerId, request));
  }

  /** Asks for the folder of several files and says which of them are there already. */
  chooseFolder(ownerId: number, request: FolderRequest): Promise<ExportFolderResult> {
    return this.alone(ownerId, async () => {
      const { dialogs, fs, system, log } = this.options;
      this.folders.delete(ownerId);
      const folder = await dialogs.folder(ownerId, { labels: request.labels, defaultPath: this.lastDir });
      if (folder === null) return { kind: "cancelled" };
      if (!isAbsolute(folder) || isUnsafeTarget(folder)) {
        log(`Export abgelehnt: das Ziel ist kein gewöhnlicher Ordner (${folder})`);
        return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: "The chosen target is not a plain folder with a full path.", path: folder } };
      }
      const there = await Promise.all(request.names.map((name) => exists(fs, join(folder, name))));
      const existing = there.flatMap((yes, i) => (yes ? [i] : []));
      const ticket = system.randomHex(16);
      this.folders.set(ownerId, { ticket, format: request.format, folder, names: request.names, existing: new Set(existing), open: new Set(request.names.keys()) });
      return { kind: "chosen", ticket, displayPath: folder, existing };
    });
  }

  /** What the content of the next file of this choice has to be. Throws when the choice is not the one of this window. */
  formatOf(ownerId: number, ticket: string): ExportFormatId {
    return this.choice(ownerId, ticket).format;
  }

  private choice(ownerId: number, ticket: string): FolderChoice {
    const choice = this.folders.get(ownerId);
    if (!choice || choice.ticket !== ticket) throw new Error("This folder was not chosen in this window, or all its files are written.");
    return choice;
  }

  /** Writes one of the files of the chosen folder. A file that is there is only replaced when the user was asked about it and agreed. */
  async savePart(ownerId: number, request: PartRequest): Promise<ExportPartResult> {
    const choice = this.choice(ownerId, request.ticket);
    const { index } = request;
    if (!choice.open.delete(index)) throw new Error("This file is not one of the choice, or it is written already.");
    if (choice.open.size === 0) this.folders.delete(ownerId);
    const path = join(choice.folder, choice.names[index]!);
    if (!(request.replace && choice.existing.has(index)) && (await exists(this.options.fs, path))) return { kind: "exists", displayPath: path };
    return this.put(path, request.bytes);
  }

  /** One dialog of a window at a time. */
  private async alone<T>(ownerId: number, work: () => Promise<T>): Promise<T> {
    if (this.asking.has(ownerId)) throw new Error("An export is already waiting for the user's choice in this window.");
    this.asking.add(ownerId);
    try {
      return await work();
    } finally {
      this.asking.delete(ownerId);
    }
  }

  private async write(ownerId: number, request: ExportRequest): Promise<ExportSaveResult> {
    const { dialogs, fs, log } = this.options;
    const target = await pickSaveTarget({
      ask: (defaultPath) => dialogs.save(ownerId, { format: request.format, labels: request.labels, defaultPath }),
      fs,
      extension: EXPORT_FORMATS[request.format].extension,
      lastDir: this.lastDir,
      suggestedName: request.suggestedName,
      what: "Export",
      log,
    });
    if (target.kind === "cancelled") return target;
    const { path } = target;
    if (target.kind === "refused") return { kind: "error", error: { code: "HC-EXPORT-003", systemCode: "", systemText: target.reason, path } };
    return this.put(path, request.bytes);
  }

  private async put(path: string, bytes: Uint8Array): Promise<Exclude<ExportSaveResult, { kind: "cancelled" }>> {
    const { fs, system, log } = this.options;
    try {
      await writeFileAtomically({ fs, system }, path, bytes);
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
  /** One channel: the sender is checked, then the arguments, and what was refused is in the log. */
  const handle = <T>(channel: string, answer: (ownerId: number, raw: unknown) => () => Promise<T>): void => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, raw: unknown): Promise<T> => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
        throw new Error("Only the program's own page may export files.");
      }
      let work: () => Promise<T>;
      try {
        work = answer(event.sender.id, raw);
      } catch (error) {
        opts.log(`${channel} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      return work();
    });
  };
  const { service } = opts;
  handle(IPC_EXPORT_SAVE, (ownerId, raw) => {
    const request = parseExportRequest(raw, opts.maxBytes);
    return () => service.save(ownerId, request);
  });
  handle(IPC_EXPORT_CHOOSE_FOLDER, (ownerId, raw) => {
    const request = parseFolderRequest(raw);
    return () => service.chooseFolder(ownerId, request);
  });
  handle(IPC_EXPORT_SAVE_PART, (ownerId, raw) => {
    const request = parsePartRequest(raw);
    const bytes = parseContent(service.formatOf(ownerId, request.ticket), request.bytes, opts.maxBytes);
    return () => service.savePart(ownerId, { ...request, bytes });
  });
}
