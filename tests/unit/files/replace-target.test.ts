// Every path that puts a new file in the place of an older one, on the real disk of Windows: the project save, the export, the table, the 3MF for the slicer
// and the video. Windows answers EPERM both for an older file that another program has open and for one the user may not replace, so the reason has to come
// from more than that code: "in use" (close the other program) or "no permission" (choose another place).
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { chmod, mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { VideoBeginResult, VideoFinishResult } from "../../../app/src/files/video-types.ts";
import type { CacheFsPort } from "../../../desktop/src/print/print-cache.ts";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn<() => void>(), on: vi.fn<() => void>() } }));

const { ExportService } = await import("../../../desktop/src/files/export-ipc.ts");
const { FileService } = await import("../../../desktop/src/files/file-service.ts");
const { TableFileService } = await import("../../../desktop/src/files/table-ipc.ts");
const { VideoFileService } = await import("../../../desktop/src/files/video-ipc.ts");
const { PrintService } = await import("../../../desktop/src/print/print-service.ts");
const { nodeFs, nodeSystem, nodeVideoFs } = await import("../../../desktop/src/files/node-ports.ts");

const log = () => undefined;
const system = { ...nodeSystem, sleep: () => Promise.resolve() };
const zip = new Uint8Array([0x50, 0x4b, 3, 4]);
const mp4 = new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70]);

interface Way {
  file: string;
  inUse: string;
  permission: string;
  /** Replaces the file and answers the code of the failure, or the kind of a success. */
  run(path: string, folder: string): Promise<string>;
}
const codeOf = (answer: { kind: string; error?: { code: string } }): string => answer.error?.code ?? answer.kind;

const ways: Record<string, Way> = {
  "project save": {
    file: "part.hcube",
    inUse: "HC-FILE-013",
    permission: "HC-FILE-011",
    run: async (path) => {
      const dialogs = { open: async () => null, openMesh: async () => null, save: async () => path };
      const service = new FileService({ fs: nodeFs, dialogs, system, appName: "HalfCube", maxFileBytes: 1000, maxMeshBytes: 1000, log });
      const answer = await service.save(1, { token: null, saveAs: true, bytes: zip });
      service.releaseAllSync();
      return codeOf(answer);
    },
  },
  export: {
    file: "part.3mf",
    inUse: "HC-EXPORT-004",
    permission: "HC-EXPORT-002",
    run: async (path) => codeOf(await new ExportService({ fs: nodeFs, system, dialogs: { save: async () => path, folder: async () => null }, log }).save(1, { format: "3mf", bytes: zip })),
  },
  table: {
    file: "part.csv",
    inUse: "HC-EXPORT-004",
    permission: "HC-EXPORT-002",
    run: async (path) => codeOf(await new TableFileService({ fs: nodeFs, system, dialogs: { open: async () => null, save: async () => path }, maxBytes: 1000, log }).save(1, { bytes: zip })),
  },
  "3D print": {
    file: "part.3mf",
    inUse: "HC-PRINT-004",
    permission: "HC-PRINT-002",
    run: async (path, folder) => {
      const cacheFs = { mkdirp: async () => undefined } as unknown as CacheFsPort;
      const isFile = (p: string) => stat(p).then((s) => s.isFile(), () => false);
      const service = new PrintService({
        platform: "win32", cacheDir: folder, storeFile: join(root, "print-slicer.json"), fs: nodeFs, cacheFs, system, isFile, log,
        detect: async () => [{ id: "orca", path: process.execPath }],
        launch: async () => ({ ok: true }),
        pickProgram: async () => null,
        showItem: log,
        openFolder: async () => "",
      });
      return codeOf(await service.send(1, { bytes: zip, documentName: "part", slicer: "orca" }));
    },
  },
  video: {
    file: "part.mp4",
    inUse: "HC-VIDEO-004",
    permission: "HC-VIDEO-002",
    run: async (path) => {
      const service = new VideoFileService({ fs: nodeVideoFs, system, dialogs: { save: async () => path }, showItem: log, maxBytes: 1000, log });
      const begun: VideoBeginResult = await service.begin(1, {});
      if (begun.kind !== "ready") return codeOf(begun);
      await service.write(1, { id: begun.id, position: 0, bytes: mp4 });
      const answer: VideoFinishResult = await service.finish(1, { id: begun.id, size: mp4.byteLength });
      return codeOf(answer);
    },
  },
};

let root: string;
let holder: ChildProcess | undefined;
const icacls = (...args: string[]) => execFileSync("icacls", args, { windowsHide: true, stdio: "ignore" });

/** Whether this process runs with administrator rights ("high" integrity level, the same id in every language of Windows). */
const elevated = () => execFileSync(join(process.env.SystemRoot ?? "C:/Windows", "System32", "whoami.exe"), ["/groups"], { windowsHide: true, encoding: "utf8" }).includes("S-1-16-12288");

/**
 * Whether a denied path can still be opened for writing. Node opens files with backup semantics, so an administrator whose restore privilege is enabled
 * passes every access rule and the situation cannot be made there. For a normal user this is never the case and the test has to run.
 */
async function denialIgnored(path: string, flags: "r+" | "wx"): Promise<boolean> {
  const handle = await open(path, flags).catch(() => null);
  if (!handle) return false;
  await handle.close();
  if (flags === "wx") await rm(path);
  return elevated();
}

/** The target of a way in a folder of its own, holding "OLD". */
async function place(situation: string, name: string, way: Way): Promise<{ folder: string; path: string }> {
  const folder = join(root, situation, name);
  await mkdir(folder, { recursive: true });
  const path = join(folder, way.file);
  await writeFile(path, "OLD");
  return { folder, path };
}

describe.runIf(process.platform === "win32")("replacing an older file on Windows", () => {
  /** How the other program opened the file: what it lets others do meanwhile. */
  const shares = ["Read", "ReadWrite", "None"];

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "hc-replace-"));
    const opens: string[] = [];
    for (const share of shares) for (const [name, way] of Object.entries(ways)) opens.push(`$f += [IO.File]::Open('${(await place(share, name, way)).path}','Open','Read','${share}')`);
    // One other program holds all the files until its input ends.
    holder = spawn("powershell", ["-NoProfile", "-Command", `$f = @(); ${opens.join("; ")}; 'open'; [Console]::In.ReadLine() | Out-Null`], { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
    await new Promise((done) => holder!.stdout!.once("data", done));
  }, 30_000);
  afterAll(async () => {
    const gone = new Promise((done) => holder?.once("exit", done));
    holder?.stdin?.end();
    await gone;
    execFileSync("icacls", [root, "/reset", "/t", "/c", "/q"], { windowsHide: true, stdio: "ignore" });
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }, 30_000);

  describe.each(Object.entries(ways))("%s", (name, way) => {
    const expectOld = async (folder: string, path: string) => {
      expect((await readdir(folder)).filter((n) => !n.startsWith("~$"))).toEqual([way.file]);
      expect(await readFile(path, "utf8")).toBe("OLD");
    };

    it.each(shares)("an older file another program has open (it shares: %s) is in use", async (share) => {
      const folder = join(root, share, name);
      expect(await way.run(join(folder, way.file), folder)).toBe(way.inUse);
      expect((await readdir(folder)).filter((n) => !n.startsWith("~$"))).toEqual([way.file]);
    });

    it("a file with the read-only attribute is a missing permission", async () => {
      const { folder, path } = await place("attribute", name, way);
      await chmod(path, 0o444);
      expect(await way.run(path, folder)).toBe(way.permission);
      await expectOld(folder, path);
      await chmod(path, 0o666);
    });

    it("a file the user may neither write nor delete is a missing permission", async (test) => {
      const { folder, path } = await place("file rights", name, way);
      icacls(path, "/deny", `${userInfo().username}:(WD,DE)`);
      icacls(folder, "/deny", `${userInfo().username}:(DC)`);
      test.skip(await denialIgnored(path, "r+"), "an administrator passes the access rules");
      expect(await way.run(path, folder)).toBe(way.permission);
      await expectOld(folder, path);
    });

    it("a folder the user may not write to is a missing permission, also with an older file in it", async (test) => {
      const { folder, path } = await place("folder rights", name, way);
      icacls(folder, "/deny", `${userInfo().username}:(WD)`);
      test.skip(await denialIgnored(join(folder, "probe"), "wx"), "an administrator passes the access rules");
      expect(await way.run(path, folder)).toBe(way.permission);
      await expectOld(folder, path);
    });

    it("an older file nobody holds is replaced", async () => {
      const { folder, path } = await place("free", name, way);
      expect(await way.run(path, folder)).not.toMatch(/^HC-/);
      expect(await readFile(path, "latin1")).not.toBe("OLD");
    });
  });
});
