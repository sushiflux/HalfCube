// The export IPC (desktop/src/files/export-ipc.ts): only the main frame of the program's own page may call, the arguments are checked again in
// the main process, the page never reaches a path, the extension is the format's, and every way a write can fail is an answer with a code.
// Electron is replaced by a fake ipcMain that records the handler; the file system, the dialog and the system are the fakes of the file service tests.
import { dirname, join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportFolderResult } from "../../../app/src/files/export-types.ts";

type Frame = { url: string; parent: unknown } | null;
type Event = { senderFrame: Frame; sender: { id: number } };
type Handler = (event: Event, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler), on: vi.fn<() => void>() },
}));

const { ExportService, installExportIpc, parseExportRequest, parseFolderRequest, withExportExtension } = await import("../../../desktop/src/files/export-ipc.ts");
const types = await import("../../../app/src/files/export-types.ts");
const { FakeFs, FakeSystem, sysError } = await import("./helpers.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const MAX = 100;
const folder = resolve("work", "exports");
const target = join(folder, "Teil-BOM.csv");
const bytes = new TextEncoder().encode("Nr.;Körper\r\n1;Halter\r\n");

class ExportDialogs {
  readonly picks: Array<string | null> = [];
  readonly calls: Array<{ ownerId: number; format: string; labels?: unknown; defaultPath?: string }> = [];
  /** When set, the dialog stays open until this is called. */
  hold: (() => void) | null = null;
  private waiting: Promise<void> | null = null;

  holdNext(): () => void {
    let open!: () => void;
    this.waiting = new Promise<void>((resolve) => (open = resolve));
    return open;
  }

  async save(ownerId: number, options: { format: string; labels?: unknown; defaultPath?: string }): Promise<string | null> {
    this.calls.push({ ownerId, ...options });
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      await w;
    }
    if (this.picks.length === 0) throw new Error("The test did not script a save dialog answer.");
    return this.picks.shift() ?? null;
  }

  readonly folders: Array<string | null> = [];
  readonly folderCalls: Array<{ ownerId: number; labels?: unknown; defaultPath?: string }> = [];

  async folder(ownerId: number, options: { labels?: unknown; defaultPath?: string }): Promise<string | null> {
    this.folderCalls.push({ ownerId, ...options });
    if (this.folders.length === 0) throw new Error("The test did not script a folder dialog answer.");
    return this.folders.shift() ?? null;
  }
}

function setup() {
  handlers.clear();
  const fs = new FakeFs();
  const system = new FakeSystem();
  const dialogs = new ExportDialogs();
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const service = new ExportService({ fs, system, dialogs, log });
  installExportIpc({
    service,
    isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"),
    maxBytes: MAX,
    log,
  });
  return { fs, system, dialogs, service, logs };
}

type Ctx = ReturnType<typeof setup>;

const call = (frame: Frame, ...args: unknown[]) => Promise.resolve().then(() => handlers.get(types.IPC_EXPORT_SAVE)?.({ senderFrame: frame, sender: { id: 7 } }, ...args));
const request = (extra: Record<string, unknown> = {}) => ({ format: "bom-csv", bytes, ...extra });
const tempFiles = (fs: InstanceType<typeof FakeFs>) => [...fs.files.keys()].filter((p) => p.endsWith(".tmp"));

describe("export IPC: who may call", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("refuses an embedded frame, a foreign page and a missing frame, opens no dialog and logs it", async () => {
    for (const frame of [iframe, foreign, null]) {
      await expect(call(frame, request())).rejects.toThrow("Only the program's own page may export files.");
    }
    expect(ctx.dialogs.calls).toEqual([]);
    expect(ctx.logs.filter((l) => l.includes("abgelehnt"))).toHaveLength(3);
    expect(ctx.fs.files.size).toBe(0);
  });

  it("the own page reaches the dialog with its web contents id, the format and the suggested name with the extension", async () => {
    ctx.dialogs.picks.push(null);
    await call(own, request({ suggestedName: "Teil-BOM", labels: { title: "Speichern", filterName: "CSV-Dateien" } }));
    expect(ctx.dialogs.calls).toEqual([{ ownerId: 7, format: "bom-csv", labels: { title: "Speichern", filterName: "CSV-Dateien" }, defaultPath: "Teil-BOM.csv" }]);
  });

  it("a cancelled dialog writes nothing and answers cancelled", async () => {
    ctx.dialogs.picks.push(null);
    expect(await call(own, request())).toEqual({ kind: "cancelled" });
    expect(ctx.fs.files.size).toBe(0);
    expect(ctx.fs.ops).toEqual([]);
  });
});

describe("export IPC: arguments", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it.each([
    ["no request", undefined],
    ["a string", "bom-csv"],
    ["an array", []],
    ["no format", { bytes }],
    ["an unknown format", { format: "exe", bytes }],
    ["an inherited name as format", { format: "toString", bytes }],
    ["a prototype name as format", { format: "__proto__", bytes }],
    ["a number as format", { format: 3, bytes }],
    ["bytes as a plain array", { format: "bom-csv", bytes: [65, 66] }],
    ["bytes as a string", { format: "bom-csv", bytes: "abc" }],
    ["no bytes", { format: "bom-csv" }],
    ["empty bytes", { format: "bom-csv", bytes: new Uint8Array(0) }],
    ["bytes over the limit", { format: "bom-csv", bytes: new Uint8Array(MAX + 1).fill(65) }],
    ["bytes that are not UTF-8", { format: "bom-csv", bytes: new Uint8Array([0x41, 0xff, 0xfe, 0x42]) }],
    ["bytes with a NUL character", { format: "bom-csv", bytes: new Uint8Array([0x41, 0x00, 0x42]) }],
    ["a path field", { format: "bom-csv", bytes, path: "C:\\x.csv" }],
    ["an extension field", { format: "bom-csv", bytes, extension: ".exe" }],
    ["a suggested name with a folder", { format: "bom-csv", bytes, suggestedName: "..\\..\\evil.csv" }],
    ["a suggested name with a slash", { format: "bom-csv", bytes, suggestedName: "a/b.csv" }],
    ["a suggested name with a drive", { format: "bom-csv", bytes, suggestedName: "C:x.csv" }],
    ["a suggested name that is dots", { format: "bom-csv", bytes, suggestedName: ".." }],
    ["a suggested name with a wildcard", { format: "bom-csv", bytes, suggestedName: "a*.csv" }],
    ["an empty suggested name", { format: "bom-csv", bytes, suggestedName: "" }],
    ["a suggested name that is too long", { format: "bom-csv", bytes, suggestedName: "x".repeat(201) }],
    ["a suggested name with a control character", { format: "bom-csv", bytes, suggestedName: "a\u0000b" }],
    ["labels that are no object", { format: "bom-csv", bytes, labels: "x" }],
    ["an unknown label field", { format: "bom-csv", bytes, labels: { defaultPath: "C:\\" } }],
    ["a label with a control character", { format: "bom-csv", bytes, labels: { title: "a\u0001" } }],
  ])("refuses %s before any dialog opens", async (_name, raw) => {
    await expect(call(own, raw)).rejects.toThrow(TypeError);
    expect(ctx.dialogs.calls).toEqual([]);
    expect(ctx.fs.ops).toEqual([]);
    expect(ctx.logs.some((l) => l.includes("abgelehnt"))).toBe(true);
  });

  it("accepts exactly the limit and a request with nothing but format and bytes", async () => {
    expect(parseExportRequest({ format: "bom-csv", bytes: new Uint8Array(MAX).fill(65) }, MAX).bytes.byteLength).toBe(MAX);
    expect(parseExportRequest({ format: "bom-csv", bytes }, MAX)).toEqual({ format: "bom-csv", bytes });
  });

  it("accepts a file with a UTF-8 byte order mark and umlauts", () => {
    const withBom = new TextEncoder().encode("\uFEFFNr.;Körper\r\n");
    expect(parseExportRequest({ format: "bom-csv", bytes: withBom }, MAX).bytes).toBe(withBom);
  });

  it("the limits are 256 MiB for geometry and 16 MiB for the table, and the format table has one extension per format in the order of the dialog", () => {
    expect(types.MAX_EXPORT_BYTES).toBe(256 * 1024 * 1024);
    expect(Object.entries(types.EXPORT_FORMATS).map(([id, f]) => [id, f.extension, f.kind, f.maxBytes])).toEqual([
      ["3mf", ".3mf", "mesh", 256 * 1024 * 1024],
      ["stl", ".stl", "mesh", 256 * 1024 * 1024],
      ["obj", ".obj", "mesh", 256 * 1024 * 1024],
      ["step", ".step", "cad", 256 * 1024 * 1024],
      ["iges", ".igs", "cad", 256 * 1024 * 1024],
      ["dxf", ".dxf", "sketch", 256 * 1024 * 1024],
      ["bom-csv", ".csv", "table", 16 * 1024 * 1024],
      ["png", ".png", "image", 96 * 1024 * 1024],
      ["svg", ".svg", "image", 96 * 1024 * 1024],
    ]);
  });

  it("the table keeps its own 16 MiB limit when the call allows more", () => {
    const big = 16 * 1024 * 1024 + 1;
    expect(() => parseExportRequest({ format: "bom-csv", bytes: new Uint8Array(big).fill(65) }, 2 * big)).toThrow(/16777216 bytes/);
  });
});

describe("export IPC: a picture", () => {
  it("has to begin like a PNG file", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parseExportRequest({ format: "png", bytes: png }, 4096).bytes).toBe(png);
    expect(() => parseExportRequest({ format: "png", bytes: new TextEncoder().encode("<svg onload=alert(1)>....") }, 4096)).toThrow(/PNG file/);
  });

  it("an SVG is the sheet of a drawing and nothing else: a script, an event, a link or another document are refused", () => {
    const sheet = (inside: string) =>
      new TextEncoder().encode(
        `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">\n<rect width="210" height="297" fill="#fff"/>\n<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">\n${inside}</g>\n</svg>\n`,
      );
    const sound = sheet('<path stroke-width="0.5" d="M0 0L10 10"/>\n');
    expect(parseExportRequest({ format: "svg", bytes: sound }, 4096).bytes).toBe(sound);
    for (const inside of ["<script>alert(1)</script>\n", '<path stroke-width="0.5" d="M0 0" onload="alert(1)"/>\n', '<image href="https://example.com/a.png"/>\n']) {
      expect(() => parseExportRequest({ format: "svg", bytes: sheet(inside) }, 4096)).toThrow(TypeError);
    }
    expect(() => parseExportRequest({ format: "svg", bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>') }, 4096)).toThrow(TypeError);
  });
});

describe("export IPC: the content of the geometry formats", () => {
  const LIMIT = 4096;
  const ascii = (text: string) => new TextEncoder().encode(text);
  /** A binary STL with n triangles; header: what the first bytes say. */
  const stl = (n: number, header = "HalfCube binary STL") => {
    const b = new Uint8Array(84 + 50 * n);
    b.set(ascii(header));
    new DataView(b.buffer).setUint32(80, n, true);
    return b;
  };
  const igesStart = ascii(`${"HalfCube IGES".padEnd(72)}S      1\n`);

  it.each([
    ["3mf", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])],
    ["stl", stl(2)],
    ["stl", stl(0)],
    ["obj", ascii("# HalfCube OBJ export\no Gehäuse\nv 0 0 0\n")],
    ["step", ascii("ISO-10303-21;\nHEADER;\n")],
    ["iges", igesStart],
    ["dxf", ascii("  0\r\nSECTION\r\n  2\r\nENTITIES\r\n  0\r\nENDSEC\r\n  0\r\nEOF\r\n")],
  ])("accepts a %s file with the frame of its format", (format, content) => {
    expect(parseExportRequest({ format, bytes: content }, LIMIT).format).toBe(format);
  });

  it.each([
    ["3mf", ascii("not a zip")],
    ["stl", ascii("solid text stl\nendsolid\n").subarray(0, 84)],
    ["stl", stl(2, "solid binary that says text")],
    ["stl", stl(2).subarray(0, 84 + 50)],
    ["stl", new Uint8Array(50)],
    ["obj", new Uint8Array([0x76, 0x00, 0x31])],
    ["step", ascii("HEADER;\n")],
    ["step", new Uint8Array([...ascii("ISO-10303-21;"), 0xff, 0xfe])],
    ["iges", ascii("short line S\n")],
    ["iges", ascii(`${"x".repeat(72)}G      1\n`)],
    ["dxf", ascii("  0\r\nSECTION\r\n")],
    ["dxf", ascii("hello\r\n  0\r\nEOF\r\n")],
  ])("refuses a %s file that is not what its format says", (format, content) => {
    expect(() => parseExportRequest({ format, bytes: content }, LIMIT)).toThrow(TypeError);
  });
});

describe("export IPC: checking a large text file", () => {
  const ascii = (text: string) => new TextEncoder().encode(text);
  const MB = 1024 * 1024;
  const LIMIT = 256 * MB;
  /** A DXF of the given size: the frame at both ends, blanks between. */
  const dxf = (size: number) => {
    const head = ascii("  0\r\nSECTION\r\n  2\r\nENTITIES\r\n");
    const tail = ascii("  0\r\nENDSEC\r\n  0\r\nEOF\r\n");
    const out = new Uint8Array(size).fill(0x20);
    out.set(head, 0);
    out.set(tail, size - tail.length);
    return out;
  };

  it("makes no string of the file: no text decoder runs over the bytes of any text format", () => {
    const decode = vi.spyOn(TextDecoder.prototype, "decode");
    try {
      const step = new Uint8Array(8 * MB).fill(0x20);
      step.set(ascii("ISO-10303-21;\n"));
      const iges = new Uint8Array(8 * MB).fill(0x20);
      iges.set(ascii(`${"HalfCube IGES".padEnd(72)}S      1\n`));
      const files = [
        ["dxf", dxf(8 * MB)],
        ["obj", new Uint8Array(8 * MB).fill(0x76)],
        ["bom-csv", new Uint8Array(8 * MB).fill(0x41)],
        ["step", step],
        ["iges", iges],
      ] as const;
      for (const [format, content] of files) expect(parseExportRequest({ format, bytes: content }, LIMIT).format).toBe(format);
      expect(decode).not.toHaveBeenCalled();
    } finally {
      decode.mockRestore();
    }
  });

  it("still finds a NUL character or a byte that is no UTF-8 anywhere in a large file, also near its last byte", () => {
    for (const format of ["obj", "bom-csv", "dxf"] as const) {
      const base = format === "dxf" ? dxf(4 * MB) : new Uint8Array(4 * MB).fill(0x76);
      for (const at of [1000, 2 * MB, 4 * MB - 70]) {
        const withNul = base.slice();
        withNul[at] = 0;
        expect(() => parseExportRequest({ format, bytes: withNul }, LIMIT), `${format} NUL at ${at}`).toThrow(TypeError);
        const broken = base.slice();
        broken[at] = 0xff;
        expect(() => parseExportRequest({ format, bytes: broken }, LIMIT), `${format} 0xFF at ${at}`).toThrow(TypeError);
      }
      expect(() => parseExportRequest({ format, bytes: base }, LIMIT)).not.toThrow();
    }
  });

  it("a DXF is judged by its head and its tail: one that does not open a section or does not end in EOF is refused", () => {
    const noEnd = dxf(2 * MB);
    noEnd.fill(0x20, noEnd.length - 12);
    expect(() => parseExportRequest({ format: "dxf", bytes: noEnd }, LIMIT)).toThrow(TypeError);
    const noStart = dxf(2 * MB);
    noStart.fill(0x20, 0, 20);
    expect(() => parseExportRequest({ format: "dxf", bytes: noStart }, LIMIT)).toThrow(TypeError);
    // The end may be followed by a line end or by nothing.
    const bare = ascii("  0\r\nSECTION\r\n  0\r\nENDSEC\r\n  0\r\nEOF");
    expect(parseExportRequest({ format: "dxf", bytes: bare }, LIMIT).format).toBe("dxf");
    // Umlauts are UTF-8 text too (a layer name), also beyond the first bytes.
    const umlaut = dxf(1 * MB);
    umlaut.set(ascii("Gehäuse"), 5000);
    expect(parseExportRequest({ format: "dxf", bytes: umlaut }, LIMIT).format).toBe("dxf");
  });
});

describe("export IPC: the target and the extension", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("writes the bytes to the chosen file and answers with its name and path", async () => {
    ctx.dialogs.picks.push(target);
    expect(await call(own, request())).toEqual({ kind: "saved", displayName: "Teil-BOM.csv", displayPath: target });
    expect(ctx.fs.files.get(target)?.bytes).toEqual(bytes);
    expect(tempFiles(ctx.fs)).toEqual([]);
  });

  it("appends the format's extension to a name that has another one: the page cannot get a different extension", async () => {
    ctx.dialogs.picks.push(join(folder, "tabelle.txt"));
    const result = await call(own, request());
    expect(result).toMatchObject({ kind: "saved", displayName: "tabelle.txt.csv" });
    expect([...ctx.fs.files.keys()]).toEqual([join(folder, "tabelle.txt.csv")]);
  });

  it("keeps a name that already ends in the extension, in any letter case", async () => {
    ctx.dialogs.picks.push(join(folder, "TABELLE.CSV"));
    expect(await call(own, request())).toMatchObject({ kind: "saved", displayName: "TABELLE.CSV" });
    expect(withExportExtension("a.csv", ".csv")).toBe("a.csv");
    expect(withExportExtension("a.exe", ".csv")).toBe("a.exe.csv");
    expect(withExportExtension("a", ".csv")).toBe("a.csv");
  });

  it("asks the dialog again for the name with the appended extension when that file exists, so the system's overwrite question covers it", async () => {
    ctx.fs.put(join(folder, "tabelle.csv"), "OLD");
    ctx.dialogs.picks.push(join(folder, "tabelle"), join(folder, "tabelle.csv"));
    const result = await call(own, request());
    expect(result).toMatchObject({ kind: "saved", displayName: "tabelle.csv" });
    expect(ctx.dialogs.calls.map((c) => c.defaultPath)).toEqual([undefined, join(folder, "tabelle.csv")]);
    expect(ctx.fs.files.get(join(folder, "tabelle.csv"))?.bytes).toEqual(bytes);
  });

  it("starts the next dialog in the folder of the last export", async () => {
    ctx.dialogs.picks.push(target, null);
    await call(own, request({ suggestedName: "Teil.csv" }));
    await call(own, request({ suggestedName: "Teil.csv" }));
    expect(ctx.dialogs.calls[1]?.defaultPath).toBe(join(dirname(target), "Teil.csv"));
  });

  it("refuses a target that is not a full path (a relative answer of the dialog)", async () => {
    ctx.dialogs.picks.push("Teil.csv");
    const result = await call(own, request());
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-003", path: "Teil.csv" } });
    expect(ctx.fs.ops).toEqual([]);
  });

  it("replaces an older file atomically: the old one stays when writing fails", async () => {
    ctx.fs.put(target, "OLD");
    ctx.fs.fail("write", (p) => p.endsWith(".tmp"), sysError("ENOSPC"));
    ctx.dialogs.picks.push(target);
    const result = await call(own, request());
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-001", systemCode: "ENOSPC", path: target } });
    expect(ctx.fs.text(target)).toBe("OLD");
    expect(tempFiles(ctx.fs)).toEqual([]);
  });
});

describe("export IPC: errors", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it.each([
    ["ENOSPC", "HC-EXPORT-001"],
    ["EDQUOT", "HC-EXPORT-001"],
    ["EACCES", "HC-EXPORT-002"],
    ["EPERM", "HC-EXPORT-002"],
    ["EROFS", "HC-EXPORT-002"],
    ["ENAMETOOLONG", "HC-EXPORT-003"],
    ["ENOENT", "HC-EXPORT-003"],
    ["EISDIR", "HC-EXPORT-003"],
    ["EIO", "HC-EXPORT-005"],
  ])("a write that fails with %s answers %s, with the system's code and text, and leaves no temporary file", async (systemCode, code) => {
    ctx.fs.fail("create", (p) => p.endsWith(".tmp"), sysError(systemCode, `${systemCode}: simulated failure`));
    ctx.dialogs.picks.push(target);
    expect(await call(own, request())).toEqual({ kind: "error", error: { code, systemCode, systemText: `${systemCode}: simulated failure`, path: target } });
    expect(ctx.fs.files.has(target)).toBe(false);
    expect(tempFiles(ctx.fs)).toEqual([]);
    expect(ctx.logs.some((l) => l.includes("fehlgeschlagen") && l.includes(code))).toBe(true);
  });

  it("a file that stays in use after the retries answers HC-EXPORT-004", async () => {
    ctx.fs.fail("rename", target, sysError("EBUSY"));
    ctx.dialogs.picks.push(target);
    expect(await call(own, request())).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-004", systemCode: "EBUSY" } });
    expect(tempFiles(ctx.fs)).toEqual([]);
  });

  it("a read-only target and a folder as target are refused with codes, nothing is replaced", async () => {
    ctx.fs.put(target, "OLD", true);
    ctx.dialogs.picks.push(target);
    expect(await call(own, request())).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-002" } });
    expect(ctx.fs.text(target)).toBe("OLD");
  });

  it("an unexpected failure of the dialog rejects the call and frees the window for the next one", async () => {
    await expect(call(own, request())).rejects.toThrow("did not script");
    ctx.dialogs.picks.push(null);
    expect(await call(own, request())).toEqual({ kind: "cancelled" });
  });

  it("a second request from the same window while its dialog is open is refused; another window is not", async () => {
    const release = ctx.dialogs.holdNext();
    ctx.dialogs.picks.push(target);
    const first = call(own, request());
    while (ctx.dialogs.calls.length === 0) await Promise.resolve();
    await expect(call(own, request())).rejects.toThrow("already waiting");
    // Another window has its own dialog (it takes the next scripted answer, so the cancel goes in front of the first window's pick).
    ctx.dialogs.picks.unshift(null);
    expect(await Promise.resolve().then(() => handlers.get(types.IPC_EXPORT_SAVE)?.({ senderFrame: own, sender: { id: 8 } }, request()))).toEqual({ kind: "cancelled" });
    expect(ctx.dialogs.calls.map((c) => c.ownerId)).toEqual([7, 8]);
    release();
    expect(await first).toMatchObject({ kind: "saved" });
    // The window is free again.
    ctx.dialogs.picks.push(null);
    expect(await call(own, request())).toEqual({ kind: "cancelled" });
  });
});

describe("export IPC: names that are not plain files (Windows)", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it.each([
    "CON", "con.csv", "NUL.txt", "Aux", "COM1", "lpt9.csv", "COM\u00b9", "CON .csv", "CONIN$", "x.csv:evil", "x:evil.csv", "x.csv::$DATA",
  ])("refuses the chosen name %s on Windows", async (name) => {
    const { isUnsafeTarget: unsafe } = await import("../../../desktop/src/files/export-ipc.ts");
    expect(unsafe(join(folder, name), true)).toBe(true);
  });

  it.each([String.raw`\\.\COM1`, String.raw`\\?\C:\x.csv`, "//./NUL"])("refuses the device path %s on Windows", async (path) => {
    const { isUnsafeTarget: unsafe } = await import("../../../desktop/src/files/export-ipc.ts");
    expect(unsafe(path, true)).toBe(true);
  });

  it.each(["console.csv", "Teil-BOM.csv", "com10.csv", "x.con.csv", "Stückliste.csv"])("accepts the chosen name %s", async (name) => {
    const { isUnsafeTarget: unsafe } = await import("../../../desktop/src/files/export-ipc.ts");
    expect(unsafe(join(folder, name), true)).toBe(false);
  });

  it("the service answers HC-EXPORT-003 and writes nothing for such a name when the system is Windows", async () => {
    if (process.platform !== "win32") return;
    for (const name of ["CON", "x.csv:evil"]) {
      ctx.dialogs.picks.push(join(folder, name));
      expect(await call(own, request())).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-003" } });
    }
    expect(ctx.fs.ops).toEqual([]);
  });

  it("refuses a suggested name with a right-to-left override or another bidirectional control", async () => {
    for (const name of ["a\u202Egnp.csv", "a\u2066b", "a\u200Fb"]) {
      await expect(call(own, request({ suggestedName: name }))).rejects.toThrow(TypeError);
    }
    expect(ctx.dialogs.calls).toEqual([]);
  });

  it("every character this process refuses in a suggested name is one the page's sanitizer replaces, so no name the page makes is refused here", async () => {
    const { sanitizeFileName, suggestedFileName } = await import("../../../app/src/export/export-file.ts");
    const refused: number[] = [];
    const leftIn: string[] = [];
    const sanitizedButRefused: string[] = [];
    // The whole range around the controls: a character that this side refuses and the other side leaves in would make an export fail on a name that is only odd.
    for (let code = 0; code <= 0x2100; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const name = `a${String.fromCodePoint(code)}b`;
      const accepts = (suggestedName: string): boolean => {
        try {
          parseExportRequest({ format: "bom-csv", bytes, suggestedName }, MAX);
          return true;
        } catch {
          return false;
        }
      };
      if (!accepts(name)) {
        refused.push(code);
        if (sanitizeFileName(name).includes(String.fromCodePoint(code))) leftIn.push(`U+${code.toString(16)}`);
      }
      // What the sanitizer makes of any name is accepted here.
      if (!accepts(`${sanitizeFileName(name)}.csv`)) sanitizedButRefused.push(`U+${code.toString(16)}`);
    }
    expect(leftIn).toEqual([]);
    expect(sanitizedButRefused).toEqual([]);
    // The bidirectional controls are among them.
    for (const code of [0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) expect(refused).toContain(code);
    expect(suggestedFileName({ components: [{ id: "root", name: "Teil\u202Egnp", bodies: [] }] }, "BOM", ".csv")).toBe("Teil_gnp-BOM.csv");
  });

  it("a full-width slash is no folder separator: it stays a name character", () => {
    expect(parseExportRequest({ format: "bom-csv", bytes, suggestedName: "a\uFF0Fb" }, MAX).suggestedName).toBe("a\uFF0Fb");
  });
});

describe("export IPC: several files into one chosen folder", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });
  const names = ["Tisch Blatt 1", "Tisch Blatt 2.csv", "Tisch Blatt 3.csv"];
  const at = (n: number) => join(folder, `Tisch Blatt ${n}.csv`);
  const ask = (channel: string, raw: unknown, id = 7, frame: Frame = own) => Promise.resolve().then(() => handlers.get(channel)?.({ senderFrame: frame, sender: { id } }, raw));
  const choose = (raw: unknown = { format: "bom-csv", names }, id = 7) => ask(types.IPC_EXPORT_CHOOSE_FOLDER, raw, id) as Promise<ExportFolderResult>;
  const part = (raw: unknown, id = 7) => ask(types.IPC_EXPORT_SAVE_PART, raw, id);
  const ticketOf = async (): Promise<string> => {
    ctx.dialogs.folders.push(folder);
    const chosen = await choose();
    if (chosen.kind !== "chosen") throw new Error(chosen.kind);
    return chosen.ticket;
  };

  it("asks once, says which files are there, and writes each under the name it had before the dialog", async () => {
    ctx.fs.put(at(2), "old");
    ctx.dialogs.folders.push(folder);
    const chosen = await choose({ format: "bom-csv", names, labels: { title: "Ordner" } });
    expect(chosen).toEqual({ kind: "chosen", ticket: expect.any(String) as string, displayPath: folder, existing: [1] });
    expect(ctx.dialogs.folderCalls).toEqual([{ ownerId: 7, labels: { title: "Ordner" }, defaultPath: undefined }]);
    const { ticket } = chosen as { ticket: string };
    for (const index of [0, 1, 2]) expect(await part({ ticket, index, bytes, replace: index === 1 })).toMatchObject({ kind: "saved", displayPath: at(index + 1) });
    expect([...ctx.fs.files.keys()].toSorted()).toEqual([at(1), at(2), at(3)]);
    expect(ctx.fs.text(at(2))).not.toBe("old");
    expect(ctx.dialogs.folderCalls).toHaveLength(1);
    // All written: the choice is used up.
    await expect(part({ ticket, index: 0, bytes, replace: false })).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
  });

  it("never replaces a file the user was not asked about, or did not agree to", async () => {
    ctx.fs.put(at(1), "old");
    const ticket = await ticketOf();
    ctx.fs.put(at(3), "came meanwhile");
    expect(await part({ ticket, index: 0, bytes, replace: false })).toEqual({ kind: "exists", displayPath: at(1) });
    expect(await part({ ticket, index: 2, bytes, replace: true })).toEqual({ kind: "exists", displayPath: at(3) });
    expect([ctx.fs.text(at(1)), ctx.fs.text(at(3))]).toEqual(["old", "came meanwhile"]);
  });

  it("a ticket is good for its window, its files and its format only, each file once, until the next choice", async () => {
    const ticket = await ticketOf();
    for (const [raw, id] of [
      [{ ticket, index: 0, bytes, replace: false }, 8],
      [{ ticket: `${ticket}x`, index: 0, bytes, replace: false }, 7],
      [{ ticket, index: 3, bytes, replace: false }, 7],
      [{ ticket, index: -1, bytes, replace: false }, 7],
      [{ ticket, index: 0.5, bytes, replace: false }, 7],
      [{ ticket, index: 0, bytes, replace: "yes" }, 7],
      [{ ticket, index: 0, bytes, replace: false, name: "other.csv" }, 7],
      [{ ticket, index: 0, bytes, replace: false, path: "C:\\x.csv" }, 7],
      [{ ticket, index: 0, bytes: new Uint8Array([0x41, 0]), replace: false }, 7],
      [{ ticket, index: 0, bytes: new Uint8Array(MAX + 1).fill(65), replace: false }, 7],
    ] as const) await expect(part(raw, id)).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
    expect(ctx.fs.files.size).toBe(0);
    expect(await part({ ticket, index: 0, bytes, replace: false })).toMatchObject({ kind: "saved" });
    await expect(part({ ticket, index: 0, bytes, replace: true })).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
    const next = await ticketOf();
    await expect(part({ ticket, index: 1, bytes, replace: false })).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
    expect(await part({ ticket: next, index: 1, bytes, replace: false })).toMatchObject({ kind: "saved" });
  });

  it("refuses names that are no plain file names before any dialog opens", async () => {
    for (const bad of [[], "a", ["../x"], ["a/b"], ["C:\\x"], ["x.csv:evil"], ["a", "A"], ["a", "a.csv"], ["\u00e4", "a\u0308"], ["a\u202Eb"], [""], [3], Array.from({ length: types.MAX_FOLDER_EXPORT_FILES + 1 }, (_, i) => `n${i}`)]) {
      await expect(choose({ format: "bom-csv", names: bad })).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
    }
    await expect(choose({ format: "exe", names })).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
    await expect(choose({ format: "bom-csv", names, folder: "C:\\" })).rejects.toThrow(/^(This f|export|bytes|suggestedName)/);
    for (const name of ["CON", "nul.csv", "COM1"]) expect(() => parseFolderRequest({ format: "bom-csv", names: [name] }, true)).toThrow(TypeError);
    expect(ctx.dialogs.folderCalls).toEqual([]);
  });

  it("writes nothing for a closed dialog, a folder without a full path and a foreign page", async () => {
    ctx.dialogs.folders.push(null, "exports");
    expect(await choose()).toEqual({ kind: "cancelled" });
    expect(await choose()).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-003", path: "exports" } });
    for (const channel of [types.IPC_EXPORT_CHOOSE_FOLDER, types.IPC_EXPORT_SAVE_PART]) await expect(ask(channel, { format: "bom-csv", names }, 7, iframe)).rejects.toThrow("Only the program's own page");
    expect(ctx.dialogs.folderCalls).toHaveLength(2);
    expect(ctx.fs.files.size).toBe(0);
  });

  it("one file that cannot be written says why and the next one is still written", async () => {
    const ticket = await ticketOf();
    ctx.fs.fail("rename", (p) => p.includes("Blatt 1"), sysError("ENOSPC"));
    expect(await part({ ticket, index: 0, bytes, replace: false })).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-001", path: at(1) } });
    expect(await part({ ticket, index: 1, bytes, replace: false })).toMatchObject({ kind: "saved" });
    expect(tempFiles(ctx.fs)).toEqual([]);
  });
});
