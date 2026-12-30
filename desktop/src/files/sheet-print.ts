// Printing the sheets of a drawing. The page hands over finished SVG files, one per page; every one is checked against the list of what the drawing writes
// (app/src/drawing/svg/check.ts) before anything happens with it. They are laid out in a window that is never shown, has no scripts, no bridge to the program and
// a session of its own that reaches nothing but these pages, each on paper of its own size and in true size; then the system's print dialog opens. The page can say
// nothing about a printer, a path or an address.
//
// The dialog takes the focus, so it is never opened while the program runs in the background (tests). Instead of the dialog a build that is not packaged can write
// what would be printed as a PDF into a file named by the environment of the main process.
import { BrowserWindow, ipcMain, session, webContents, type IpcMainInvokeEvent, type Session } from "electron";
import { writeFile } from "node:fs/promises";
import { checkSheetSvg } from "../../../app/src/drawing/svg/check.ts";
import { IPC_SHEET_PRINT, MAX_PRINT_BYTES, MAX_PRINT_PAGES, type SheetPrintResult } from "../../../app/src/files/export-types.ts";
import { isPlainObject, parseText, refuseUnknownKeys, type Frame } from "./files-ipc.ts";

const MAX_TITLE = 200;
/** How long the pages may take to be laid out. */
export const PRINT_LOAD_TIMEOUT_MS = 60_000;

const SCHEME = "sheet-print";
const PARTITION = "sheet-print";

export interface PrintPage {
  readonly bytes: Uint8Array;
  /** The paper in mm, as the file says. */
  readonly width: number;
  readonly height: number;
}

export interface PrintJob {
  readonly pages: readonly PrintPage[];
  readonly title: string;
}

export function parseSheetPrintRequest(raw: unknown): PrintJob {
  if (!isPlainObject(raw)) throw new TypeError("sheetPrint: an object is expected.");
  refuseUnknownKeys("sheetPrint", raw, ["pages", "title"]);
  const { pages } = raw;
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_PRINT_PAGES) throw new TypeError(`sheetPrint.pages: 1 to ${MAX_PRINT_PAGES} pages are expected.`);
  let total = 0;
  const checked = pages.map((bytes: unknown): PrintPage => {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) throw new TypeError("sheetPrint.pages: each page is a Uint8Array with a file in it.");
    total += bytes.byteLength;
    if (total > MAX_PRINT_BYTES) throw new TypeError(`sheetPrint.pages: more than ${MAX_PRINT_BYTES} bytes.`);
    return { bytes, ...checkSheetSvg(bytes) };
  });
  return { pages: checked, title: raw.title === undefined ? "" : parseText("sheetPrint.title", raw.title, MAX_TITLE) };
}

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export interface PrintFile {
  readonly type: string;
  readonly body: string | Uint8Array;
}

/** The files of the print window by their names: the document, its style and the pages. Each size of paper is a named page of the style. */
export function printFiles(job: PrintJob): Map<string, PrintFile> {
  const sizes: string[] = [];
  const names = job.pages.map((page) => {
    const size = `${page.width}mm ${page.height}mm`;
    const at = sizes.indexOf(size);
    return at >= 0 ? at : sizes.push(size) - 1;
  });
  const style = [
    "html, body { margin: 0; padding: 0; }",
    `@page { size: ${sizes[0]}; margin: 0; }`,
    ...sizes.map((size, i) => `@page s${i} { size: ${size}; margin: 0; }`),
    "div { overflow: hidden; break-after: page; }",
    "div:last-child { break-after: auto; }",
    "img { display: block; }",
    ...job.pages.map((page, i) => `#p${i} { page: s${names[i]}; width: ${page.width}mm; height: ${page.height}mm; } #p${i} img { width: ${page.width}mm; height: ${page.height}mm; }`),
  ].join("\n");
  const body = job.pages.map((_, i) => `<div id="p${i}"><img src="${i}.svg" alt=""></div>`).join("\n");
  const html = `<!doctype html>\n<html><head><meta charset="utf-8"><title>${escaped(job.title)}</title><link rel="stylesheet" href="sheet.css"></head><body>\n${body}\n</body></html>\n`;
  return new Map<string, PrintFile>([
    ["index.html", { type: "text/html; charset=utf-8", body: html }],
    ["sheet.css", { type: "text/css; charset=utf-8", body: style }],
    ...job.pages.map((page, i): [string, PrintFile] => [`${i}.svg`, { type: "image/svg+xml", body: page.bytes }]),
  ]);
}

/** The settings the dialog starts with: true size, no margins of the browser, the paper of the first page. */
export function printOptions(job: PrintJob): Electron.WebContentsPrintOptions {
  const { width, height } = job.pages[0]!;
  const microns = (mm: number): number => Math.round(mm * 1000);
  return {
    silent: false,
    printBackground: true,
    margins: { marginType: "none" },
    scaleFactor: 100,
    // Paper is named upright, and turned by "landscape".
    pageSize: { width: microns(Math.min(width, height)), height: microns(Math.max(width, height)) },
    landscape: width > height,
  };
}

/** A window that holds the pages of one job. */
export interface PrintHost {
  load(files: ReadonlyMap<string, PrintFile>): Promise<void>;
  /** Opens the dialog; answers when the user is done with it. */
  print(options: Electron.WebContentsPrintOptions): Promise<{ success: boolean; failureReason: string }>;
  close(): void;
}

export interface SheetPrintServiceOptions {
  host: (ownerId: number) => PrintHost;
  /** True while the program runs in the background: then no dialog may open. */
  background: () => boolean;
  /** The dialog is replaced by something that shows nothing (tests): printing works in the background too. */
  standIn?: boolean;
  log: (line: string) => void;
  timeoutMs?: number;
}

export class SheetPrintService {
  private readonly options: SheetPrintServiceOptions;
  private readonly busy = new Set<number>();

  constructor(options: SheetPrintServiceOptions) {
    this.options = options;
  }

  async print(ownerId: number, job: PrintJob): Promise<SheetPrintResult> {
    const { log } = this.options;
    if (this.options.background() && !this.options.standIn) {
      log("Drucken abgelehnt: das Programm läuft im Hintergrund, es wird kein Druckfenster geöffnet.");
      return { kind: "error", reason: "background", message: "The program runs in the background." };
    }
    if (this.busy.has(ownerId)) return { kind: "error", reason: "busy", message: "A print of this window is still open." };
    this.busy.add(ownerId);
    let host: PrintHost | undefined;
    let clock: ReturnType<typeof setTimeout> | undefined;
    try {
      host = this.options.host(ownerId);
      const limit = this.options.timeoutMs ?? PRINT_LOAD_TIMEOUT_MS;
      await Promise.race([
        host.load(printFiles(job)),
        new Promise<never>((_, reject) => {
          clock = setTimeout(() => reject(new Error(`The pages were not laid out within ${limit / 1000} seconds.`)), limit);
        }),
      ]);
      // No limit from here on: the dialog waits for the user.
      clearTimeout(clock);
      const answer = await host.print(printOptions(job));
      if (answer.success) return { kind: "printed" };
      if (/cancel/i.test(answer.failureReason)) return { kind: "cancelled" };
      log(`Drucken fehlgeschlagen: ${answer.failureReason}`);
      return { kind: "error", reason: "failed", message: answer.failureReason };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`Drucken fehlgeschlagen: ${message}`);
      return { kind: "error", reason: "failed", message };
    } finally {
      clearTimeout(clock);
      host?.close();
      this.busy.delete(ownerId);
    }
  }
}

// ------------------------------------------------------------------------------------------------ Electron

/** The files of the open jobs, by the number in their address. */
const served = new Map<number, ReadonlyMap<string, PrintFile>>();
let jobs = 0;
let prepared: Session | undefined;

function printSession(): Session {
  if (prepared) return prepared;
  const ses = session.fromPartition(PARTITION);
  ses.protocol.handle(SCHEME, (request) => {
    const match = /^sheet-print:\/\/sheet\/(\d+)\/([a-z0-9.]+)$/.exec(request.url);
    const file = match ? served.get(Number(match[1]))?.get(match[2]!) : undefined;
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(typeof file.body === "string" ? file.body : Buffer.from(file.body), {
      headers: {
        "Content-Type": file.type,
        "Content-Security-Policy": `default-src 'none'; img-src ${SCHEME}: data:; style-src ${SCHEME}:`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  });
  // Nothing else is reached from this session, whatever a page would ask for.
  ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !(details.url.startsWith(`${SCHEME}://sheet/`) || details.url.startsWith("data:")) }));
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  return (prepared = ses);
}

/** `standInFile`: write what would be printed into this file instead of opening the dialog. */
export function electronPrintHost(ownerId: number, standInFile?: string): PrintHost {
  const owner = webContents.fromId(ownerId);
  const parent = (owner && BrowserWindow.fromWebContents(owner)) ?? undefined;
  printSession();
  const id = ++jobs;
  const win = new BrowserWindow({
    show: false,
    ...(parent ? { parent } : {}),
    webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, webSecurity: true, devTools: false, spellcheck: false },
  });
  win.removeMenu();
  return {
    async load(files) {
      served.set(id, files);
      await win.loadURL(`${SCHEME}://sheet/${id}/index.html`);
    },
    async print(options) {
      if (standInFile !== undefined) {
        await writeFile(standInFile, await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }));
        return { success: true, failureReason: "" };
      }
      return new Promise((resolve) => {
        // The owner closing takes this window along, and then nothing else answers.
        win.once("closed", () => resolve({ success: false, failureReason: "cancelled" }));
        win.webContents.print(options, (success, failureReason) => resolve({ success, failureReason }));
      });
    },
    close() {
      served.delete(id);
      if (!win.isDestroyed()) win.destroy();
    },
  };
}

export interface SheetPrintIpcOptions {
  service: SheetPrintService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
}

export function installSheetPrintIpc(opts: SheetPrintIpcOptions): void {
  ipcMain.handle(IPC_SHEET_PRINT, async (event: IpcMainInvokeEvent, raw: unknown): Promise<SheetPrintResult> => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      opts.log(`${IPC_SHEET_PRINT} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
      throw new Error("Only the program's own page may print.");
    }
    let job: PrintJob;
    try {
      job = parseSheetPrintRequest(raw);
    } catch (error) {
      opts.log(`${IPC_SHEET_PRINT} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    return opts.service.print(event.sender.id, job);
  });
}

export function installSheetPrint(opts: { isTrustedFrame: (frame: Frame) => boolean; background: () => boolean; standInFile?: string | undefined; log: (line: string) => void }): SheetPrintService {
  const { standInFile } = opts;
  const service = new SheetPrintService({ host: (ownerId) => electronPrintHost(ownerId, standInFile), background: opts.background, standIn: standInFile !== undefined, log: opts.log });
  installSheetPrintIpc({ service, isTrustedFrame: opts.isTrustedFrame, log: opts.log });
  return service;
}
