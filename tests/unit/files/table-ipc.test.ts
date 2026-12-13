// The IPC of the table files (desktop/src/files/table-ipc.ts): only the main frame of the program's own page may call, the arguments are checked again, the page
// reaches no path, the extension is .csv, a file over the limit is neither written nor read, and a failure is an answer with a code and the file name only.
import { dirname, join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Event = { senderFrame: Frame; sender: { id: number } };
type Handler = (event: Event, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler), on: vi.fn<() => void>() },
}));

const { TableFileService, installTableIpc, parseTableOpenRequest, parseTableSaveRequest } = await import("../../../desktop/src/files/table-ipc.ts");
const types = await import("../../../app/src/files/table-file-types.ts");
const { FakeFs, FakeSystem, sysError } = await import("./helpers.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const MAX = 200;
const folder = resolve("work", "tables");
const target = join(folder, "Teil-Parameter.csv");
const bytes = new TextEncoder().encode("Name;Ausdruck\r\nBreite;40 mm\r\n");

class TableDialogs {
  readonly openPicks: Array<string | null> = [];
  readonly savePicks: Array<string | null> = [];
  readonly openCalls: Array<{ ownerId: number; labels?: unknown; defaultDir?: string }> = [];
  readonly saveCalls: Array<{ ownerId: number; labels?: unknown; defaultPath?: string }> = [];

  async open(ownerId: number, options: { labels?: unknown; defaultDir?: string }): Promise<string | null> {
    this.openCalls.push({ ownerId, ...options });
    if (this.openPicks.length === 0) throw new Error("The test did not script an open dialog answer.");
    return this.openPicks.shift() ?? null;
  }

  async save(ownerId: number, options: { labels?: unknown; defaultPath?: string }): Promise<string | null> {
    this.saveCalls.push({ ownerId, ...options });
    if (this.savePicks.length === 0) throw new Error("The test did not script a save dialog answer.");
    return this.savePicks.shift() ?? null;
  }
}

function setup() {
  handlers.clear();
  const fs = new FakeFs();
  const system = new FakeSystem();
  const dialogs = new TableDialogs();
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const service = new TableFileService({ fs, system, dialogs, maxBytes: MAX, log });
  installTableIpc({ service, isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"), log });
  return { fs, dialogs, logs, service };
}
type Ctx = ReturnType<typeof setup>;

const save = (frame: Frame, ...args: unknown[]) => Promise.resolve().then(() => handlers.get(types.IPC_TABLE_SAVE)?.({ senderFrame: frame, sender: { id: 7 } }, ...args));
const open = (frame: Frame, ...args: unknown[]) => Promise.resolve().then(() => handlers.get(types.IPC_TABLE_OPEN)?.({ senderFrame: frame, sender: { id: 7 } }, ...args));

describe("table IPC: who may call", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("refuses an embedded frame, a foreign page and a missing frame for both channels, opens no dialog and logs it", async () => {
    for (const frame of [iframe, foreign, null]) {
      await expect(save(frame, { bytes })).rejects.toThrow("Only the program's own page may use table files.");
      await expect(open(frame, {})).rejects.toThrow("Only the program's own page may use table files.");
    }
    expect(ctx.dialogs.saveCalls).toEqual([]);
    expect(ctx.dialogs.openCalls).toEqual([]);
    expect(ctx.logs.filter((l) => l.includes("abgelehnt"))).toHaveLength(6);
  });
});

describe("table IPC: saving", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("opens the dialog with the window's id, the labels and the suggested name with the extension, and writes the bytes to what the user chose", async () => {
    ctx.dialogs.savePicks.push(target);
    const answer = await save(own, { bytes, suggestedName: "Teil-Parameter", labels: { title: "Speichern", filterName: "CSV-Dateien" } });
    expect(answer).toEqual({ kind: "saved", displayName: "Teil-Parameter.csv", displayPath: target });
    expect(ctx.dialogs.saveCalls).toEqual([{ ownerId: 7, labels: { title: "Speichern", filterName: "CSV-Dateien" }, defaultPath: "Teil-Parameter.csv" }]);
    expect(ctx.fs.files.get(target)?.bytes).toEqual(bytes);
    expect([...ctx.fs.files.keys()].filter((p) => p.endsWith(".tmp"))).toEqual([]);
  });

  it("puts .csv on a chosen name without it, and starts the next dialog in the folder of the last file", async () => {
    ctx.dialogs.savePicks.push(join(folder, "Teile"), null);
    expect(await save(own, { bytes })).toMatchObject({ kind: "saved", displayName: "Teile.csv" });
    expect(await save(own, { bytes, suggestedName: "Neu" })).toEqual({ kind: "cancelled" });
    expect(ctx.dialogs.saveCalls[1]?.defaultPath).toBe(join(dirname(join(folder, "Teile.csv")), "Neu.csv"));
  });

  it("answers a cancelled dialog without writing", async () => {
    ctx.dialogs.savePicks.push(null);
    expect(await save(own, { bytes })).toEqual({ kind: "cancelled" });
    expect(ctx.fs.files.size).toBe(0);
  });

  it("answers a failed write with a code and the path, and leaves no half file", async () => {
    ctx.fs.fail("write", (p) => p.endsWith(".tmp"), sysError("EACCES", "EACCES: permission denied"));
    ctx.dialogs.savePicks.push(target);
    const answer = (await save(own, { bytes })) as { kind: string; error: { code: string; systemCode: string; path: string } };
    expect(answer.kind).toBe("error");
    expect(answer.error.code).toMatch(/^HC-EXPORT-00\d$/);
    expect(answer.error.systemCode).toBe("EACCES");
    expect(ctx.fs.files.size).toBe(0);
  });

  it("refuses a target that is not a full path before writing", async () => {
    ctx.dialogs.savePicks.push("relative.csv");
    expect(await save(own, { bytes })).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-003" } });
    expect(ctx.fs.files.size).toBe(0);
  });

  it("allows only one question at a time in a window", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolveHeld) => (release = resolveHeld));
    ctx.dialogs.save = async () => {
      await held;
      return null;
    };
    const first = save(own, { bytes });
    await Promise.resolve();
    await expect(save(own, { bytes })).rejects.toThrow("already waiting");
    release();
    expect(await first).toEqual({ kind: "cancelled" });
  });
});

describe("table IPC: opening", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("reads the chosen file and answers its name and bytes, never its folder", async () => {
    const path = join(folder, "Eingang.csv");
    ctx.fs.put(path, bytes);
    ctx.dialogs.openPicks.push(path);
    const answer = (await open(own, { labels: { title: "Öffnen", filterName: "CSV" } })) as { kind: string; displayName: string; bytes: Uint8Array };
    expect(answer).toMatchObject({ kind: "opened", displayName: "Eingang.csv" });
    expect(answer.bytes).toEqual(bytes);
    expect(JSON.stringify(answer)).not.toContain("tables");
    expect(ctx.dialogs.openCalls[0]).toMatchObject({ ownerId: 7, labels: { title: "Öffnen", filterName: "CSV" } });
  });

  it("answers a cancelled dialog, and reads from the folder of the last file next time", async () => {
    const path = join(folder, "a.txt");
    ctx.fs.put(path, bytes);
    ctx.dialogs.openPicks.push(path, null);
    expect(await open(own, undefined)).toMatchObject({ kind: "opened", displayName: "a.txt" });
    expect(await open(own, {})).toEqual({ kind: "cancelled" });
    expect(ctx.dialogs.openCalls[1]?.defaultDir).toBe(folder);
  });

  it("refuses a file of another kind, a file over the limit, and a file that is not there, each with a code and only the file name", async () => {
    const exe = join(folder, "x.exe");
    const big = join(folder, "big.csv");
    ctx.fs.put(exe, bytes);
    ctx.fs.put(big, new Uint8Array(MAX + 1).fill(65));
    ctx.dialogs.openPicks.push(exe, big, join(folder, "fehlt.csv"));
    expect(await open(own, {})).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", path: "x.exe" } });
    expect(await open(own, {})).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", path: "big.csv", maxSize: MAX } });
    const missing = (await open(own, {})) as { kind: string; error: { code: string; path: string; systemText: string } };
    expect(missing).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", path: "fehlt.csv" } });
    expect(missing.error.systemText).not.toContain(folder);
  });
});

describe("table IPC: arguments", () => {
  it.each([
    ["no request", undefined],
    ["a string", "x"],
    ["an array", []],
    ["no bytes", {}],
    ["bytes as an array", { bytes: [65, 66] }],
    ["empty bytes", { bytes: new Uint8Array(0) }],
    ["bytes over the limit", { bytes: new Uint8Array(MAX + 1).fill(65) }],
    ["bytes that are not UTF-8", { bytes: new Uint8Array([0x41, 0xff, 0xfe]) }],
    ["bytes with a NUL character", { bytes: new Uint8Array([0x41, 0x00]) }],
    ["a path field", { bytes, path: "C:\\x.csv" }],
    ["a suggested name with a folder", { bytes, suggestedName: "..\\x.csv" }],
    ["labels that are no object", { bytes, labels: "x" }],
    ["an unknown label field", { bytes, labels: { defaultPath: "C:\\" } }],
  ])("refuses a save with %s", (_name, raw) => {
    expect(() => parseTableSaveRequest(raw, MAX)).toThrow(TypeError);
  });

  it("accepts a save with only bytes, and an open without a request, with labels, and refuses unknown fields there", () => {
    expect(parseTableSaveRequest({ bytes }, MAX)).toEqual({ bytes });
    expect(parseTableOpenRequest(undefined)).toEqual({});
    expect(parseTableOpenRequest({ labels: { title: "T" } })).toEqual({ labels: { title: "T" } });
    expect(() => parseTableOpenRequest({ path: "C:\\x.csv" })).toThrow(TypeError);
    expect(() => parseTableOpenRequest("x")).toThrow(TypeError);
  });

  it("refuses bad requests at the channel before any dialog opens, and logs them", async () => {
    const ctx = setup();
    await expect(save(own, { bytes, path: "C:\\x.csv" })).rejects.toThrow(TypeError);
    await expect(open(own, { path: "C:\\x.csv" })).rejects.toThrow(TypeError);
    expect(ctx.dialogs.saveCalls).toEqual([]);
    expect(ctx.dialogs.openCalls).toEqual([]);
    expect(ctx.logs.filter((l) => l.includes("abgelehnt"))).toHaveLength(2);
  });
});
