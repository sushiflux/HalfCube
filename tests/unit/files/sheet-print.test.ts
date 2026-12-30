// Printing the sheets of a drawing (desktop/src/files/sheet-print.ts): only the main frame of the program's own page may call, every page is checked again, the
// window the pages are laid out in has no scripts and reaches nothing else, no dialog opens while the program runs in the background, and nothing of a print is
// left behind. Electron is stood in for: no window is made, no printer and no dialog is touched.
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { writeSheetSvg } from "../../../app/src/drawing/svg/write.ts";
import type { PrintHost as Host } from "../../../desktop/src/files/sheet-print.ts";
import { emptyScene, fonts, line, stroke } from "../drawing/pdf/scene.ts";

type Frame = { url: string; parent: unknown } | null;
type Handler = (event: { senderFrame: Frame; sender: { id: number } }, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

const electron = {
  windows: [] as FakeWindow[],
  served: undefined as ((request: { url: string }) => Response) | undefined,
  filter: undefined as ((details: { url: string }, callback: (answer: { cancel: boolean }) => void) => void) | undefined,
  permissions: [] as boolean[],
  printed: { success: true, failureReason: "" },
};

class FakeWindow {
  readonly options: { show?: boolean; parent?: unknown; webPreferences: Record<string, unknown> };
  destroyed = false;
  readonly loaded: string[] = [];
  readonly prints: unknown[] = [];
  readonly pdfs: unknown[] = [];
  static fromWebContents = () => undefined;
  constructor(options: FakeWindow["options"]) {
    this.options = options;
    electron.windows.push(this);
  }
  removeMenu(): void {}
  once(): void {}
  isDestroyed = (): boolean => this.destroyed;
  destroy(): void {
    this.destroyed = true;
  }
  loadURL = async (url: string): Promise<void> => {
    this.loaded.push(url);
  };
  readonly webContents = {
    print: (options: unknown, callback: (success: boolean, reason: string) => void): void => {
      this.prints.push(options);
      callback(electron.printed.success, electron.printed.failureReason);
    },
    printToPDF: async (options: unknown): Promise<Uint8Array> => {
      this.pdfs.push(options);
      return new TextEncoder().encode("%PDF-stand-in");
    },
  };
}

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler), on: vi.fn<() => void>() },
  BrowserWindow: FakeWindow,
  webContents: { fromId: () => undefined },
  session: {
    fromPartition: (name: string) => ({
      name,
      protocol: { handle: (_scheme: string, handler: typeof electron.served) => (electron.served = handler) },
      webRequest: { onBeforeRequest: (handler: typeof electron.filter) => (electron.filter = handler) },
      setPermissionRequestHandler: (handler: (c: unknown, p: string, callback: (ok: boolean) => void) => void) => handler(null, "media", (ok) => electron.permissions.push(ok)),
      setPermissionCheckHandler: (handler: () => boolean) => electron.permissions.push(handler()),
    }),
  },
}));

const { electronPrintHost, installSheetPrintIpc, parseSheetPrintRequest, printFiles, printOptions, SheetPrintService } = await import("../../../desktop/src/files/sheet-print.ts");
const types = await import("../../../app/src/files/export-types.ts");

const page = (width: number, height: number): Uint8Array =>
  writeSheetSvg({ scene: emptyScene([stroke([line(1, 1, 101, 1)])], width, height), fonts, picture: () => undefined }).bytes;
const a3 = page(420, 297);
const a4 = page(210, 297);

const own: Frame = { url: "app://halfcube/index.html", parent: null };

function fakeHost(over: Partial<Host> = {}) {
  const log = { loaded: [] as string[][], printed: [] as unknown[], closed: 0 };
  const host: Host = {
    load: async (files) => {
      log.loaded.push([...files.keys()]);
    },
    print: async (options) => {
      log.printed.push(options);
      return { success: true, failureReason: "" };
    },
    close: () => {
      log.closed++;
    },
    ...over,
  };
  return { host, log };
}

describe("sheet print: the request", () => {
  it("takes pages the drawing wrote and reads their paper from them", () => {
    const job = parseSheetPrintRequest({ pages: [a3, a4], title: "Schrank" });
    expect(job.pages.map((p) => [p.width, p.height])).toEqual([[420, 297], [210, 297]]);
    expect(job.title).toBe("Schrank");
    expect(parseSheetPrintRequest({ pages: [a3] }).title).toBe("");
  });

  it("refuses anything else: other fields, no pages, too many, a path, an address, a PDF or an SVG with something in it", () => {
    const hostile = new TextEncoder().encode(new TextDecoder().decode(a3).replace("</g>\n</svg>", "<script>alert(1)</script>\n</g>\n</svg>"));
    for (const raw of [
      null,
      [a3],
      {},
      { pages: [] },
      { pages: a3 },
      { pages: ["C:/secret.svg"] },
      { pages: ["https://example.com/a.svg"] },
      { pages: [new Uint8Array()] },
      { pages: [new TextEncoder().encode("%PDF-1.7\n%%EOF\n")] },
      { pages: [a3, hostile] },
      { pages: [a3], printer: "x" },
      { pages: [a3], deviceName: "x" },
      { pages: [a3], silent: true },
      { pages: [a3], path: "C:/x" },
      { pages: [a3], title: 5 },
      { pages: [a3], title: "a\nb" },
      { pages: [a3], title: "x".repeat(201) },
      { pages: Array.from({ length: types.MAX_PRINT_PAGES + 1 }, () => a3) },
    ]) {
      expect(() => parseSheetPrintRequest(raw)).toThrow(TypeError);
    }
    expect(parseSheetPrintRequest({ pages: Array.from({ length: types.MAX_PRINT_PAGES }, () => a3) }).pages).toHaveLength(types.MAX_PRINT_PAGES);
  });

  it("lays every page on paper of its own size and keeps the title from being anything but words", () => {
    const files = printFiles(parseSheetPrintRequest({ pages: [a3, a4, a3], title: '</title><script src="x">&' }));
    expect([...files.keys()]).toEqual(["index.html", "sheet.css", "0.svg", "1.svg", "2.svg"]);
    const html = files.get("index.html")!.body as string;
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;/title&gt;&lt;script src=&quot;x&quot;&gt;&amp;");
    const style = files.get("sheet.css")!.body as string;
    expect(style).toContain("@page s0 { size: 420mm 297mm; margin: 0; }");
    expect(style).toContain("@page s1 { size: 210mm 297mm; margin: 0; }");
    expect(style).toContain("#p2 { page: s0;");
    expect(files.get("1.svg")!.body).toBe(a4);
  });

  it("starts the dialog in true size on the paper of the first page", () => {
    expect(printOptions(parseSheetPrintRequest({ pages: [a3] }))).toEqual({ silent: false, printBackground: true, margins: { marginType: "none" }, scaleFactor: 100, pageSize: { width: 297000, height: 420000 }, landscape: true });
    expect(printOptions(parseSheetPrintRequest({ pages: [a4] }))).toMatchObject({ pageSize: { width: 210000, height: 297000 }, landscape: false });
  });
});

describe("sheet print: the service", () => {
  const job = parseSheetPrintRequest({ pages: [a3] });
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);

  it("lays out, prints and closes", async () => {
    const { host, log: seen } = fakeHost();
    const service = new SheetPrintService({ host: () => host, background: () => false, log });
    await expect(service.print(1, job)).resolves.toEqual({ kind: "printed" });
    expect(seen.loaded).toEqual([["index.html", "sheet.css", "0.svg"]]);
    expect(seen.printed).toHaveLength(1);
    expect(seen.closed).toBe(1);
  });

  it("opens nothing while the program runs in the background, except with a stand-in for the dialog", async () => {
    let hosts = 0;
    const make = () => {
      hosts++;
      return fakeHost().host;
    };
    await expect(new SheetPrintService({ host: make, background: () => true, log }).print(1, job)).resolves.toMatchObject({ kind: "error", reason: "background" });
    expect(hosts).toBe(0);
    await expect(new SheetPrintService({ host: make, background: () => true, standIn: true, log }).print(1, job)).resolves.toEqual({ kind: "printed" });
  });

  it("answers a cancel, a failure and a load that never ends, and closes the window each time", async () => {
    for (const [over, expected] of [
      [{ print: async () => ({ success: false, failureReason: "Print job canceled" }) }, { kind: "cancelled" }],
      [{ print: async () => ({ success: false, failureReason: "cancelled" }) }, { kind: "cancelled" }],
      [{ print: async () => ({ success: false, failureReason: "Invalid printer settings" }) }, { kind: "error", reason: "failed", message: "Invalid printer settings" }],
      [{ load: async () => Promise.reject(new Error("broken")) }, { kind: "error", reason: "failed", message: "broken" }],
      [{ load: () => new Promise<never>(() => undefined) }, { kind: "error", reason: "failed" }],
    ] as const) {
      const { host, log: seen } = fakeHost(over);
      const service = new SheetPrintService({ host: () => host, background: () => false, log, timeoutMs: 10 });
      await expect(service.print(1, job)).resolves.toMatchObject(expected);
      expect(seen.closed).toBe(1);
    }
  });

  it("keeps one print per window at a time", async () => {
    let done!: () => void;
    const { host } = fakeHost({ print: () => new Promise((resolve) => (done = () => resolve({ success: true, failureReason: "" }))) });
    const service = new SheetPrintService({ host: () => host, background: () => false, log });
    const first = service.print(1, job);
    await vi.waitFor(() => expect(done).toBeTypeOf("function"));
    await expect(service.print(1, job)).resolves.toMatchObject({ reason: "busy" });
    done();
    await expect(first).resolves.toEqual({ kind: "printed" });
  });
});

describe("sheet print: the window and the IPC", () => {
  beforeEach(() => {
    handlers.clear();
    electron.windows.length = 0;
    electron.printed = { success: true, failureReason: "" };
  });

  const install = (service = new SheetPrintService({ host: (id) => electronPrintHost(id), background: () => false, log: () => undefined })) => {
    const logs: string[] = [];
    installSheetPrintIpc({ service, isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"), log: (l) => logs.push(l) });
    return logs;
  };
  const call = (frame: Frame, raw: unknown) => Promise.resolve().then(() => handlers.get(types.IPC_SHEET_PRINT)?.({ senderFrame: frame, sender: { id: 7 } }, raw));

  it("refuses foreign frames and bad requests and makes no window for them", async () => {
    const logs = install();
    for (const frame of [{ url: "app://halfcube/index.html", parent: own }, { url: "https://example.com/", parent: null }, null]) {
      await expect(call(frame, { pages: [a3] })).rejects.toThrow("Only the program's own page may print.");
    }
    await expect(call(own, { pages: ["x"] })).rejects.toThrow(TypeError);
    expect(electron.windows).toEqual([]);
    expect(logs).toHaveLength(4);
  });

  it("uses a hidden window without scripts in a session that serves only the pages of the job", async () => {
    let during: { inside: number; other: number; left: boolean[] } | undefined;
    install(
      new SheetPrintService({
        background: () => false,
        log: () => undefined,
        host: (id) => {
          const host = electronPrintHost(id);
          return {
            ...host,
            print: async (options) => {
              const address = electron.windows[0]!.loaded[0]!;
              const inside = electron.served!({ url: address.replace("index.html", "0.svg") });
              const other = electron.served!({ url: "sheet-print://sheet/999/0.svg" });
              const left: boolean[] = [];
              for (const url of [address, "data:image/png;base64,AA", "https://example.com/", "file:///c:/x", "app://halfcube/index.html", "sheet-print://elsewhere/x"]) {
                electron.filter!({ url }, (answer) => left.push(!answer.cancel));
              }
              expect(inside.headers.get("content-security-policy")).toContain("default-src 'none'");
              during = { inside: inside.status, other: other.status, left };
              return host.print(options);
            },
          };
        },
      }),
    );
    await expect(call(own, { pages: [a3] })).resolves.toEqual({ kind: "printed" });
    const [win] = electron.windows;
    expect(win!.options.show).toBe(false);
    expect(win!.options.webPreferences).toMatchObject({ partition: "sheet-print", sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, webSecurity: true });
    expect(win!.options.webPreferences).not.toHaveProperty("preload");
    expect(during).toEqual({ inside: 200, other: 404, left: [true, true, false, false, false, false] });
    expect(electron.permissions.every((ok) => !ok)).toBe(true);
    expect(win!.prints).toHaveLength(1);
    expect(win!.destroyed).toBe(true);
    // The pages are forgotten with the job.
    expect(electron.served!({ url: win!.loaded[0]! }).status).toBe(404);
  });

  it("writes a PDF instead of opening the dialog when a file for it is named", async () => {
    const file = join(tmpdir(), `sheet-print-test-${process.pid}.pdf`);
    try {
      install(new SheetPrintService({ host: (id) => electronPrintHost(id, file), background: () => true, standIn: true, log: () => undefined }));
      await expect(call(own, { pages: [a3] })).resolves.toEqual({ kind: "printed" });
      expect(electron.windows[0]!.prints).toEqual([]);
      expect(electron.windows[0]!.pdfs).toEqual([expect.objectContaining({ preferCSSPageSize: true })]);
      expect(await readFile(file, "latin1")).toBe("%PDF-stand-in");
    } finally {
      await rm(file, { force: true });
    }
  });
});
