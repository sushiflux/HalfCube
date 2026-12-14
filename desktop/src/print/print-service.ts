// The work of "3D drucken" in the main process: looks for the slicers once and remembers them, remembers the program the user chose,
// writes the page's 3MF into the cache folder and starts the chosen program with the file. Every system call goes through a port, so the
// unit tests run it with fakes (tests/unit/print/).
//
// What the page can never do: name a program or a path. A slicer is named by its id, and only a program the main process found itself or
// the user picked in the native file dialog has one. The program is started without a shell, with the file as the only (and so the last)
// argument, detached and not waited for; nothing here brings its window to the front.
import { basename, dirname, join } from "node:path";
import type { DialogLabels, FileErrorCode } from "../../../app/src/files/types.ts";
import {
  SLICER_NAMES,
  type PrintClearResult,
  type PrintError,
  type PrintErrorCode,
  type PrintPickResult,
  type PrintRevealRequest,
  type PrintRevealResult,
  type PrintSendResult,
  type PrintState,
  type SlicerId,
  type SlicerInfo,
} from "../../../app/src/print/print-types.ts";
import { classifyWriteError, errorCode, errorText, writeFileAtomically, type FsPort, type SystemPort } from "../files/file-service.ts";
import { isPrintFileName, printFileName, removeAllFiles, removeOldFiles, type CacheFsPort } from "./print-cache.ts";
import { EMPTY_MEMORY, MAX_STORE_BYTES, parseMemory, serializeMemory, type PrintMemory } from "./print-store.ts";
import { isProgramPath, programName, type FoundSlicer } from "./slicer-detect.ts";

/** Starts a program and answers as soon as the system created the process (or refused to); never waits for the program itself. */
export type Launcher = (program: string, args: readonly string[]) => Promise<{ ok: true } | { ok: false; systemCode: string; systemText: string }>;

export interface PrintServiceOptions {
  platform: NodeJS.Platform;
  /** The cache folder (userData/print-cache). */
  cacheDir: string;
  /** The file of what is remembered (userData/print-slicer.json). */
  storeFile: string;
  fs: FsPort;
  cacheFs: CacheFsPort;
  system: SystemPort;
  /** Looks for the known slicers (slicer-detect.ts with the real registry and file system). */
  detect: () => Promise<FoundSlicer[]>;
  /** True for an existing regular file. */
  isFile: (path: string) => Promise<boolean>;
  launch: Launcher;
  /** The native open dialog for a program; null when the user cancels. */
  pickProgram: (ownerId: number, labels: DialogLabels | undefined) => Promise<string | null>;
  /** Shows a file in the system's file manager. */
  showItem: (path: string) => void;
  /** Opens a folder in the system's file manager; answers "" or the system's error text. */
  openFolder: (path: string) => Promise<string>;
  log: (line: string) => void;
}

/** The write failure codes of the file function, as "3D drucken" names them. */
const WRITE_CODE: Partial<Record<FileErrorCode, PrintErrorCode>> = {
  "HC-FILE-010": "HC-PRINT-001",
  "HC-FILE-011": "HC-PRINT-002",
  "HC-FILE-012": "HC-PRINT-003",
  "HC-FILE-013": "HC-PRINT-004",
  "HC-FILE-014": "HC-PRINT-005",
};

export class PrintService {
  private readonly options: PrintServiceOptions;
  private memory: PrintMemory | null = null;
  /** The windows whose send is running: a second one from the same window waits for nothing and is refused. */
  private readonly sending = new Set<number>();

  constructor(options: PrintServiceOptions) {
    this.options = options;
  }

  /** Deletes the files of the cache folder older than 30 days (at the start). */
  async removeOld(now: number = this.options.system.now().getTime()): Promise<number> {
    const removed = await removeOldFiles(this.options.cacheFs, this.options.cacheDir, now, join);
    if (removed > 0) this.options.log(`3D drucken: ${removed} alte Datei(en) im Zwischenspeicher gelöscht`);
    return removed;
  }

  async state(): Promise<PrintState> {
    await this.ensureDetected();
    return this.view();
  }

  async choose(id: SlicerId): Promise<PrintState> {
    await this.ensureDetected();
    if (!this.slicer(id)) throw new TypeError(`print.choose: "${id}" is not a program that was found or chosen.`);
    await this.remember({ ...this.mem(), chosen: id });
    return this.view();
  }

  async pickProgram(ownerId: number, labels?: DialogLabels): Promise<PrintPickResult> {
    await this.ensureDetected();
    const path = await this.options.pickProgram(ownerId, labels);
    if (path === null) return { kind: "cancelled", state: this.view() };
    if (!isProgramPath(path, this.options.platform) || !(await this.options.isFile(path))) {
      this.options.log(`3D drucken: gewählte Datei ist kein startbares Programm (${path})`);
      return { kind: "refused", path, state: this.view() };
    }
    await this.remember({ ...this.mem(), custom: path, chosen: "custom" });
    this.options.log(`3D drucken: anderes Programm gewählt (${path})`);
    return { kind: "picked", state: this.view() };
  }

  async rescan(): Promise<PrintState> {
    await this.load();
    await this.detect();
    return this.view();
  }

  async send(ownerId: number, request: { bytes: Uint8Array; documentName: string; slicer?: SlicerId }): Promise<PrintSendResult> {
    if (this.sending.has(ownerId)) throw new Error("A file is already on its way to the slicer from this window.");
    this.sending.add(ownerId);
    try {
      return await this.doSend(request);
    } finally {
      this.sending.delete(ownerId);
    }
  }

  async reveal(request: PrintRevealRequest): Promise<PrintRevealResult> {
    const { cacheDir, cacheFs } = this.options;
    if (request.target === "folder") {
      try {
        await cacheFs.mkdirp(cacheDir);
      } catch (error) {
        return { ok: false, message: `The folder ${cacheDir} could not be made: ${errorText(error)}` };
      }
      const failure = await this.options.openFolder(cacheDir);
      return failure === "" ? { ok: true } : { ok: false, message: `The folder ${cacheDir} could not be opened: ${failure}` };
    }
    if (!isPrintFileName(request.fileName)) throw new TypeError("print.reveal: not a file name of the cache folder.");
    const path = join(cacheDir, request.fileName);
    if (!(await this.options.isFile(path))) return { ok: false, message: `The file ${path} is no longer in the cache folder.` };
    this.options.showItem(path);
    return { ok: true };
  }

  async clear(): Promise<PrintClearResult> {
    const { removed, failure } = await removeAllFiles(this.options.cacheFs, this.options.cacheDir, join).catch((error: unknown) => ({ removed: 0, failure: error }));
    this.options.log(`3D drucken: Zwischenspeicher geleert (${removed} Datei(en))${failure ? `, nicht alles: ${errorText(failure)}` : ""}`);
    if (failure) return { kind: "error", error: { code: "HC-PRINT-008", systemCode: errorCode(failure), systemText: errorText(failure), path: this.options.cacheDir } };
    return { kind: "cleared", removed };
  }

  // ---- inside ----------------------------------------------------------------------------------------------------------------

  private async doSend(request: { bytes: Uint8Array; documentName: string; slicer?: SlicerId }): Promise<PrintSendResult> {
    await this.ensureDetected();
    if (request.slicer !== undefined) {
      if (!this.slicer(request.slicer)) throw new TypeError(`print.send: "${request.slicer}" is not a program that was found or chosen.`);
      if (this.mem().chosen !== request.slicer) await this.remember({ ...this.mem(), chosen: request.slicer });
    }
    const state = this.view();
    const slicer = state.chosen === null ? null : this.slicer(state.chosen);
    if (!slicer) return state.slicers.length === 0 ? { kind: "none", state } : { kind: "choose", state };

    const { cacheDir, cacheFs, fs, system, log } = this.options;
    const fileName = printFileName(request.documentName);
    const filePath = join(cacheDir, fileName);
    let existed = false;
    try {
      await cacheFs.mkdirp(cacheDir);
      existed = await this.options.isFile(filePath);
      await writeFileAtomically({ fs, system }, filePath, request.bytes);
    } catch (error) {
      const failure = classifyWriteError(error);
      // A file of the last print that the slicer still holds open refuses the rename with EPERM or EBUSY: that is "in use", not "no rights".
      const inUse = existed && (failure.systemCode === "EPERM" || failure.systemCode === "EBUSY");
      const code = inUse ? "HC-PRINT-004" : (WRITE_CODE[failure.code] ?? "HC-PRINT-005");
      log(`3D drucken: Datei nicht geschrieben (${code}, ${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      return { kind: "error", error: { code, systemCode: failure.systemCode, systemText: failure.systemText, path: filePath } };
    }

    if (!(await this.options.isFile(slicer.path))) {
      log(`3D drucken: Programm nicht gefunden (${slicer.path})`);
      return { kind: "error", error: launchError(slicer, filePath, "ENOENT", `The program file does not exist: ${slicer.path}`) };
    }
    const started = await this.options.launch(slicer.path, [filePath]);
    if (!started.ok) {
      log(`3D drucken: ${slicer.name} nicht gestartet (${started.systemCode || "ohne Systemcode"}): ${started.systemText}`);
      return { kind: "error", error: launchError(slicer, filePath, started.systemCode, started.systemText) };
    }
    log(`3D drucken: ${basename(filePath)} an ${slicer.name} übergeben`);
    return { kind: "sent", slicer, fileName, displayPath: filePath };
  }

  private mem(): PrintMemory {
    return this.memory ?? EMPTY_MEMORY;
  }

  private async load(): Promise<void> {
    if (this.memory !== null) return;
    let text: string | null = null;
    try {
      const bytes = await this.options.fs.readFile(this.options.storeFile, MAX_STORE_BYTES + 1);
      text = new TextDecoder().decode(bytes);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") this.options.log(`3D drucken: ${this.options.storeFile} nicht lesbar (${errorText(error)}); es wird neu gesucht`);
    }
    this.memory = parseMemory(text, this.options.platform);
  }

  /**
   * Looks for the slicers the first time (and remembers the result). When the last look found nothing and no other program is chosen, every call looks
   * again: there is nothing to remember yet, and a slicer installed since then is found by the next click.
   */
  private async ensureDetected(): Promise<void> {
    await this.load();
    const mem = this.mem();
    if (mem.detected !== null && (mem.detected.length > 0 || mem.custom !== null)) return;
    await this.detect();
  }

  private async detect(): Promise<void> {
    let found: FoundSlicer[] = [];
    try {
      found = await this.options.detect();
    } catch (error) {
      this.options.log(`3D drucken: Suche nach Slicern fehlgeschlagen: ${errorText(error)}`);
    }
    this.options.log(`3D drucken: gefunden ${found.length === 0 ? "nichts" : found.map((f) => `${SLICER_NAMES[f.id]} (${f.path})`).join(", ")}`);
    await this.remember({ ...this.mem(), detected: found.map((f) => ({ id: f.id, path: f.path })) });
  }

  private async remember(next: PrintMemory): Promise<void> {
    this.memory = next;
    try {
      await this.options.cacheFs.mkdirp(dirname(this.options.storeFile));
      await writeFileAtomically({ fs: this.options.fs, system: this.options.system }, this.options.storeFile, new TextEncoder().encode(serializeMemory(next)));
    } catch (error) {
      // Kept for this run; the next start looks again.
      this.options.log(`3D drucken: ${this.options.storeFile} nicht gespeichert: ${errorText(error)}`);
    }
  }

  private slicers(): SlicerInfo[] {
    const mem = this.mem();
    const out: SlicerInfo[] = (mem.detected ?? []).map((d) => ({ id: d.id, name: SLICER_NAMES[d.id], path: d.path }));
    if (mem.custom !== null) out.push({ id: "custom", name: programName(mem.custom), path: mem.custom });
    return out;
  }

  private slicer(id: SlicerId): SlicerInfo | undefined {
    return this.slicers().find((s) => s.id === id);
  }

  private view(): PrintState {
    const slicers = this.slicers();
    const chosen = this.mem().chosen;
    return {
      detection: this.options.platform === "win32",
      slicers,
      chosen: chosen !== null && slicers.some((s) => s.id === chosen) ? chosen : null,
      cacheDir: this.options.cacheDir,
    };
  }
}

function launchError(slicer: SlicerInfo, filePath: string, systemCode: string, systemText: string): PrintError {
  return { code: "HC-PRINT-006", systemCode, systemText, path: slicer.path, slicer, filePath };
}
