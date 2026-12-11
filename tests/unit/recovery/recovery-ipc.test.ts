// The recovery IPC handlers (desktop/src/recovery/recovery-ipc.ts): only the main frame of the program's own page may call,
// every argument is checked again in the main process, and the page never reaches a path. Electron is replaced by a fake
// ipcMain that records the handlers.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Event = { senderFrame: Frame; sender: { id: number } };
type Handler = (event: Event, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    on: () => undefined,
  },
}));

const { installRecoveryIpc, parseRecoveryRestore, parseRecoveryWrite } = await import("../../../desktop/src/recovery/recovery-ipc.ts");
const types = await import("../../../app/src/files/types.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const token = "a".repeat(32);
const id = "doc-ipc-0001";
const MAX = 100;
const bytes = new Uint8Array([1, 2, 3]);

function setup() {
  handlers.clear();
  const service = {
    list: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: "listed", entries: [] })),
    write: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: "written", autosavedAt: "2026-11-27T10:00:00.000Z" })),
    restore: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: "error" })),
    discard: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: "discarded" })),
  };
  const log = vi.fn<(line: string) => void>();
  installRecoveryIpc({
    service: service as never,
    isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"),
    maxEntryBytes: MAX,
    log,
  });
  return { service, log };
}

const call = (channel: string, frame: Frame, ...args: unknown[]) =>
  Promise.resolve().then(() => handlers.get(channel)?.({ senderFrame: frame, sender: { id: 7 } }, ...args));

describe("recovery IPC", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  const channels = [
    [types.IPC_RECOVERY_LIST, []],
    [types.IPC_RECOVERY_WRITE, [{ id, displayName: "x", token: null, bytes }]],
    [types.IPC_RECOVERY_RESTORE, [{ id }]],
    [types.IPC_RECOVERY_DISCARD, [id]],
  ] as const;

  it.each(channels)("%s refuses an embedded frame, a foreign page and a missing frame", async (channel, args) => {
    for (const frame of [iframe, foreign, null]) {
      await expect(call(channel, frame, ...args)).rejects.toThrow("Only the program's own page may use the files.");
    }
    for (const fn of Object.values(ctx.service)) expect(fn).not.toHaveBeenCalled();
    expect(ctx.log).toHaveBeenCalled();
  });

  it.each(channels)("%s passes a valid call from the own page to the service with the window's id", async (channel, args) => {
    await call(channel, own, ...args);
    const service = Object.values(ctx.service).filter((fn) => fn.mock.calls.length > 0);
    expect(service).toHaveLength(1);
    // Everything but the listing is about one window: its id comes first.
    expect(service[0]?.mock.calls[0]?.[0]).toBe(channel === types.IPC_RECOVERY_LIST ? undefined : 7);
  });

  it("registers exactly the four recovery channels", () => {
    expect([...handlers.keys()].sort()).toEqual([types.IPC_RECOVERY_DISCARD, types.IPC_RECOVERY_LIST, types.IPC_RECOVERY_RESTORE, types.IPC_RECOVERY_WRITE].sort());
  });

  it("refuses bad arguments before the service is reached, and logs the refusal", async () => {
    const bad: Array<[string, unknown[]]> = [
      [types.IPC_RECOVERY_WRITE, [undefined]],
      [types.IPC_RECOVERY_WRITE, [{ id: "../evil", displayName: "x", token: null, bytes }]],
      [types.IPC_RECOVERY_WRITE, [{ id: "short", displayName: "x", token: null, bytes }]],
      [types.IPC_RECOVERY_WRITE, [{ id, displayName: "", token: null, bytes }]],
      [types.IPC_RECOVERY_WRITE, [{ id, displayName: "a\nb", token: null, bytes }]],
      [types.IPC_RECOVERY_WRITE, [{ id, displayName: "x", token: "C:\\file.hcube", bytes }]],
      [types.IPC_RECOVERY_WRITE, [{ id, displayName: "x", token: null, bytes: [1, 2] }]],
      [types.IPC_RECOVERY_WRITE, [{ id, displayName: "x", token: null, bytes: new Uint8Array(MAX + 1) }]],
      [types.IPC_RECOVERY_WRITE, [{ id, displayName: "x", token: null, bytes, path: "C:\\x" }]],
      [types.IPC_RECOVERY_RESTORE, [{ id: "../evil" }]],
      [types.IPC_RECOVERY_RESTORE, [{ id, force: true }]],
      [types.IPC_RECOVERY_RESTORE, [{ id, token, ignoreOriginal: true }]],
      [types.IPC_RECOVERY_RESTORE, [{ id, token: "nope" }]],
      [types.IPC_RECOVERY_RESTORE, [{ id, originalPath: "C:\\x" }]],
      [types.IPC_RECOVERY_DISCARD, ["../evil"]],
      [types.IPC_RECOVERY_DISCARD, [{ id }]],
    ];
    for (const [channel, args] of bad) {
      await expect(call(channel, own, ...args)).rejects.toThrow(/: /);
    }
    expect(ctx.service.write).not.toHaveBeenCalled();
    expect(ctx.service.restore).not.toHaveBeenCalled();
    expect(ctx.service.discard).not.toHaveBeenCalled();
    expect(ctx.log).toHaveBeenCalledTimes(bad.length);
  });
});

describe("parsing", () => {
  it("accepts a write with and without a token", () => {
    expect(parseRecoveryWrite({ id, displayName: "Halter.hcube", token, bytes }, MAX)).toEqual({ id, displayName: "Halter.hcube", token, bytes });
    expect(parseRecoveryWrite({ id, displayName: "Unbenannt", token: null, bytes }, MAX).token).toBeNull();
  });

  it("accepts the restore forms of the lock dialog", () => {
    expect(parseRecoveryRestore({ id })).toEqual({ id });
    expect(parseRecoveryRestore({ id, token, force: true })).toEqual({ id, token, force: true });
    expect(parseRecoveryRestore({ id, ignoreOriginal: true })).toEqual({ id, ignoreOriginal: true });
    expect(parseRecoveryRestore({ id, reread: true })).toEqual({ id, reread: true });
    for (const extra of [{ token }, { token, force: true }, { ignoreOriginal: true }]) expect(() => parseRecoveryRestore({ id, reread: true, ...extra })).toThrow("cannot be combined");
    expect(() => parseRecoveryRestore({ id, reread: "yes" })).toThrow(TypeError);
  });
});
