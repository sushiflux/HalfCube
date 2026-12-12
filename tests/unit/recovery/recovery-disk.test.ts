// The recovery service on the real disk (desktop/src/files/node-ports.ts) in a temporary folder: two program instances
// that only differ in their process id, one crashing, and what the other sees.
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileService, type DialogPort, type SystemPort } from "../../../desktop/src/files/file-service.ts";
import { nodeFs, nodeRecoveryFs, nodeSystem, systemBootTimeMs } from "../../../desktop/src/files/node-ports.ts";
import { RecoveryService, STRAY_AGE_MS } from "../../../desktop/src/recovery/recovery-service.ts";
import { TEST_LOCK_KEY } from "../files/helpers.ts";

let folder: string;
let picks: string[];
/** Process ids the "operating system" reports as running. */
let running: Set<number>;

const dialogs: DialogPort = {
  open: async () => picks.shift() ?? null,
  openMesh: async () => null,
  save: async () => picks.shift() ?? null,
};

/** One program instance on the real disk; the process table is faked so that a "crash" is a process id that is no longer running. */
function start(pid: number) {
  running.add(pid);
  const system: SystemPort = { ...nodeSystem, pid: () => pid, isProcessRunning: (other) => running.has(other) };
  const files = new FileService({
    fs: nodeFs,
    dialogs,
    system,
    appName: "HalfCube",
    lockKey: () => TEST_LOCK_KEY,
    maxFileBytes: 1_000_000,
    maxMeshBytes: 1_000_000,
    log: () => undefined,
  });
  const logs: string[] = [];
  const recovery = new RecoveryService({
    fs: nodeRecoveryFs,
    system,
    files,
    folder: join(folder, "recovery"),
    maxEntryBytes: 1_000_000,
    bootTimeMs: systemBootTimeMs,
    log: (line) => logs.push(line),
  });
  return { files, recovery, logs, crash: () => running.delete(pid) };
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hc-recovery-"));
  picks = [];
  running = new Set();
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const names = async (sub: string) => (await readdir(join(folder, sub))).sort();

describe("recovery on the real disk", () => {
  it("writes an entry, replaces it, and leaves only the record, the container and the marker", async () => {
    const a = start(41001);
    const first = await a.recovery.write(1, { id: "doc-disk-0001", displayName: "Unbenannt", token: null, bytes: new Uint8Array([1, 2, 3]) });
    expect(first.kind).toBe("written");
    const second = await a.recovery.write(1, { id: "doc-disk-0001", displayName: "Unbenannt", token: null, bytes: new Uint8Array([4, 5]) });
    expect(second.kind).toBe("written");
    const listing = await names("recovery");
    expect(listing.filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect(listing.filter((n) => n.endsWith(".hcube"))).toHaveLength(1);
    expect(listing).toContain("doc-disk-0001.json");
    expect(await names(join("recovery", "instances"))).toHaveLength(1);
    const record = JSON.parse(await readFile(join(folder, "recovery", "doc-disk-0001.json"), "utf8")) as { file: string; size: number };
    expect([...(await readFile(join(folder, "recovery", record.file)))]).toEqual([4, 5]);
    expect(record.size).toBe(2);
  });

  it("another instance that is still running never sees the entry; after the crash it does and can restore it", async () => {
    const project = join(folder, "part.hcube");
    await writeFile(project, "ORIGINAL");
    const a = start(41001);
    picks.push(project);
    const opened = await a.files.open(1, {});
    if (opened.kind !== "opened") throw new Error("expected opened");
    await a.recovery.write(1, { id: "doc-disk-0002", displayName: "part.hcube", token: opened.token, bytes: new Uint8Array([9, 8, 7]) });

    const b = start(41002);
    expect(await b.recovery.list()).toEqual({ kind: "listed", entries: [] });
    expect(await b.recovery.restore(1, { id: "doc-disk-0002" })).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    expect(await b.recovery.discard(1, "doc-disk-0002")).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    expect(existsSync(join(folder, "recovery", "doc-disk-0002.json"))).toBe(true);

    a.crash();
    const listed = await b.recovery.list();
    expect(listed).toMatchObject({ kind: "listed", entries: [{ id: "doc-disk-0002", displayName: "part.hcube", original: "present", originalChanged: false, size: 3 }] });

    // The crashed instance's lock file is still there, and is taken over without a question: its process is gone.
    const restored = await b.recovery.restore(1, { id: "doc-disk-0002" });
    if (restored.kind !== "restored" || !restored.original) throw new Error(`expected a restore with an original, got ${JSON.stringify(restored)}`);
    expect([...restored.bytes]).toEqual([9, 8, 7]);
    expect(restored.original.displayName).toBe("part.hcube");
    expect(await readFile(project, "utf8")).toBe("ORIGINAL"); // the original is untouched
    expect(await b.recovery.list()).toEqual({ kind: "listed", entries: [] });

    // Saved or closed: the entry goes.
    expect(await b.recovery.discard(1, "doc-disk-0002")).toEqual({ kind: "discarded" });
    expect((await names("recovery")).filter((n) => n.startsWith("doc-disk-0002"))).toEqual([]);
  });

  it("a clean end removes the instance's entries and its marker", async () => {
    const a = start(41001);
    await a.recovery.write(1, { id: "doc-disk-0003", displayName: "x", token: null, bytes: new Uint8Array([1]) });
    a.recovery.shutdownSync();
    expect(await names("recovery")).toEqual(["instances"]);
    expect(await names(join("recovery", "instances"))).toEqual([]);
  });

  it("at start it removes old stray files and keeps young ones", async () => {
    const a = start(41001);
    await a.recovery.write(1, { id: "doc-disk-0004", displayName: "x", token: null, bytes: new Uint8Array([1]) });
    const old = join(folder, "recovery", "doc-disk-0005.aaaaaaaa.hcube");
    const young = join(folder, "recovery", "doc-disk-0005.bbbbbbbb.hcube");
    await writeFile(old, "old");
    await writeFile(young, "young");
    const past = new Date(Date.now() - STRAY_AGE_MS - 60_000);
    await utimes(old, past, past);
    a.crash();
    const b = start(41002);
    await b.recovery.start();
    const left = await names("recovery");
    expect(left).not.toContain("doc-disk-0005.aaaaaaaa.hcube");
    expect(left).toContain("doc-disk-0005.bbbbbbbb.hcube");
    expect(left).toContain("doc-disk-0004.json");
  });
});
