// The IPC of "3D drucken" and the start of a program: only the program's own page may call, every argument is checked again in the main
// process (no path, no unknown field, a slicer only by its id, a 3MF only as a ZIP within the limit), and the program is started without a
// shell, with the arguments as an array, detached. Electron is a fake ipcMain; spawn is a recording stand-in, nothing is ever started.
import { EventEmitter } from "node:events";
import { dirname } from "node:path";
import { describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Event = { senderFrame: Frame; sender: { id: number } };
type Handler = (event: Event, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler), on: vi.fn<() => void>() },
}));

const ipc = await import("../../../desktop/src/print/print-ipc.ts");
const types = await import("../../../app/src/print/print-types.ts");
const { cleanEnv, nodeLauncher, spawnOptions } = await import("../../../desktop/src/print/launcher.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 9]);

function install() {
  handlers.clear();
  const calls: Array<[string, ...unknown[]]> = [];
  const logs: string[] = [];
  const service = {
    state: async () => (calls.push(["state"]), "state"),
    choose: async (id: unknown) => (calls.push(["choose", id]), "chose"),
    pickProgram: async (owner: unknown, labels: unknown) => (calls.push(["pick", owner, labels]), "picked"),
    rescan: async () => (calls.push(["rescan"]), "rescanned"),
    send: async (owner: unknown, request: unknown) => (calls.push(["send", owner, request]), "sent"),
    reveal: async (request: unknown) => (calls.push(["reveal", request]), "revealed"),
    clear: async () => (calls.push(["clear"]), "cleared"),
  };
  ipc.installPrintIpc({
    service: service as never,
    isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"),
    maxBytes: 100,
    log: (line) => logs.push(line),
  });
  const call = (channel: string, frame: Frame, ...args: unknown[]) => Promise.resolve(handlers.get(channel)!({ senderFrame: frame, sender: { id: 7 } }, ...args));
  return { calls, logs, call };
}

describe("the channels", () => {
  it("registers the seven channels; none of them takes a program or a path", () => {
    install();
    expect([...handlers.keys()].sort()).toEqual(
      [types.IPC_PRINT_STATE, types.IPC_PRINT_CHOOSE, types.IPC_PRINT_PICK, types.IPC_PRINT_RESCAN, types.IPC_PRINT_SEND, types.IPC_PRINT_REVEAL, types.IPC_PRINT_CLEAR].sort(),
    );
  });

  it("refuses every request from a foreign page or an embedded frame, and logs it", async () => {
    const { call, calls, logs } = install();
    for (const channel of handlers.keys()) {
      await expect(call(channel, foreign)).rejects.toThrow(/own page/);
      await expect(call(channel, iframe)).rejects.toThrow(/own page/);
      await expect(call(channel, null)).rejects.toThrow(/own page/);
    }
    expect(calls).toEqual([]);
    expect(logs.length).toBe(handlers.size * 3);
  });

  it("passes checked requests of the own page on, with the window's id", async () => {
    const { call, calls } = install();
    expect(await call(types.IPC_PRINT_STATE, own)).toBe("state");
    expect(await call(types.IPC_PRINT_CHOOSE, own, { slicer: "orca" })).toBe("chose");
    expect(await call(types.IPC_PRINT_PICK, own, { labels: { title: "Programm", filterName: "Programme" } })).toBe("picked");
    expect(await call(types.IPC_PRINT_PICK, own)).toBe("picked");
    expect(await call(types.IPC_PRINT_SEND, own, { bytes: ZIP, documentName: "Halter", slicer: "custom" })).toBe("sent");
    expect(await call(types.IPC_PRINT_REVEAL, own, { target: "file", fileName: "Halter.3mf" })).toBe("revealed");
    expect(await call(types.IPC_PRINT_CLEAR, own)).toBe("cleared");
    expect(calls).toEqual([
      ["state"],
      ["choose", "orca"],
      ["pick", 7, { title: "Programm", filterName: "Programme" }],
      ["pick", 7, undefined],
      ["send", 7, { bytes: ZIP, documentName: "Halter", slicer: "custom" }],
      ["reveal", { target: "file", fileName: "Halter.3mf" }],
      ["clear"],
    ]);
  });

  it("refuses a program path, an unknown field or a slicer that is no id, and logs it", async () => {
    const { call, calls, logs } = install();
    await expect(call(types.IPC_PRINT_CHOOSE, own, { slicer: "C:\\evil.exe" })).rejects.toThrow(TypeError);
    await expect(call(types.IPC_PRINT_CHOOSE, own, { slicer: "orca", path: "C:\\evil.exe" })).rejects.toThrow(/path/);
    await expect(call(types.IPC_PRINT_SEND, own, { bytes: ZIP, documentName: "A", program: "C:\\evil.exe" })).rejects.toThrow(/program/);
    await expect(call(types.IPC_PRINT_SEND, own, { bytes: ZIP, documentName: "A", slicer: "cura" })).rejects.toThrow(TypeError);
    await expect(call(types.IPC_PRINT_STATE, own, "x")).rejects.toThrow(/no arguments/);
    await expect(call(types.IPC_PRINT_RESCAN, own, {})).rejects.toThrow(/no arguments/);
    await expect(call(types.IPC_PRINT_CLEAR, own, 1)).rejects.toThrow(/no arguments/);
    await expect(call(types.IPC_PRINT_PICK, own, { labels: { title: "x" }, defaultPath: "C:\\" })).rejects.toThrow(TypeError);
    expect(calls).toEqual([]);
    expect(logs.length).toBe(8);
  });
});

describe("the checks of a send", () => {
  it("wants a non-empty ZIP within the limit and a short document name", () => {
    expect(() => ipc.parseSendRequest({ bytes: "PK", documentName: "A" }, 100)).toThrow(/Uint8Array/);
    expect(() => ipc.parseSendRequest({ bytes: new Uint8Array(), documentName: "A" }, 100)).toThrow(/empty/);
    expect(() => ipc.parseSendRequest({ bytes: new Uint8Array(101).fill(0x50), documentName: "A" }, 100)).toThrow(/more than 100/);
    expect(() => ipc.parseSendRequest({ bytes: new Uint8Array([1, 2, 3, 4]), documentName: "A" }, 100)).toThrow(/ZIP/);
    expect(() => ipc.parseSendRequest({ bytes: ZIP, documentName: "x".repeat(types.MAX_PRINT_NAME + 1) }, 100)).toThrow(TypeError);
    expect(() => ipc.parseSendRequest({ bytes: ZIP, documentName: 5 }, 100)).toThrow(TypeError);
    expect(() => ipc.parseSendRequest([ZIP], 100)).toThrow(/object/);
    expect(ipc.parseSendRequest({ bytes: ZIP, documentName: "Halter" }, 100)).toEqual({ bytes: ZIP, documentName: "Halter" });
  });

  it("a reveal is the folder or a file name, nothing else", () => {
    expect(ipc.parseRevealRequest({ target: "folder" })).toEqual({ target: "folder" });
    expect(() => ipc.parseRevealRequest({ target: "folder", fileName: "x" })).toThrow(TypeError);
    expect(() => ipc.parseRevealRequest({ target: "path", path: "C:\\" })).toThrow(TypeError);
    expect(() => ipc.parseRevealRequest({ target: "file" })).toThrow(TypeError);
  });

  it("every slicer id is known, nothing else", () => {
    for (const id of [...types.KNOWN_SLICERS, "custom"]) expect(ipc.parseSlicer("x", id)).toBe(id);
    for (const bad of ["Bambu Studio", "", null, 1, "__proto__"]) expect(() => ipc.parseSlicer("x", bad)).toThrow(TypeError);
  });
});

describe("starting the program", () => {
  it("never through a shell: the program itself, the file as an array argument, detached, streams closed, in the program's folder", () => {
    const options = spawnOptions("C:\\Program Files\\OrcaSlicer\\orca-slicer.exe", { PATH: "x", ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: "--require evil", electron_enable_logging: "1" });
    expect(options).toEqual({ cwd: dirname("C:\\Program Files\\OrcaSlicer\\orca-slicer.exe"), env: { PATH: "x" }, detached: true, stdio: "ignore", shell: false, windowsHide: false });
    expect(cleanEnv({ A: "1", ELECTRON_NO_ATTACH_CONSOLE: "1", node_options: "x", B: undefined })).toEqual({ A: "1" });
  });

  it("hands the program and the arguments to spawn unchanged, answers once the process exists and does not wait for it", async () => {
    const seen: Array<{ program: string; args: string[]; options: unknown }> = [];
    let child!: EventEmitter & { unref: () => void; unrefs: number };
    const fakeSpawn = ((program: string, args: string[], options: unknown) => {
      seen.push({ program, args, options });
      child = Object.assign(new EventEmitter(), { unrefs: 0, unref: () => void (child.unrefs += 1) });
      return child;
    }) as never;
    const launch = nodeLauncher({ PATH: "x" }, fakeSpawn);
    const file = "C:\\Users\\anna\\AppData\\Roaming\\HalfCube\\print-cache\\Teil & \"Co\"; del x.3mf";
    const pending = launch("C:\\Program Files\\Bambu Studio\\bambu-studio.exe", [file]);
    child.emit("spawn");
    expect(await pending).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.program).toBe("C:\\Program Files\\Bambu Studio\\bambu-studio.exe");
    expect(seen[0]!.args).toEqual([file]);
    expect(seen[0]!.options).toMatchObject({ shell: false, detached: true, stdio: "ignore" });
    expect(child.unrefs).toBe(1);
  });

  it("answers the system's refusal with its code, also when spawn throws at once", async () => {
    let child!: EventEmitter & { unref: () => void };
    const failing = nodeLauncher({}, (() => {
      child = Object.assign(new EventEmitter(), { unref: () => undefined });
      return child;
    }) as never);
    const pending = failing("C:\\gone.exe", ["f.3mf"]);
    child.emit("error", Object.assign(new Error("spawn C:\\gone.exe ENOENT"), { code: "ENOENT" }));
    expect(await pending).toEqual({ ok: false, systemCode: "ENOENT", systemText: "spawn C:\\gone.exe ENOENT" });

    const throwing = nodeLauncher({}, () => {
      throw Object.assign(new Error("spawn EINVAL"), { code: "EINVAL" });
    });
    expect(await throwing("C:\\x.exe", ["f.3mf"])).toEqual({ ok: false, systemCode: "EINVAL", systemText: "spawn EINVAL" });
  });
});
