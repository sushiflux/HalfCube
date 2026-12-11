// The real ports (desktop/src/files/node-ports.ts) behind the file service, on the real disk in a temporary folder:
// atomic save, a second opener meeting the lock file, and the lock's removal.
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileService, lockPathFor, type DialogPort } from "../../../desktop/src/files/file-service.ts";
import { nodeFs, nodeSystem } from "../../../desktop/src/files/node-ports.ts";

let folder: string;
let picks: string[];

const dialogs: DialogPort = {
  open: async () => picks.shift() ?? null,
  openMesh: async () => picks.shift() ?? null,
  save: async () => picks.shift() ?? null,
};

const make = () => new FileService({ fs: nodeFs, dialogs, system: nodeSystem, appName: "HalfCube", maxFileBytes: 1_000_000, maxMeshBytes: 1_000_000, log: () => undefined });

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hc-files-"));
  picks = [];
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("bounded read on the real disk", () => {
  it("returns the whole file when it is shorter than the bound, at most the bound when it is longer", async () => {
    const target = join(folder, "big.bin");
    await writeFile(target, Buffer.alloc(5000, 7));
    expect((await nodeFs.readFile(target, 10_000)).byteLength).toBe(5000);
    expect((await nodeFs.readFile(target, 5000)).byteLength).toBe(5000);
    const cut = await nodeFs.readFile(target, 1001);
    expect(cut.byteLength).toBe(1001);
    expect(cut.every((b) => b === 7)).toBe(true);
    expect((await nodeFs.readFile(target)).byteLength).toBe(5000);
  });

  it("a missing file rejects with ENOENT like the unbounded read", async () => {
    await expect(nodeFs.readFile(join(folder, "nope.bin"), 10)).rejects.toMatchObject({ code: "ENOENT" });
  });
});

describe("file service on the real disk", () => {
  it("saves a new file atomically, then overwrites it, leaving no temporary file behind", async () => {
    const service = make();
    const target = join(folder, "part.hcube");
    picks.push(target);
    const first = await service.save(1, { token: null, saveAs: false, bytes: new Uint8Array([1, 2, 3]) });
    expect(first.kind).toBe("saved");
    if (first.kind !== "saved") return;
    expect([...(await readFile(target))]).toEqual([1, 2, 3]);
    const second = await service.save(1, { token: first.token, saveAs: false, bytes: new Uint8Array([9, 9]) });
    expect(second.kind).toBe("saved");
    expect([...(await readFile(target))]).toEqual([9, 9]);
    expect((await readdir(folder)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    await service.release(1, first.token);
    expect((await readdir(folder)).sort()).toEqual(["part.hcube"]);
  });

  it("a read-only file is refused with HC-FILE-011 and stays as it was", async () => {
    const service = make();
    const target = join(folder, "locked.hcube");
    await writeFile(target, "KEEP", { mode: 0o444 });
    picks.push(target);
    const opened = await service.open(1, {});
    if (opened.kind !== "opened") throw new Error("expected opened");
    const result = await service.save(1, { token: opened.token, saveAs: false, bytes: new Uint8Array([1]) });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-011" } });
    expect(await readFile(target, "utf8")).toBe("KEEP");
    expect((await readdir(folder)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    await service.release(1, opened.token);
  });

  it("a second opener meets the lock file; \"Trotzdem öffnen\" takes it over and the release removes it", async () => {
    const target = join(folder, "shared.hcube");
    await writeFile(target, "DATA");
    const other = make();
    picks.push(target);
    const first = await other.open(1, {});
    if (first.kind !== "opened") throw new Error("expected opened");
    expect(first.lock).toBe("held");
    const lock = JSON.parse(await readFile(lockPathFor(target), "utf8")) as Record<string, unknown>;
    expect(lock).toMatchObject({ pid: process.pid, app: "HalfCube" });

    // Same process, so the second service sees a lock of a running process: a foreign one.
    const service = make();
    picks.push(target);
    const locked = await service.open(1, {});
    expect(locked.kind).toBe("locked");
    if (locked.kind !== "locked") return;
    const forced = await service.open(1, { token: locked.token, force: true });
    expect(forced).toMatchObject({ kind: "opened", lock: "held" });
    expect(new TextDecoder().decode(forced.kind === "opened" ? forced.bytes : new Uint8Array())).toBe("DATA");

    await service.release(1, locked.token);
    await expect(readFile(lockPathFor(target))).rejects.toMatchObject({ code: "ENOENT" });
    await other.release(1, first.token); // its lock is gone already; no error
  });

  it("takes over the lock of a process that is gone, silently", async () => {
    const target = join(folder, "stale.hcube");
    await writeFile(target, "DATA");
    // A pid that cannot belong to a running process (above the limit of every supported system's pid space).
    const stale = { user: nodeSystem.userName(), host: nodeSystem.hostName(), pid: 2_147_483_646, since: "2026-01-01T00:00:00.000Z", app: "HalfCube" };
    await writeFile(lockPathFor(target), JSON.stringify(stale));
    const service = make();
    picks.push(target);
    expect(await service.open(1, {})).toMatchObject({ kind: "opened", lock: "held" });
    service.releaseAllSync();
    await expect(readFile(lockPathFor(target))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("nodeSystem.isProcessRunning knows this process and refuses nonsense", () => {
    expect(nodeSystem.isProcessRunning(process.pid)).toBe(true);
    expect(nodeSystem.isProcessRunning(0)).toBe(false);
    expect(nodeSystem.isProcessRunning(-5)).toBe(false);
    expect(nodeSystem.isProcessRunning(1.5)).toBe(false);
  });
});
