// The video file channel (desktop/src/files/video-ipc.ts): only the main frame of the program's own page may call, the arguments are checked again in the
// main process, the page never sees a path, one video at a time, and however a video ends early no part file stays and an older file is unchanged.
// Electron is replaced by a fake ipcMain; the first part runs on an in-memory file system with faults, the second one on the real disk.
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import type { VideoBeginResult } from "../../../app/src/files/video-types.ts";
import type { PartFile, VideoFsPort } from "../../../desktop/src/files/video-ipc.ts";

type Frame = { url: string; parent: unknown } | null;
type Handler = (event: { senderFrame: Frame; sender: { id: number } }, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler), on: vi.fn<() => void>() },
}));

const { installVideoIpc, VideoFileService } = await import("../../../desktop/src/files/video-ipc.ts");
const { nodeSystem, nodeVideoFs } = await import("../../../desktop/src/files/node-ports.ts");
const types = await import("../../../app/src/files/video-types.ts");
const { FakeFs, FakeSystem, sysError } = await import("./helpers.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const folder = resolve("work", "videos");
const target = join(folder, "Nachttisch.mp4");
const WINDOW = 7;

/** The first bytes of an MP4 file and some content; `fill` makes two of them different. */
function mp4(length = 32, fill = 1): Uint8Array {
  const out = new Uint8Array(length).fill(fill);
  out.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
  return out;
}

class FakeVideoFs extends FakeFs implements VideoFsPort {
  /** False: the bytes are not kept, only the length (for lengths no memory holds). */
  keep = true;
  readonly positions: number[] = [];

  async createPart(path: string): Promise<PartFile> {
    this.step("create", path);
    await this.pass("create", path);
    if (this.files.has(path)) throw sysError("EEXIST");
    this.files.set(path, { bytes: new Uint8Array(), readOnly: false });
    let open = true;
    const file = () => {
      const f = this.files.get(path);
      if (!open || !f) throw sysError("EBADF");
      return f;
    };
    return {
      write: async (bytes, position) => {
        await this.pass("write", path);
        this.step("write", path);
        this.positions.push(position);
        const f = file();
        if (!this.keep && position > 0) return;
        const next = new Uint8Array(Math.max(f.bytes.byteLength, position + bytes.byteLength));
        next.set(f.bytes);
        next.set(bytes, position);
        f.bytes = next;
      },
      read: async (length, position) => file().bytes.slice(position, position + length),
      truncate: async (size) => {
        this.step("truncate", path);
        const f = file();
        f.bytes = f.bytes.slice(0, size);
      },
      sync: async () => this.step("sync", path),
      close: async () => {
        this.step("close", path);
        open = false;
      },
    };
  }
}

function setup(fs: VideoFsPort, system: Pick<InstanceType<typeof FakeSystem>, "randomHex" | "sleep"> = new FakeSystem(), maxBytes: number = types.MAX_VIDEO_BYTES) {
  handlers.clear();
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const picks: Array<string | null> = [];
  const asked: Array<{ ownerId: number; labels?: unknown; defaultPath?: string }> = [];
  const shown: string[] = [];
  let waiting: Promise<void> | null = null;
  const service = new VideoFileService({
    fs,
    system,
    dialogs: {
      save: async (ownerId, options) => {
        asked.push({ ownerId, ...options });
        await waiting;
        const pick = picks.shift();
        if (pick === undefined) throw new Error("The test did not script a save dialog answer.");
        return pick;
      },
    },
    showItem: (path) => shown.push(path),
    maxBytes,
    log,
  });
  const ipc = installVideoIpc({ service, isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"), log });
  /** The save dialog stays open until the returned function is called. */
  const holdDialog = () => {
    let open!: () => void;
    waiting = new Promise<void>((done) => (open = done));
    return open;
  };
  return { service, ipc, logs, picks, asked, shown, holdDialog };
}

const callAs = (frame: Frame, windowId: number, channel: string, raw?: unknown) => Promise.resolve().then(() => handlers.get(channel)?.({ senderFrame: frame, sender: { id: windowId } }, raw));
const call = (channel: string, raw?: unknown) => callAs(own, WINDOW, channel, raw);
const write = (id: string, position: number, bytes: Uint8Array) => call(types.IPC_VIDEO_WRITE, { id, position, bytes });
const finish = (id: string, size: number) => call(types.IPC_VIDEO_FINISH, { id, size });

/** Begins a video on `path` and answers its id. */
async function start(ctx: ReturnType<typeof setup>, path = target): Promise<string> {
  ctx.picks.push(path);
  const begun = (await call(types.IPC_VIDEO_BEGIN)) as VideoBeginResult;
  if (begun.kind !== "ready") throw new Error(`begin answered ${JSON.stringify(begun)}`);
  return begun.id;
}

describe("video file channel", () => {
  let fs: FakeVideoFs;
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    fs = new FakeVideoFs();
    ctx = setup(fs);
  });

  const parts = () => [...fs.files.keys()].filter((p) => p.endsWith(".tmp"));
  /** Nothing of the unfinished video is left, the older file is as it was, and the next video can begin. */
  async function expectClean(): Promise<void> {
    expect(parts()).toEqual([]);
    expect(fs.text(target)).toBe("OLD");
    ctx.picks.push(null);
    expect(await call(types.IPC_VIDEO_BEGIN)).toEqual({ kind: "cancelled" });
  }

  describe("who may call, and with what", () => {
    it("refuses an embedded frame, a foreign page and a missing frame on every channel; the running video is not touched", async () => {
      const id = await start(ctx);
      const calls: Array<[string, unknown]> = [
        [types.IPC_VIDEO_BEGIN, undefined],
        [types.IPC_VIDEO_WRITE, { id, position: 0, bytes: mp4() }],
        [types.IPC_VIDEO_FINISH, { id, size: 0 }],
        [types.IPC_VIDEO_ABORT, id],
        [types.IPC_VIDEO_REVEAL, id],
      ];
      for (const frame of [iframe, foreign, null]) {
        for (const [channel, raw] of calls) await expect(callAs(frame, WINDOW, channel, raw)).rejects.toThrow("Only the program's own page may write videos.");
      }
      expect(ctx.asked).toHaveLength(1);
      expect(parts()).toHaveLength(1);
      expect(await write(id, 0, mp4())).toEqual({ kind: "written" });
    });

    it.each([
      ["a path", { path: "C:\\x.mp4" }],
      ["a name with a folder", { suggestedName: "..\\x.mp4" }],
      ["an unknown label", { labels: { defaultPath: "C:\\" } }],
      ["no object", "x.mp4"],
    ])("begin refuses %s before any dialog opens", async (_what, raw) => {
      await expect(call(types.IPC_VIDEO_BEGIN, raw)).rejects.toThrow(TypeError);
      expect(ctx.asked).toEqual([]);
    });

    it("a wrong id, or the right one from another window, changes nothing", async () => {
      const id = await start(ctx);
      const wrong = "f".repeat(32);
      await expect(write(wrong, 0, mp4())).rejects.toThrow("unknown in this window");
      await expect(finish(wrong, 0)).rejects.toThrow("unknown in this window");
      await call(types.IPC_VIDEO_ABORT, wrong);
      await expect(callAs(own, 8, types.IPC_VIDEO_WRITE, { id, position: 0, bytes: mp4() })).rejects.toThrow("unknown in this window");
      await callAs(own, 8, types.IPC_VIDEO_ABORT, id);
      expect(await write(id, 0, mp4())).toEqual({ kind: "written" });
      expect(await finish(id, 32)).toEqual({ kind: "saved", name: "Nachttisch.mp4" });
    });
  });

  describe("the target", () => {
    it("the page gets an id and the name, never a folder; the part file lies beside the target", async () => {
      ctx.picks.push(target);
      const begun = await call(types.IPC_VIDEO_BEGIN, { suggestedName: "Nachttisch", labels: { title: "Video speichern" } });
      expect(begun).toEqual({ kind: "ready", id: expect.stringMatching(/^[0-9a-f]{32}$/) as string, name: "Nachttisch.mp4" });
      expect(ctx.asked).toEqual([{ ownerId: WINDOW, labels: { title: "Video speichern" }, defaultPath: "Nachttisch.mp4" }]);
      expect(parts().map((p) => dirname(p))).toEqual([folder]);
    });

    it("always ends in .mp4, and the dialog asks again when that file exists", async () => {
      fs.put(target, "OLD");
      ctx.picks.push(join(folder, "Nachttisch"), null);
      expect(await call(types.IPC_VIDEO_BEGIN)).toEqual({ kind: "cancelled" });
      expect(ctx.asked[1]?.defaultPath).toBe(target);
    });

    it("refuses a relative answer, a read-only file and a folder that cannot be written before any work is done", async () => {
      ctx.picks.push("x.mp4");
      expect(await call(types.IPC_VIDEO_BEGIN)).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-003", name: "x.mp4" } });
      fs.put(target, "OLD", true);
      ctx.picks.push(target);
      expect(await call(types.IPC_VIDEO_BEGIN)).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-002" } });
      fs.put(target, "OLD");
      fs.fail("create", () => true, sysError("EACCES", `EACCES: permission denied, open '${join(folder, "~x.tmp")}'`), 1);
      ctx.picks.push(target);
      expect(await call(types.IPC_VIDEO_BEGIN)).toEqual({ kind: "error", error: { code: "HC-VIDEO-002", systemCode: "EACCES", systemText: "EACCES: permission denied, open '~x.tmp'", name: "Nachttisch.mp4" } });
      await expectClean();
    });

    it("a dialog that fails frees the place", async () => {
      await expect(call(types.IPC_VIDEO_BEGIN)).rejects.toThrow("did not script");
      fs.put(target, "OLD");
      await expectClean();
    });
  });

  describe("a good video", () => {
    it("replaces the older file only at the end; earlier bytes can be written again and the rest is cut off", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, new Uint8Array(40).fill(9));
      await write(id, 40, new Uint8Array(40).fill(9));
      await write(id, 0, mp4(32, 5));
      expect(fs.text(target)).toBe("OLD");
      expect(await finish(id, 50)).toEqual({ kind: "saved", name: "Nachttisch.mp4" });
      const saved = fs.files.get(target)!.bytes;
      expect(saved).toHaveLength(50);
      expect([...saved.subarray(8, 32)]).toEqual(Array<number>(24).fill(5));
      expect([...saved.subarray(32)]).toEqual(Array<number>(18).fill(9));
      expect(parts()).toEqual([]);
      expect(fs.ops.findIndex((o) => o.startsWith("sync"))).toBeLessThan(fs.ops.findIndex((o) => o.startsWith("rename")));
    });

    it("the next dialog starts in the folder of the last video", async () => {
      const id = await start(ctx);
      await write(id, 0, mp4());
      await finish(id, 32);
      ctx.picks.push(null);
      await call(types.IPC_VIDEO_BEGIN, { suggestedName: "Zwei" });
      expect(ctx.asked[1]?.defaultPath).toBe(join(folder, "Zwei.mp4"));
    });

    it("goes on beyond 4 GiB with exact positions, up to the largest size", async () => {
      fs.keep = false;
      const piece = mp4(types.MAX_VIDEO_PIECE_BYTES);
      const limit = 5 * 1024 ** 3;
      ctx = setup(fs, new FakeSystem(), limit);
      fs.put(target, "OLD");
      const id = await start(ctx);
      for (let position = 0; position < limit; position += piece.byteLength) expect(await write(id, position, piece)).toEqual({ kind: "written" });
      expect(fs.positions.at(-1)).toBe(limit - piece.byteLength);
      expect(fs.positions.at(-1)).toBeGreaterThan(2 ** 32);
      expect(await write(id, limit, mp4())).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-006", maxSize: limit } });
      await expectClean();
    });
  });

  describe("calls that break the rules end the video and leave nothing behind", () => {
    const piece = (extra: Record<string, unknown>) => (id: string) => call(types.IPC_VIDEO_WRITE, { id, position: 0, bytes: mp4(), ...extra });
    it.each<[string, (id: string) => Promise<unknown>]>([
      ["a piece over the limit", piece({ bytes: new Uint8Array(types.MAX_VIDEO_PIECE_BYTES + 1) })],
      ["an empty piece", piece({ bytes: new Uint8Array() })],
      ["bytes that are no Uint8Array", piece({ bytes: [1, 2] })],
      ["a position behind the end", piece({ position: 33 })],
      ["a negative position", piece({ position: -1 })],
      ["a fraction as position", piece({ position: 0.5 })],
      ["a position no double holds exactly", piece({ position: 2 ** 53 })],
      ["NaN as position", piece({ position: Number.NaN })],
      ["an unknown field", piece({ path: "C:\\x.mp4" })],
      ["a finish with more bytes than were written", (id) => finish(id, 33)],
      ["a finish with nothing", (id) => finish(id, 0)],
      ["a finish without a size", (id) => call(types.IPC_VIDEO_FINISH, { id })],
    ])("%s", async (_what, broken) => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      await expect(broken(id)).rejects.toThrow(TypeError);
      await expect(write(id, 0, mp4())).rejects.toThrow("unknown in this window");
      await expectClean();
    });

    it("a file that is no MP4", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, new TextEncoder().encode("MZ, a program and no video"));
      await expect(finish(id, 26)).rejects.toThrow("no MP4 video");
      await expectClean();
    });

    it("two pieces at once", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      const open = fs.gate("write", parts()[0]!);
      const first = write(id, 0, mp4());
      await vi.waitFor(() => expect(fs.waiting).toHaveLength(1));
      await expect(write(id, 0, mp4())).rejects.toThrow("not answered yet");
      open();
      expect(await first).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-008" } });
      await expectClean();
    });
  });

  it("a second video is refused while the dialog is open and while the first is written; the first goes on", async () => {
    const closeDialog = ctx.holdDialog();
    const begun = start(ctx);
    await vi.waitFor(() => expect(ctx.asked).toHaveLength(1));
    await expect(call(types.IPC_VIDEO_BEGIN)).rejects.toThrow("Another video");
    closeDialog();
    const id = await begun;
    await expect(call(types.IPC_VIDEO_BEGIN)).rejects.toThrow("Another video");
    await expect(callAs(own, 8, types.IPC_VIDEO_BEGIN)).rejects.toThrow("Another video");
    expect(ctx.asked).toHaveLength(1);
    await write(id, 0, mp4());
    expect(await finish(id, 32)).toMatchObject({ kind: "saved" });
  });

  describe("failures of the drive", () => {
    it.each([
      ["ENOSPC", "HC-VIDEO-001"],
      ["EDQUOT", "HC-VIDEO-001"],
      ["EFBIG", "HC-VIDEO-001"],
      ["EACCES", "HC-VIDEO-002"],
      ["ENOENT", "HC-VIDEO-003"],
      ["EIO", "HC-VIDEO-005"],
    ])("%s while writing answers %s", async (systemCode, code) => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      fs.fail("write", (p) => p.endsWith(".tmp"), sysError(systemCode, `${systemCode}: write '${parts()[0]}'`));
      expect(await write(id, 32, mp4())).toEqual({ kind: "error", error: { code, systemCode, systemText: expect.not.stringContaining(folder) as string, name: "Nachttisch.mp4" } });
      expect(ctx.logs.some((l) => l.includes("fehlgeschlagen") && l.includes(code))).toBe(true);
      await expectClean();
    });

    it("a drive that is full only when the data is flushed", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      fs.fail("sync", () => true, sysError("ENOSPC"));
      expect(await finish(id, 32)).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-001" } });
      await expectClean();
    });

    it.each(["EBUSY", "EPERM"])("an older file another program holds (%s) is in use, after the retries", async (systemCode) => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      fs.held.add(target);
      fs.fail("rename", target, sysError(systemCode));
      expect(await finish(id, 32)).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-004", systemCode } });
      expect(fs.count("rename")).toBe(6);
      await expectClean();
    });

    it("a target that became read-only meanwhile is not replaced", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      fs.put(target, "OLD", true);
      expect(await finish(id, 32)).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-002" } });
      await expectClean();
    });

    it("removing the part file is tried again while a scanner holds it", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      fs.fail("unlink", () => true, sysError("EBUSY"), 2);
      await call(types.IPC_VIDEO_ABORT, id);
      expect(fs.count("unlink")).toBe(3);
      await expectClean();
    });
  });

  describe("abort, and a page that goes away", () => {
    it("abort removes the part file; a second abort does nothing", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      await call(types.IPC_VIDEO_ABORT, id);
      await call(types.IPC_VIDEO_ABORT, id);
      expect(fs.count("unlink")).toBe(1);
      await expectClean();
    });

    it("abort during a write", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      const open = fs.gate("write", parts()[0]!);
      const running = write(id, 0, mp4());
      await vi.waitFor(() => expect(fs.waiting).toHaveLength(1));
      await call(types.IPC_VIDEO_ABORT, id);
      open();
      expect(await running).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-008" } });
      await expectClean();
    });

    /** The events of a window, to fire them by hand. */
    function attach() {
      const listeners = new Map<string, (arg?: unknown) => void>();
      const on = (name: string, listener: (arg?: unknown) => void) => void listeners.set(name, listener);
      ctx.ipc.attachWindow({ webContents: { id: WINDOW, on }, on } as unknown as BrowserWindow);
      return (name: string, arg?: unknown) => listeners.get(name)?.(arg);
    }

    it.each<[string, string, unknown]>([
      ["reloads", "did-start-navigation", { isMainFrame: true, isSameDocument: false }],
      ["crashes", "render-process-gone", undefined],
      ["closes", "closed", undefined],
    ])("the page %s", async (_what, event, arg) => {
      fs.put(target, "OLD");
      const fire = attach();
      const id = await start(ctx);
      await write(id, 0, mp4());
      fire("did-start-navigation", { isMainFrame: true, isSameDocument: true });
      fire("did-start-navigation", { isMainFrame: false, isSameDocument: false });
      expect(await write(id, 32, mp4())).toEqual({ kind: "written" });
      fire(event, arg);
      await vi.waitFor(() => expect(parts()).toEqual([]));
      await expectClean();
    });

    it("the page reloads while the dialog is open: what the user picks then makes no file, and only then the next video may begin", async () => {
      fs.put(target, "OLD");
      const fire = attach();
      const closeDialog = ctx.holdDialog();
      ctx.picks.push(target);
      const begun = call(types.IPC_VIDEO_BEGIN);
      await vi.waitFor(() => expect(ctx.asked).toHaveLength(1));
      fire("did-start-navigation", { isMainFrame: true, isSameDocument: false });
      await expect(call(types.IPC_VIDEO_BEGIN)).rejects.toThrow("Another video");
      closeDialog();
      expect(await begun).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-008" } });
      expect(fs.count("create")).toBe(0);
      await expectClean();
    });

    it("the page reloads while the part file is being made", async () => {
      fs.put(target, "OLD");
      const fire = attach();
      let made = "";
      const open = fs.gate("create", join(folder, "~Nachttisch.mp4.00000002.tmp"));
      ctx.picks.push(target);
      const begun = call(types.IPC_VIDEO_BEGIN);
      await vi.waitFor(() => expect((made = fs.waiting[0] ?? "")).not.toBe(""));
      fire("did-start-navigation", { isMainFrame: true, isSameDocument: false });
      open();
      expect(await begun).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-008" } });
      expect(made).toContain("~Nachttisch.mp4");
      await expectClean();
    });

    it("the program ends: the part file goes synchronously", async () => {
      fs.put(target, "OLD");
      const id = await start(ctx);
      await write(id, 0, mp4());
      ctx.service.releaseAllSync();
      expect(parts()).toEqual([]);
      expect(fs.text(target)).toBe("OLD");
    });
  });

  describe("showing the file in its folder", () => {
    it("works only for the video saved last, only in its window, and says when the file is gone", async () => {
      const id = await start(ctx);
      await expect(call(types.IPC_VIDEO_REVEAL, id)).rejects.toThrow("not the video saved last");
      await write(id, 0, mp4());
      await finish(id, 32);
      expect(await call(types.IPC_VIDEO_REVEAL, id)).toEqual({ ok: true });
      expect(ctx.shown).toEqual([target]);
      await expect(call(types.IPC_VIDEO_REVEAL, "f".repeat(32))).rejects.toThrow("not the video saved last");
      await expect(call(types.IPC_VIDEO_REVEAL, target)).rejects.toThrow(TypeError);
      await expect(callAs(own, 8, types.IPC_VIDEO_REVEAL, id)).rejects.toThrow("not the video saved last");
      fs.files.delete(target);
      expect(await call(types.IPC_VIDEO_REVEAL, id)).toEqual({ ok: false, message: "The file Nachttisch.mp4 is no longer in its folder." });
      await start(ctx);
      await expect(call(types.IPC_VIDEO_REVEAL, id)).rejects.toThrow("not the video saved last");
      expect(ctx.shown).toEqual([target]);
    });
  });
});

describe("video file channel on the real disk", () => {
  let dir: string;
  let path: string;
  let ctx: ReturnType<typeof setup>;
  /** How many writes have reached the system. */
  let writes: number;
  beforeEach(async () => {
    writes = 0;
    dir = await mkdtemp(join(tmpdir(), "hc-video-"));
    path = join(dir, "Tür auf.mp4");
    await writeFile(path, "OLD");
    const createPart = async (part: string): Promise<PartFile> => {
      const file = await nodeVideoFs.createPart(part);
      return {
        ...file,
        write: (bytes, position) => {
          const done = file.write(bytes, position);
          writes += 1;
          return done;
        },
      };
    };
    ctx = setup({ ...nodeVideoFs, createPart }, nodeSystem);
  });
  afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  /** Sends a large piece and comes back while the system is writing it. */
  async function writeInFlight(id: string, position: number): Promise<{ answer: Promise<unknown> }> {
    const before = writes;
    const answer = write(id, position, new Uint8Array(types.MAX_VIDEO_PIECE_BYTES).fill(1));
    while (writes === before) await Promise.resolve();
    return { answer };
  }

  it("writes pieces, writes the start again, cuts the rest off and replaces the older file", async () => {
    const id = await start(ctx, path);
    await write(id, 0, new Uint8Array(3_000_000).fill(9));
    await write(id, 3_000_000, new Uint8Array(3_000_000).fill(8));
    await write(id, 0, mp4(32, 5));
    expect(await readFile(path, "utf8")).toBe("OLD");
    expect((await readdir(dir)).toSorted()).toEqual([basename(path), expect.stringMatching(/^~Tür auf\.mp4\.[0-9a-f]{8}\.tmp$/)]);
    expect(await finish(id, 5_000_000)).toEqual({ kind: "saved", name: "Tür auf.mp4" });
    const saved = await readFile(path);
    expect(saved.byteLength).toBe(5_000_000);
    expect([saved[31], saved[32], saved[2_999_999], saved[3_000_000], saved[4_999_999]]).toEqual([5, 9, 9, 8, 8]);
    expect(await readdir(dir)).toEqual([basename(path)]);
  });

  it("abort during a write leaves the older file alone", async () => {
    const id = await start(ctx, path);
    const { answer } = await writeInFlight(id, 0);
    await call(types.IPC_VIDEO_ABORT, id);
    expect(await answer).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-008" } });
    expect(await readdir(dir)).toEqual([basename(path)]);
    expect(await readFile(path, "utf8")).toBe("OLD");
  });

  it("the end of the program removes the part file although it is still open and being written", async () => {
    const id = await start(ctx, path);
    await write(id, 0, mp4());
    const { answer } = await writeInFlight(id, 32);
    ctx.service.releaseAllSync();
    expect(await readdir(dir)).toEqual([basename(path)]);
    expect(await answer).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-008" } });
    expect(await readFile(path, "utf8")).toBe("OLD");
  });
});
