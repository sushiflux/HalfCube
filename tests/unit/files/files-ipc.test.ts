// The file IPC handlers (desktop/src/files/files-ipc.ts): only the main frame of the program's own page may call, the
// arguments are checked again in the main process, and the page never reaches a path. Electron is replaced by a fake
// ipcMain that records the handlers.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Event = { senderFrame: Frame; sender: { id: number } };
type Handler = (event: Event, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const listeners = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    on: (channel: string, handler: Handler) => listeners.set(channel, handler),
  },
}));

const { installFilesIpc, parseMeshOpenRequest, parseOpenRequest, parseSaveRequest } = await import("../../../desktop/src/files/files-ipc.ts");
const types = await import("../../../app/src/files/types.ts");
const sourceTypes = await import("../../../app/src/files/source-types.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const token = "a".repeat(32);
const MAX = 100;

function setup() {
  handlers.clear();
  listeners.clear();
  const cancelled = { kind: "cancelled" } as const;
  const service = {
    open: vi.fn<(owner: number, request: unknown) => Promise<typeof cancelled>>(async () => cancelled),
    openMesh: vi.fn<(owner: number, request: unknown) => Promise<typeof cancelled>>(async () => cancelled),
    save: vi.fn<(owner: number, request: unknown) => Promise<typeof cancelled>>(async () => cancelled),
    release: vi.fn<(owner: number, token: string) => Promise<void>>(async () => undefined),
    lookAtSources: vi.fn<(owner: number, request: unknown) => Promise<unknown[]>>(async () => []),
    rememberSource: vi.fn<(owner: number, request: unknown) => Promise<unknown>>(async () => ({ kept: true })),
    sourceFolders: vi.fn<(owner: number, request: unknown) => Promise<unknown[]>>(async () => []),
    readSource: vi.fn<(owner: number, source: string) => Promise<unknown>>(async () => ({ kind: "error" })),
    openSource: vi.fn<(owner: number, source: string) => Promise<unknown>>(async () => ({ kind: "error" })),
    releaseOwner: vi.fn<(owner: number) => Promise<void>>(async () => undefined),
  };
  const guard = {
    onAck: vi.fn<(id: number, requestId: string) => void>(),
    onAnswer: vi.fn<(id: number, requestId: string, allow: boolean, keep: boolean) => void>(),
    onWindowClose: vi.fn<(target: unknown, prevent: () => void) => void>(),
    abandon: vi.fn<(windowId: number) => void>(),
    drop: vi.fn<(windowId: number) => void>(),
    forget: vi.fn<(windowId: number) => void>(),
  };
  const log = vi.fn<(line: string) => void>();
  const input = { event: vi.fn<(ownerId: number, event: unknown) => void>() };
  const handle = installFilesIpc({
    service: service as never,
    guard: guard as never,
    input,
    isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"),
    maxFileBytes: MAX,
    log,
  });
  return { service, guard, log, input, handle };
}

const call = (channel: string, frame: Frame, ...args: unknown[]) =>
  Promise.resolve().then(() => handlers.get(channel)?.({ senderFrame: frame, sender: { id: 7 } }, ...args));
const message = (channel: string, frame: Frame, ...args: unknown[]) => listeners.get(channel)?.({ senderFrame: frame, sender: { id: 7 } }, ...args);
const bytes = new Uint8Array([1, 2, 3]);

describe("files IPC", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  const channels = [
    [types.IPC_FILES_OPEN, [{}]],
    [types.IPC_FILES_OPEN_MESH, [{}]],
    [types.IPC_FILES_SAVE, [{ token: null, saveAs: false, bytes }]],
    [types.IPC_FILES_RELEASE, [token]],
    [sourceTypes.IPC_SOURCES_LOOK, [{ token, links: [], asked: false }]],
    [sourceTypes.IPC_SOURCES_REMEMBER, [{ source: token, document: "d", digest: "a".repeat(64) }]],
    [sourceTypes.IPC_SOURCES_FOLDERS, [{ token, files: [] }]],
    [sourceTypes.IPC_SOURCES_READ, [token]],
    [sourceTypes.IPC_SOURCES_OPEN, [token]],
  ] as const;

  it.each(channels)("%s refuses an embedded frame, a foreign page and a missing frame", async (channel, args) => {
    for (const frame of [iframe, foreign, null]) {
      await expect(call(channel, frame, ...args)).rejects.toThrow("Only the program's own page may use the files.");
    }
    expect(ctx.service.open).not.toHaveBeenCalled();
    expect(ctx.service.openMesh).not.toHaveBeenCalled();
    expect(ctx.service.save).not.toHaveBeenCalled();
    expect(ctx.service.release).not.toHaveBeenCalled();
    for (const ask of [ctx.service.lookAtSources, ctx.service.rememberSource, ctx.service.sourceFolders, ctx.service.readSource, ctx.service.openSource]) expect(ask).not.toHaveBeenCalled();
    expect(ctx.log).toHaveBeenCalled();
  });

  it("choosing a mesh file takes the texts of the dialog and nothing else: no path, no token, no folder", async () => {
    await call(types.IPC_FILES_OPEN_MESH, own, { labels: { title: "Netz einfügen", filterName: "STL, OBJ" } });
    await call(types.IPC_FILES_OPEN_MESH, own);
    expect(ctx.service.openMesh).toHaveBeenNthCalledWith(1, 7, { labels: { title: "Netz einfügen", filterName: "STL, OBJ" } });
    expect(ctx.service.openMesh).toHaveBeenNthCalledWith(2, 7, {});
    for (const bad of [{ path: "C:\\a.stl" }, { token }, { defaultDir: "C:\\" }, { labels: { title: "a\u0000" } }, { labels: { extensions: "*" } }, [], "x", 5]) {
      expect(() => parseMeshOpenRequest(bad)).toThrow(TypeError);
      await expect(call(types.IPC_FILES_OPEN_MESH, own, bad)).rejects.toThrow(TypeError);
    }
    expect(ctx.service.openMesh).toHaveBeenCalledTimes(2);
  });

  it("the own page reaches the service, with its web contents id as the owner", async () => {
    await call(types.IPC_FILES_OPEN, own, { token, force: true, labels: { title: "Öffnen", filterName: "Projekt" } });
    await call(types.IPC_FILES_OPEN, own);
    await call(types.IPC_FILES_SAVE, own, { token, saveAs: true, bytes, suggestedName: "Teil.hcube", force: false });
    await call(types.IPC_FILES_RELEASE, own, token);
    expect(ctx.service.open).toHaveBeenNthCalledWith(1, 7, { token, force: true, labels: { title: "Öffnen", filterName: "Projekt" } });
    expect(ctx.service.open).toHaveBeenNthCalledWith(2, 7, {});
    expect(ctx.service.save).toHaveBeenCalledWith(7, { token, saveAs: true, bytes, suggestedName: "Teil.hcube", force: false });
    expect(ctx.service.release).toHaveBeenCalledWith(7, token);
  });

  it("passes importOnly on, and refuses it together with a token, as a string or with force", async () => {
    await call(types.IPC_FILES_OPEN, own, { importOnly: true });
    expect(ctx.service.open).toHaveBeenCalledWith(7, { importOnly: true });
    for (const request of [{ importOnly: true, token }, { importOnly: "yes" }]) {
      await expect(call(types.IPC_FILES_OPEN, own, request)).rejects.toThrow(TypeError);
    }
    expect(ctx.service.open).toHaveBeenCalledTimes(1);
  });

  it("passes projectOnly on, and refuses it together with a token or importOnly", async () => {
    await call(types.IPC_FILES_OPEN, own, { projectOnly: true, labels: { filterName: "Projekt" } });
    expect(ctx.service.open).toHaveBeenCalledWith(7, { projectOnly: true, labels: { filterName: "Projekt" } });
    for (const request of [{ projectOnly: true, token }, { projectOnly: true, importOnly: true }, { projectOnly: 1 }]) await expect(call(types.IPC_FILES_OPEN, own, request)).rejects.toThrow(TypeError);
    expect(ctx.service.open).toHaveBeenCalledTimes(1);
  });

  it("hands on requests about the files of linked parts, and answers of the service", async () => {
    const link = { document: "d", file: "Bein.hcube", folder: "../Teile" };
    const digest = "a".repeat(64);
    await call(sourceTypes.IPC_SOURCES_LOOK, own, { token: null, links: [link], asked: true });
    expect(ctx.service.lookAtSources).toHaveBeenCalledWith(7, { token: null, links: [link], asked: true });
    expect(await call(sourceTypes.IPC_SOURCES_REMEMBER, own, { source: token, document: "d", digest })).toEqual({ kept: true });
    expect(ctx.service.rememberSource).toHaveBeenCalledWith(7, { source: token, document: "d", digest });
    await call(sourceTypes.IPC_SOURCES_FOLDERS, own, { token, from: null, files: [link, { source: token }] });
    expect(ctx.service.sourceFolders).toHaveBeenCalledWith(7, { token, from: null, files: [link, { source: token }] });
    await call(sourceTypes.IPC_SOURCES_FOLDERS, own, { token, files: [] });
    expect(ctx.service.sourceFolders).toHaveBeenLastCalledWith(7, { token, files: [] });
    await call(sourceTypes.IPC_SOURCES_READ, own, token);
    expect(ctx.service.readSource).toHaveBeenCalledWith(7, token);
    await call(sourceTypes.IPC_SOURCES_OPEN, own, token);
    expect(ctx.service.openSource).toHaveBeenCalledWith(7, token);
  });

  it("refuses requests about files with a path, another field, a wrong key or too much, and never writes what stood in them into the log", async () => {
    const link = { document: "d", file: "Geheim.hcube", folder: "Kunde" };
    const bad: [string, unknown][] = [
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: [{ ...link, path: "C:\\Geheim.hcube" }], asked: false }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: [{ ...link, "C:\\Geheim": 1 }], asked: false }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: "C:\\Geheim.hcube", links: [link], asked: false }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: [link] }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: [link], asked: "Geheim" }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: Array(1001).fill(link), asked: false }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: [{ ...link, folder: "Geheim".repeat(1000) }], asked: false }],
      [sourceTypes.IPC_SOURCES_LOOK, { token: null, links: [{ ...link, file: 5 }], asked: false }],
      [sourceTypes.IPC_SOURCES_REMEMBER, { source: "C:\\Geheim.hcube", document: "d", digest: "a".repeat(64) }],
      [sourceTypes.IPC_SOURCES_REMEMBER, { source: token, document: "d", digest: "Geheim" }],
      [sourceTypes.IPC_SOURCES_REMEMBER, { source: token, document: "d", digest: "a".repeat(64), path: "C:\\Geheim.hcube" }],
      [sourceTypes.IPC_SOURCES_FOLDERS, { token, files: [{ source: token, path: "Geheim" }] }],
      [sourceTypes.IPC_SOURCES_FOLDERS, { token, from: "Geheim", files: [] }],
      [sourceTypes.IPC_SOURCES_READ, "C:\\Geheim.hcube"],
      [sourceTypes.IPC_SOURCES_READ, { path: "C:\\Geheim.hcube" }],
      [sourceTypes.IPC_SOURCES_OPEN, "C:\\Geheim.hcube"],
      [sourceTypes.IPC_SOURCES_OPEN, { source: token, force: true }],
    ];
    for (const [channel, request] of bad) await expect(call(channel, own, request)).rejects.toThrow(TypeError);
    expect(ctx.log).toHaveBeenCalledTimes(bad.length);
    expect(ctx.log.mock.calls.join("\n")).not.toMatch(/Geheim|Kunde/);
  });

  it.each([
    ["a path instead of a token", { token: "C:\\Users\\x\\a.hcube" }],
    ["an upper-case token", { token: "A".repeat(32) }],
    ["a short token", { token: "abc" }],
    ["a number as token", { token: 5 }],
    ["force as a string", { token, force: "yes" }],
    ["force without a token", { force: true }],
    ["an unknown field such as a path", { path: "C:\\a.hcube" }],
    ["labels that are no object", { labels: "x" }],
    ["a label that is too long", { labels: { title: "x".repeat(201) } }],
    ["a label with a control character", { labels: { title: "a\u0000b" } }],
    ["an empty label", { labels: { filterName: "" } }],
    ["an unknown label field", { labels: { defaultPath: "C:\\" } }],
    ["an array", []],
    ["a string", "open"],
  ])("open refuses %s", async (_name, request) => {
    await expect(call(types.IPC_FILES_OPEN, own, request)).rejects.toThrow(TypeError);
    expect(ctx.service.open).not.toHaveBeenCalled();
    expect(ctx.log).toHaveBeenCalledWith(expect.stringContaining("abgelehnt"));
  });

  it.each([
    ["no request", undefined],
    ["a missing saveAs", { token: null, bytes }],
    ["a token that is no token", { token: "x", saveAs: false, bytes }],
    ["an undefined token", { saveAs: false, bytes }],
    ["bytes as a plain array", { token: null, saveAs: false, bytes: [1, 2] }],
    ["bytes as a string", { token: null, saveAs: false, bytes: "abc" }],
    ["bytes over the limit", { token: null, saveAs: false, bytes: new Uint8Array(MAX + 1) }],
    ["a suggested name with a folder", { token: null, saveAs: false, bytes, suggestedName: "..\\..\\evil.hcube" }],
    ["a suggested name with a slash", { token: null, saveAs: false, bytes, suggestedName: "a/b.hcube" }],
    ["a suggested name with a drive", { token: null, saveAs: false, bytes, suggestedName: "C:x.hcube" }],
    ["a suggested name that is dots", { token: null, saveAs: false, bytes, suggestedName: ".." }],
    ["an empty suggested name", { token: null, saveAs: false, bytes, suggestedName: "" }],
    ["force as a number", { token: null, saveAs: false, bytes, force: 1 }],
    ["a path field", { token: null, saveAs: false, bytes, path: "C:\\x.hcube" }],
  ])("save refuses %s", async (_name, request) => {
    await expect(call(types.IPC_FILES_SAVE, own, request)).rejects.toThrow(TypeError);
    expect(ctx.service.save).not.toHaveBeenCalled();
  });

  it("save accepts exactly the limit and a first save without a token", async () => {
    await call(types.IPC_FILES_SAVE, own, { token: null, saveAs: false, bytes: new Uint8Array(MAX) });
    expect(ctx.service.save).toHaveBeenCalledOnce();
  });

  it.each([[undefined], [null], [5], ["nope"], [{}], ["g".repeat(32)]])("release refuses %s", async (value) => {
    await expect(call(types.IPC_FILES_RELEASE, own, value)).rejects.toThrow(TypeError);
    expect(ctx.service.release).not.toHaveBeenCalled();
  });

  it("an error of the service reaches the page as a rejected promise", async () => {
    ctx.service.open.mockRejectedValueOnce(new Error("This file token is unknown in this window."));
    await expect(call(types.IPC_FILES_OPEN, own, { token })).rejects.toThrow("unknown");
  });

  describe("close answers", () => {
    it("the own page's ack and answer reach the guard with its web contents id", () => {
      message(types.IPC_FILES_CLOSE_ACK, own, "req-1");
      message(types.IPC_FILES_CLOSE_ANSWER, own, "req-1", false);
      message(types.IPC_FILES_CLOSE_ANSWER, own, "req-2", true);
      expect(ctx.guard.onAck).toHaveBeenCalledWith(7, "req-1");
      expect(ctx.guard.onAnswer).toHaveBeenNthCalledWith(1, 7, "req-1", false, false);
      expect(ctx.guard.onAnswer).toHaveBeenNthCalledWith(2, 7, "req-2", true, false);
    });

    it("passes the optional third argument (nobody decided about the unsaved work) on; anything but a boolean drops the message", () => {
      message(types.IPC_FILES_CLOSE_ANSWER, own, "req-1", true, true);
      expect(ctx.guard.onAnswer).toHaveBeenCalledWith(7, "req-1", true, true);
      message(types.IPC_FILES_CLOSE_ANSWER, own, "req-2", true, "yes");
      message(types.IPC_FILES_CLOSE_ANSWER, own, "req-3", true, 1);
      expect(ctx.guard.onAnswer).toHaveBeenCalledTimes(1);
    });

    it("drops messages from an embedded frame, a foreign page and a missing frame", () => {
      for (const frame of [iframe, foreign, null]) {
        message(types.IPC_FILES_CLOSE_ACK, frame, "req-1");
        message(types.IPC_FILES_CLOSE_ANSWER, frame, "req-1", true);
      }
      expect(ctx.guard.onAck).not.toHaveBeenCalled();
      expect(ctx.guard.onAnswer).not.toHaveBeenCalled();
    });

    it.each([[5, true], ["", true], ["x".repeat(101), true], ["req", "yes"], ["req", undefined], ["req", 1]])(
      "drops an answer with the arguments %s, %s",
      (requestId, allow) => {
        message(types.IPC_FILES_CLOSE_ANSWER, own, requestId, allow);
        expect(ctx.guard.onAnswer).not.toHaveBeenCalled();
      },
    );

    it("drops an ack with a bad request id", () => {
      message(types.IPC_FILES_CLOSE_ACK, own, 5);
      message(types.IPC_FILES_CLOSE_ACK, own, "");
      expect(ctx.guard.onAck).not.toHaveBeenCalled();
    });
  });

  describe("attachWindow", () => {
    function fakeWindow() {
      const winEvents = new Map<string, (event: { preventDefault(): void }) => void>();
      const contentsEvents = new Map<string, (details?: { isMainFrame: boolean; isSameDocument: boolean }) => void>();
      const sent: unknown[][] = [];
      const win = {
        id: 3,
        isDestroyed: () => false,
        close: vi.fn<() => void>(),
        on: (name: string, fn: (event: { preventDefault(): void }) => void) => winEvents.set(name, fn),
        webContents: {
          id: 11,
          isDestroyed: () => false,
          on: (name: string, fn: (details?: { isMainFrame: boolean; isSameDocument: boolean }) => void) => contentsEvents.set(name, fn),
          send: (...args: unknown[]) => sent.push(args),
        },
      };
      return { win, winEvents, contentsEvents, sent };
    }

    it("tells what the user does in the window and in a panel of it, both for the page that makes the requests", () => {
      const f = fakeWindow();
      ctx.handle.attachWindow(f.win as never);
      const press = { type: "mouseDown" };
      const panel = new Map<string, (event: unknown, input: unknown) => void>();
      (f.contentsEvents.get("input-event") as unknown as (event: unknown, input: unknown) => void)({}, press);
      (f.contentsEvents.get("did-create-window") as unknown as (panel: unknown) => void)({ webContents: { on: (name: string, fn: (event: unknown, input: unknown) => void) => panel.set(name, fn) } });
      panel.get("input-event")!({}, press);
      expect(ctx.input.event.mock.calls).toEqual([[11, press], [11, press]]);
    });

    it("hands the close event to the guard, which may hold it back", () => {
      const f = fakeWindow();
      ctx.handle.attachWindow(f.win as never);
      const preventDefault = vi.fn<() => void>();
      ctx.guard.onWindowClose.mockImplementation((_target, prevent) => prevent());
      f.winEvents.get("close")?.({ preventDefault });
      expect(preventDefault).toHaveBeenCalledOnce();
      const target = ctx.guard.onWindowClose.mock.calls[0]?.[0] as { id: number; webContents: { id: number; isGone(): boolean } };
      expect(target.id).toBe(3);
      expect(target.webContents.id).toBe(11);
      expect(target.webContents.isGone()).toBe(false);
    });

    it("a crashed page is reported gone and abandons the question", () => {
      const f = fakeWindow();
      ctx.handle.attachWindow(f.win as never);
      f.contentsEvents.get("render-process-gone")?.();
      expect(ctx.guard.abandon).toHaveBeenCalledWith(3);
      f.winEvents.get("close")?.({ preventDefault: vi.fn<() => void>() });
      const target = ctx.guard.onWindowClose.mock.calls[0]?.[0] as { webContents: { isGone(): boolean } };
      expect(target.webContents.isGone()).toBe(true);
    });

    it("a navigation of the main frame drops the open question; sub-frames and same-document changes do not", () => {
      const f = fakeWindow();
      ctx.handle.attachWindow(f.win as never);
      const navigated = f.contentsEvents.get("did-start-navigation");
      navigated?.({ isMainFrame: false, isSameDocument: false });
      navigated?.({ isMainFrame: true, isSameDocument: true });
      expect(ctx.guard.drop).not.toHaveBeenCalled();
      navigated?.({ isMainFrame: true, isSameDocument: false });
      expect(ctx.guard.drop).toHaveBeenCalledWith(3);
      expect(ctx.guard.abandon).not.toHaveBeenCalled();
    });

    it("a hanging page drops the open question without abandoning it", () => {
      const f = fakeWindow();
      ctx.handle.attachWindow(f.win as never);
      f.contentsEvents.get("unresponsive")?.();
      expect(ctx.guard.drop).toHaveBeenCalledWith(3);
      expect(ctx.guard.abandon).not.toHaveBeenCalled();
    });

    it("when the window is gone, its tokens and locks are released", async () => {
      const f = fakeWindow();
      ctx.handle.attachWindow(f.win as never);
      f.winEvents.get("closed")?.({ preventDefault: vi.fn<() => void>() });
      expect(ctx.guard.forget).toHaveBeenCalledWith(3);
      expect(ctx.service.releaseOwner).toHaveBeenCalledWith(11);
    });
  });

  describe("argument parsers", () => {
    it("parseOpenRequest returns only the known fields", () => {
      expect(parseOpenRequest(null)).toEqual({});
      expect(parseOpenRequest({ token, force: false })).toEqual({ token, force: false });
    });
    it("parseSaveRequest returns only the known fields", () => {
      expect(parseSaveRequest({ token, saveAs: false, bytes }, MAX)).toEqual({ token, saveAs: false, bytes });
    });
  });
});
