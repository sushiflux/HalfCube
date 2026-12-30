// The IPC of the pictures that give the light (desktop/src/files/light-ipc.ts): only the main frame of the program's own page may call, the arguments are checked
// again, the page reaches no path, only .hdr and .exr are read, a file over the limit is not, and a failure is an answer with a code and the file name only.
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Handler = (event: { senderFrame: Frame; sender: { id: number } }, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({ ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } }));

const { LightFileService, installLightIpc, parseLightOpenRequest } = await import("../../../desktop/src/files/light-ipc.ts");
const { IPC_LIGHT_OPEN } = await import("../../../app/src/files/light-file-types.ts");
const { FakeFs } = await import("./helpers.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const MAX = 200;
const folder = resolve("work", "pictures");
const bytes = new Uint8Array([35, 63, 1, 2]);

function setup(...picks: (string | null)[]) {
  handlers.clear();
  const fs = new FakeFs(), logs: string[] = [];
  const dialog = vi.fn<(id: number, options: object) => Promise<string | null>>(async () => picks.shift() ?? null);
  installLightIpc({ service: new LightFileService({ fs, dialog, maxBytes: MAX }), isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"), log: (line) => logs.push(line) });
  const open = (frame: Frame, ...args: unknown[]) => Promise.resolve().then(() => handlers.get(IPC_LIGHT_OPEN)!({ senderFrame: frame, sender: { id: 7 } }, ...args));
  return { fs, dialog, logs, open };
}

describe("light IPC", () => {
  beforeEach(() => handlers.clear());

  it("refuses an embedded frame, a foreign page, a missing frame and wrong arguments before any dialog", async () => {
    const { open, dialog, logs } = setup();
    for (const frame of [{ url: "app://halfcube/index.html", parent: own }, { url: "https://example.com/", parent: null }, null]) await expect(open(frame, {})).rejects.toThrow("Only the program's own page");
    for (const raw of ["x", [], { path: "C:\\x.hdr" }, { labels: "x" }, { labels: { defaultPath: "C:\\" } }]) await expect(open(own, raw)).rejects.toThrow(TypeError);
    expect(dialog).not.toHaveBeenCalled();
    expect(logs).toHaveLength(8);
    expect(parseLightOpenRequest(undefined)).toEqual({});
  });

  it("answers the name and the bytes, never the folder, and begins there the next time", async () => {
    const path = join(folder, "Hof.HDR"), { open, dialog, fs } = setup(path, null);
    fs.put(path, bytes);
    const labels = { title: "Öffnen", filterName: "Bilder" };
    const answer = await open(own, { labels });
    expect(answer).toEqual({ kind: "opened", displayName: "Hof.HDR", bytes });
    expect(await open(own)).toEqual({ kind: "cancelled" });
    expect(dialog.mock.calls).toEqual([[7, { labels }], [7, { defaultDir: folder }]]);
  });

  it("does not read another kind, a file over the limit or one that is not there", async () => {
    const other = join(folder, "x.exe"), big = join(folder, "gross.exr"), { open, fs } = setup(other, big, join(folder, "fehlt.hdr"));
    const read = vi.spyOn(fs, "readFile");
    fs.put(other, bytes);
    fs.put(big, new Uint8Array(MAX + 1));
    expect(await open(own, {})).toEqual({ kind: "other", displayName: "x.exe" });
    expect(await open(own, {})).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", path: "gross.exr", size: MAX + 1, maxSize: MAX } });
    expect(read).not.toHaveBeenCalled();
    const missing = await open(own, {});
    expect(missing).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", path: "fehlt.hdr" } });
    expect(JSON.stringify(missing)).not.toContain("pictures");
  });

  it("asks once at a time in a window", async () => {
    const { open, dialog } = setup();
    let answer!: (path: null) => void;
    dialog.mockImplementation(() => new Promise((done) => (answer = done)));
    const first = open(own, {});
    await vi.waitFor(() => expect(dialog).toHaveBeenCalled());
    await expect(open(own, {})).rejects.toThrow("already waiting");
    answer(null);
    expect(await first).toEqual({ kind: "cancelled" });
  });
});
