// The IPC of saving a PDF (desktop/src/files/pdf-ipc.ts): only the main frame of the program's own page may call, the arguments are checked again, the page reaches
// no path, the extension is .pdf, only a PDF within the limit is written, and a failed write leaves the old file or none.
import { dirname, join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Handler = (event: { senderFrame: Frame; sender: { id: number } }, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler), on: vi.fn<() => void>() },
}));

const { PdfFileService, installPdfIpc, parsePdfSaveRequest } = await import("../../../desktop/src/files/pdf-ipc.ts");
const { IPC_PDF_SAVE, MAX_PDF_BYTES } = await import("../../../app/src/files/pdf-file-types.ts");
const { FakeFs, FakeSystem, sysError } = await import("./helpers.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const folder = resolve("work", "pdf");
const target = join(folder, "Platte.pdf");
const bytes = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

function setup() {
  handlers.clear();
  const fs = new FakeFs();
  const picks: (string | null)[] = [];
  const calls: { ownerId: number; labels?: unknown; defaultPath?: string }[] = [];
  const logs: string[] = [];
  const dialogs = {
    async save(ownerId: number, options: { labels?: unknown; defaultPath?: string }): Promise<string | null> {
      calls.push({ ownerId, ...options });
      if (picks.length === 0) throw new Error("The test did not script a save dialog answer.");
      return picks.shift() ?? null;
    },
  };
  const log = (line: string) => logs.push(line);
  const service = new PdfFileService({ fs, system: new FakeSystem(), dialogs, log });
  installPdfIpc({ service, isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"), log });
  return { fs, picks, calls, logs, dialogs };
}

const save = (frame: Frame, raw: unknown) => Promise.resolve().then(() => handlers.get(IPC_PDF_SAVE)?.({ senderFrame: frame, sender: { id: 7 } }, raw));

describe("PDF IPC", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("refuses an embedded frame, a foreign page and a missing frame, opens no dialog and logs it", async () => {
    for (const frame of [{ url: "app://halfcube/index.html", parent: own }, { url: "https://example.com/", parent: null }, null]) {
      await expect(save(frame, { bytes })).rejects.toThrow("Only the program's own page may save PDF files.");
    }
    expect(ctx.calls).toEqual([]);
    expect(ctx.logs).toHaveLength(3);
  });

  it("writes the bytes to what the user chose and offers the suggested name with the extension", async () => {
    ctx.picks.push(target);
    expect(await save(own, { bytes, suggestedName: "Platte", labels: { title: "Als PDF" } })).toEqual({ kind: "saved", displayName: "Platte.pdf", displayPath: target });
    expect(ctx.calls).toEqual([{ ownerId: 7, labels: { title: "Als PDF" }, defaultPath: "Platte.pdf" }]);
    expect(ctx.fs.files.get(target)?.bytes).toEqual(bytes);
    expect([...ctx.fs.files.keys()].filter((p) => p.endsWith(".tmp"))).toEqual([]);
  });

  it("puts .pdf on a name without it, overwrites, and starts the next dialog in that folder", async () => {
    ctx.fs.put(target, "old");
    ctx.picks.push(target, join(folder, "Zwei"), null);
    expect(await save(own, { bytes })).toMatchObject({ kind: "saved" });
    expect(ctx.fs.files.get(target)?.bytes).toEqual(bytes);
    expect(await save(own, { bytes })).toMatchObject({ kind: "saved", displayName: "Zwei.pdf" });
    expect(await save(own, { bytes, suggestedName: "Neu" })).toEqual({ kind: "cancelled" });
    expect(ctx.calls[2]?.defaultPath).toBe(join(dirname(target), "Neu.pdf"));
  });

  it("answers a failed write with a code and leaves the old file as it was, with no part of the new one", async () => {
    ctx.fs.put(target, "old");
    ctx.fs.fail("write", (p) => p.endsWith(".tmp"), sysError("ENOSPC", "ENOSPC: no space left on device"));
    ctx.picks.push(target);
    expect(await save(own, { bytes })).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-001", systemCode: "ENOSPC", path: target } });
    expect(ctx.fs.text(target)).toBe("old");
    expect([...ctx.fs.files.keys()]).toEqual([target]);
  });

  it("refuses a target that is not a full path, and a second question while one is open", async () => {
    ctx.picks.push("relative.pdf");
    expect(await save(own, { bytes })).toMatchObject({ kind: "error", error: { code: "HC-EXPORT-003" } });
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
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

  it.each([
    ["no request", undefined],
    ["no bytes", {}],
    ["bytes as an array", { bytes: [37, 80] }],
    ["empty bytes", { bytes: new Uint8Array(0) }],
    ["another format", { bytes: new TextEncoder().encode("MZ this is a program %%EOF\n") }],
    ["a cut off PDF", { bytes: bytes.subarray(0, 20) }],
    ["a path field", { bytes, path: "C:\\x.pdf" }],
    ["a suggested name with a folder", { bytes, suggestedName: "..\\x.pdf" }],
    ["labels that are no object", { bytes, labels: "x" }],
  ])("refuses a save with %s", (_name, raw) => {
    expect(() => parsePdfSaveRequest(raw, MAX_PDF_BYTES)).toThrow(TypeError);
  });

  it("refuses bytes over the limit", () => {
    expect(() => parsePdfSaveRequest({ bytes }, bytes.length - 1)).toThrow(TypeError);
  });
});

describe("opening the saved PDF", () => {
  it("opens only what this window saved last; the page names no path", async () => {
    const { fs, dialogs } = setup();
    const opened: string[] = [];
    const service = new PdfFileService({ fs, system: new FakeSystem(), dialogs, shell: { openPath: (path) => {
      opened.push(`file ${path}`);
      return Promise.resolve("");
    }, showItem: (path) => void opened.push(`folder ${path}`) }, log: () => undefined });
    expect(await service.show(7, "file")).toMatchObject({ ok: false });
    dialogs.save = () => Promise.resolve(target);
    await service.save(7, { bytes });
    expect(await service.show(8, "file")).toMatchObject({ ok: false });
    expect(await service.show(7, "file")).toEqual({ ok: true });
    expect(await service.show(7, "folder")).toEqual({ ok: true });
    expect(opened).toEqual([`file ${target}`, `folder ${target}`]);
    await expect(service.show(7, "C:/Windows")).rejects.toThrow(TypeError);
  });
});
