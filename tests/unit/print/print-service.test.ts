// The print service with fakes for every port: looking for the slicers once and remembering them, the first send that asks, writing into
// the cache folder, starting the program (a recording stand-in, never a real program) with the file as the only argument, the failures with
// their codes, the program picked in the dialog, showing a file and emptying the folder.
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { PrintService, type Launcher } from "../../../desktop/src/print/print-service.ts";
import { EMPTY_MEMORY, parseMemory, serializeMemory } from "../../../desktop/src/print/print-store.ts";
import type { CacheEntryInfo, CacheFsPort } from "../../../desktop/src/print/print-cache.ts";
import type { FoundSlicer } from "../../../desktop/src/print/slicer-detect.ts";
import { FakeFs, FakeSystem, sysError } from "../files/helpers.ts";

const DATA = join("data", "HalfCube");
const CACHE = join(DATA, "print-cache");
const STORE = join(DATA, "print-slicer.json");
const BAMBU = "C:\\Program Files\\Bambu Studio\\bambu-studio.exe";
const ORCA = "C:\\Program Files\\OrcaSlicer\\orca-slicer.exe";
const CURA = "C:\\Program Files\\UltiMaker Cura\\UltiMaker-Cura.exe";
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);

class CacheFs implements CacheFsPort {
  private readonly fs: FakeFs;
  constructor(fs: FakeFs) {
    this.fs = fs;
  }
  folders = new Set<string>();
  async mkdirp(path: string): Promise<void> {
    this.folders.add(path);
  }
  async readdir(path: string): Promise<string[]> {
    return [...this.fs.files.keys()].filter((p) => p.startsWith(`${path}${sep}`)).map((p) => p.slice(path.length + 1));
  }
  async lstat(path: string): Promise<CacheEntryInfo> {
    if (this.folders.has(path)) return { isFile: false, isDirectory: true, isSymbolicLink: false, mtimeMs: 0 };
    if (this.fs.files.has(path)) return { isFile: true, isDirectory: false, isSymbolicLink: false, mtimeMs: 0 };
    throw sysError("ENOENT");
  }
  async unlink(path: string): Promise<void> {
    await this.fs.unlink(path);
  }
}

function setup(opts: { found?: FoundSlicer[]; programs?: string[]; picks?: Array<string | null>; launch?: Launcher; platform?: NodeJS.Platform } = {}) {
  const fs = new FakeFs();
  const system = new FakeSystem();
  const cacheFs = new CacheFs(fs);
  const programs = new Set(opts.programs ?? (opts.found ?? []).map((f) => f.path));
  let detections = 0;
  const launches: Array<{ program: string; args: readonly string[] }> = [];
  const shown: string[] = [];
  const opened: string[] = [];
  const logs: string[] = [];
  const picks = [...(opts.picks ?? [])];
  const pickCalls: unknown[] = [];
  const make = () =>
    new PrintService({
      platform: opts.platform ?? "win32",
      cacheDir: CACHE,
      storeFile: STORE,
      fs,
      cacheFs,
      system,
      detect: async () => {
        detections++;
        return opts.found ?? [];
      },
      isFile: async (path) => programs.has(path) || fs.files.has(path),
      launch:
        opts.launch ??
        (async (program, args) => {
          launches.push({ program, args });
          return { ok: true };
        }),
      pickProgram: async (_owner, labels) => {
        pickCalls.push(labels);
        return picks.shift() ?? null;
      },
      showItem: (path) => shown.push(path),
      openFolder: async (path) => (opened.push(path), ""),
      log: (line) => logs.push(line),
    });
  return { fs, system, cacheFs, programs, launches, shown, opened, logs, pickCalls, make, detections: () => detections };
}

describe("looking for the slicers", () => {
  it("looks once, remembers what it found in its own file, and does not look again in the next run", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }] });
    const service = env.make();
    expect(await service.state()).toEqual({ detection: true, slicers: [{ id: "bambu", name: "Bambu Studio", path: BAMBU }], chosen: null, cacheDir: CACHE });
    await service.state();
    expect(env.detections()).toBe(1);
    expect(parseMemory(env.fs.text(STORE) ?? null, "win32")).toEqual({ detected: [{ id: "bambu", path: BAMBU }], chosen: null, custom: null });
    // A new run reads the file and does not look again.
    await env.make().state();
    expect(env.detections()).toBe(1);
  });

  it("looks again while nothing was found, and on Erneut suchen", async () => {
    const env = setup();
    const service = env.make();
    await service.state();
    await service.state();
    expect(env.detections()).toBe(2);
    await service.rescan();
    expect(env.detections()).toBe(3);
  });

  it("says on Linux and macOS that it does not look by itself", async () => {
    const env = setup({ platform: "linux" });
    expect((await env.make().state()).detection).toBe(false);
  });
});

describe("sending", () => {
  it("answers none when no slicer exists, and writes nothing", async () => {
    const env = setup();
    expect(await env.make().send(1, { bytes: ZIP, documentName: "Halter" })).toMatchObject({ kind: "none" });
    expect(env.launches).toEqual([]);
    expect([...env.fs.files.keys()].filter((p) => p.startsWith(CACHE))).toEqual([]);
  });

  it("asks the first time (choose), then sends to the chosen program with the file as the only argument", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }, { id: "orca", path: ORCA }] });
    const service = env.make();
    expect(await service.send(1, { bytes: ZIP, documentName: "Halter.hcube" })).toMatchObject({ kind: "choose" });
    expect(env.launches).toEqual([]);
    expect((await service.choose("orca")).chosen).toBe("orca");
    const file = join(CACHE, "Halter.3mf");
    expect(await service.send(1, { bytes: ZIP, documentName: "Halter.hcube" })).toEqual({ kind: "sent", slicer: { id: "orca", name: "OrcaSlicer", path: ORCA }, fileName: "Halter.3mf", displayPath: file });
    expect(env.launches).toEqual([{ program: ORCA, args: [file] }]);
    expect(env.fs.files.get(file)?.bytes).toEqual(ZIP);
  });

  it("a slicer named with the send (Öffnen in) is used and remembered; an unknown one is refused", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }, { id: "orca", path: ORCA }] });
    const service = env.make();
    expect(await service.send(1, { bytes: ZIP, documentName: "A", slicer: "bambu" })).toMatchObject({ kind: "sent", slicer: { id: "bambu" } });
    expect((await service.state()).chosen).toBe("bambu");
    await expect(service.send(1, { bytes: ZIP, documentName: "A", slicer: "prusa" })).rejects.toThrow(TypeError);
    await expect(service.send(1, { bytes: ZIP, documentName: "A", slicer: "custom" })).rejects.toThrow(TypeError);
    await expect(service.choose("prusa")).rejects.toThrow(TypeError);
  });

  it("the document name never leaves the cache folder", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }] });
    const service = env.make();
    await service.choose("bambu");
    const answer = await service.send(1, { bytes: ZIP, documentName: "..\\..\\..\\Windows\\System32\\evil" });
    expect(answer).toMatchObject({ kind: "sent" });
    expect(env.launches[0]!.args).toEqual([join(CACHE, "_.._.._Windows_System32_evil.3mf")]);
  });

  it("a write failure is HC-PRINT-001 to 005 and starts nothing; the file of the last print held by the slicer is in use (004)", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }] });
    const service = env.make();
    await service.choose("bambu");
    env.fs.fail("create", (p) => p.startsWith(CACHE), sysError("ENOSPC"), 1);
    expect(await service.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({ kind: "error", error: { code: "HC-PRINT-001", systemCode: "ENOSPC", path: join(CACHE, "A.3mf") } });
    env.fs.fail("create", (p) => p.startsWith(CACHE), sysError("EACCES"), 1);
    expect(await service.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({ kind: "error", error: { code: "HC-PRINT-002" } });
    expect(env.launches).toEqual([]);
    // The last print's file exists and the slicer holds it: the rename is refused with EPERM.
    env.fs.put(join(CACHE, "A.3mf"), ZIP);
    env.fs.held.add(join(CACHE, "A.3mf"));
    env.fs.fail("rename", join(CACHE, "A.3mf"), sysError("EPERM"), 6);
    expect(await service.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({ kind: "error", error: { code: "HC-PRINT-004", systemCode: "EPERM" } });
    // The folder refuses a new file: a missing permission, although the file of the last print is there.
    env.fs.fail("create", (p) => p.startsWith(CACHE), sysError("EPERM"), 1);
    expect(await service.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({ kind: "error", error: { code: "HC-PRINT-002", systemCode: "EPERM" } });
    expect(env.launches).toEqual([]);
  });

  it("a program that is gone or does not start is HC-PRINT-006 with the program and the file that waits", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }] });
    const service = env.make();
    await service.choose("bambu");
    env.programs.delete(BAMBU);
    expect(await service.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({
      kind: "error",
      error: { code: "HC-PRINT-006", systemCode: "ENOENT", path: BAMBU, slicer: { id: "bambu" }, filePath: join(CACHE, "A.3mf") },
    });

    const refused = setup({ found: [{ id: "bambu", path: BAMBU }], launch: async () => ({ ok: false, systemCode: "EACCES", systemText: "spawn EACCES" }) });
    const s2 = refused.make();
    await s2.choose("bambu");
    expect(await s2.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({ kind: "error", error: { code: "HC-PRINT-006", systemCode: "EACCES", systemText: "spawn EACCES" } });
  });

  it("refuses a second send from the same window while the first is running", async () => {
    let release!: () => void;
    const env = setup({
      found: [{ id: "bambu", path: BAMBU }],
      launch: () => new Promise((resolve) => (release = () => resolve({ ok: true }))),
    });
    const service = env.make();
    await service.choose("bambu");
    const first = service.send(1, { bytes: ZIP, documentName: "A" });
    await new Promise((r) => setTimeout(r, 0));
    await expect(service.send(1, { bytes: ZIP, documentName: "A" })).rejects.toThrow(/already on its way/);
    release();
    expect(await first).toMatchObject({ kind: "sent" });
  });
});

describe("another program", () => {
  it("takes an existing .exe from the native dialog, remembers it and chooses it", async () => {
    const env = setup({ programs: [CURA], picks: [CURA] });
    const service = env.make();
    const answer = await service.pickProgram(1, { title: "T", filterName: "F" });
    expect(answer).toMatchObject({ kind: "picked", state: { chosen: "custom", slicers: [{ id: "custom", name: "UltiMaker-Cura", path: CURA }] } });
    expect(env.pickCalls).toEqual([{ title: "T", filterName: "F" }]);
    expect(await service.send(1, { bytes: ZIP, documentName: "A" })).toMatchObject({ kind: "sent", slicer: { id: "custom" } });
    expect(env.launches).toEqual([{ program: CURA, args: [join(CACHE, "A.3mf")] }]);
    // Remembered for the next run, and nothing is looked for again because a program is chosen.
    expect((await env.make().state()).chosen).toBe("custom");
  });

  it("refuses a script, a missing file, and accepts a cancelled dialog quietly", async () => {
    const env = setup({ programs: ["C:\\x\\run.bat"], picks: ["C:\\x\\run.bat", "C:\\x\\missing.exe", null] });
    const service = env.make();
    expect(await service.pickProgram(1)).toMatchObject({ kind: "refused", path: "C:\\x\\run.bat", state: { chosen: null } });
    expect(await service.pickProgram(1)).toMatchObject({ kind: "refused", path: "C:\\x\\missing.exe" });
    expect(await service.pickProgram(1)).toMatchObject({ kind: "cancelled" });
  });
});

describe("what is remembered", () => {
  it("a damaged or foreign file counts as nothing remembered; a path that is no program is refused", () => {
    expect(parseMemory(null, "win32")).toEqual(EMPTY_MEMORY);
    expect(parseMemory("{", "win32")).toEqual(EMPTY_MEMORY);
    expect(parseMemory(JSON.stringify({ version: 2, detected: null, chosen: null, custom: null }), "win32")).toEqual(EMPTY_MEMORY);
    expect(parseMemory(JSON.stringify({ version: 1, detected: null, chosen: null, custom: "C:\\x\\run.bat" }), "win32")).toEqual(EMPTY_MEMORY);
    expect(parseMemory(JSON.stringify({ version: 1, detected: [{ id: "cura", path: CURA }], chosen: null, custom: null }), "win32")).toEqual(EMPTY_MEMORY);
    expect(parseMemory(JSON.stringify({ version: 1, detected: [], chosen: "evil", custom: null }), "win32")).toEqual(EMPTY_MEMORY);
    const memory = { detected: [{ id: "orca" as const, path: ORCA }], chosen: "orca" as const, custom: CURA };
    expect(parseMemory(serializeMemory(memory), "win32")).toEqual(memory);
  });
});

describe("showing and emptying the cache folder", () => {
  it("shows only a file of the cache folder by its name, and opens the folder", async () => {
    const env = setup({ found: [{ id: "bambu", path: BAMBU }] });
    const service = env.make();
    env.fs.put(join(CACHE, "A.3mf"), ZIP);
    expect(await service.reveal({ target: "file", fileName: "A.3mf" })).toEqual({ ok: true });
    expect(env.shown).toEqual([join(CACHE, "A.3mf")]);
    expect(await service.reveal({ target: "file", fileName: "B.3mf" })).toMatchObject({ ok: false });
    await expect(service.reveal({ target: "file", fileName: "..\\settings.json" })).rejects.toThrow(TypeError);
    expect(await service.reveal({ target: "folder" })).toEqual({ ok: true });
    expect(env.opened).toEqual([CACHE]);
  });

  it("Leeren answers how many files went, or HC-PRINT-008 when one is held", async () => {
    const env = setup();
    const service = env.make();
    await env.cacheFs.mkdirp(CACHE);
    env.fs.put(join(CACHE, "A.3mf"), ZIP);
    env.fs.put(join(CACHE, "B.3mf"), ZIP);
    env.fs.fail("unlink", join(CACHE, "B.3mf"), sysError("EBUSY"), 1);
    expect(await service.clear()).toMatchObject({ kind: "error", error: { code: "HC-PRINT-008", systemCode: "EBUSY", path: CACHE } });
    expect(await service.clear()).toEqual({ kind: "cleared", removed: 1 });
    expect(await service.clear()).toEqual({ kind: "cleared", removed: 0 });
  });
});
