// The recovery service (desktop/src/recovery/recovery-service.ts) against in-memory fakes: autosave entries, the offer after
// a crash, restore with the original file's lock, discard, and what a still running instance protects.
import { basename, dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_RECOVERY_DOCUMENTS, STRAY_AGE_MS } from "../../../desktop/src/recovery/recovery-service.ts";
import { lockJson, sysError } from "../files/helpers.ts";
import { bytes, FakeRecoveryFs, ID1, ID2, instance, MAX_ENTRY, otherProject, project, projectLock, recoveryDir, type Instance } from "./helpers.ts";

const recordPath = (id: string) => join(recoveryDir, `${id}.json`);
const markerDir = join(recoveryDir, "instances");

/** The record of an entry as stored on the fake disk. */
function recordOf(fs: FakeRecoveryFs, id: string): Record<string, unknown> {
  return JSON.parse(fs.text(recordPath(id)) ?? "null") as Record<string, unknown>;
}

const containers = (fs: FakeRecoveryFs) => fs.names(recoveryDir).filter((n) => n.endsWith(".hcube"));
const records = (fs: FakeRecoveryFs) => fs.names(recoveryDir).filter((n) => n.endsWith(".json"));
const strays = (fs: FakeRecoveryFs) => fs.names(recoveryDir).filter((n) => n.endsWith(".tmp"));

/** Opens the project file through the file service and returns its token (a document that was saved before). */
async function openProject(inst: Instance, owner = 1): Promise<string> {
  inst.fs.put(project, "PROJECT");
  inst.dialogs.openPicks.push(project);
  const result = await inst.files.open(owner, {});
  if (result.kind !== "opened") throw new Error(`expected opened, got ${result.kind}`);
  return result.token;
}

describe("writing entries", () => {
  let fs: FakeRecoveryFs;
  let running: Set<number>;
  let a: Instance;
  beforeEach(() => {
    fs = new FakeRecoveryFs();
    running = new Set();
    a = instance(fs, running, "a", 100);
  });

  it("writes the container and a record that points to it, atomically, with this instance as owner", async () => {
    const result = await a.recovery.write(1, { id: ID1, displayName: "Unbenannt", token: null, bytes: bytes(1, 2, 3) });
    expect(result).toEqual({ kind: "written", autosavedAt: "2026-11-27T10:00:00.000Z" });
    const record = recordOf(fs, ID1);
    expect(record).toMatchObject({ format: 1, id: ID1, displayName: "Unbenannt", originalPath: null, originalMtime: null, size: 3 });
    expect(record.file).toMatch(new RegExp(`^${ID1}\\.[0-9a-f]{8}\\.hcube$`));
    expect([...(fs.files.get(join(recoveryDir, record.file as string))?.bytes ?? [])]).toEqual([1, 2, 3]);
    expect(strays(fs)).toEqual([]);
    // Both files were written through a temporary name and renamed into place.
    expect(fs.ops.filter((o) => o.startsWith("rename ")).length).toBeGreaterThanOrEqual(2);
  });

  it("writes an instance marker with the process id and start time before the first entry", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "Unbenannt", token: null, bytes: bytes(1) });
    const markers = fs.names(markerDir);
    expect(markers).toHaveLength(1);
    const marker = JSON.parse(fs.text(join(markerDir, markers[0] ?? "")) ?? "null") as Record<string, unknown>;
    expect(marker).toMatchObject({ format: 1, pid: 100, startedAt: "2026-11-27T10:00:00.000Z" });
    expect(recordOf(fs, ID1).owner).toBe(marker.id);
  });

  it("a second write replaces the entry: one record, one container, the old container is removed", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "Unbenannt", token: null, bytes: bytes(1) });
    const first = recordOf(fs, ID1).file;
    a.system.clock = new Date("2026-11-27T10:05:00.000Z");
    await a.recovery.write(1, { id: ID1, displayName: "Unbenannt", token: null, bytes: bytes(7, 7) });
    expect(records(fs)).toEqual([`${ID1}.json`]);
    expect(containers(fs)).toHaveLength(1);
    const record = recordOf(fs, ID1);
    expect(record.file).not.toBe(first);
    expect(record.autosavedAt).toBe("2026-11-27T10:05:00.000Z");
    expect([...(fs.files.get(join(recoveryDir, record.file as string))?.bytes ?? [])]).toEqual([7, 7]);
  });

  it("notes the original file and its modification time when the document has a token", async () => {
    const token = await openProject(a);
    fs.mtimes.set(project, Date.parse("2026-11-27T09:00:00.000Z"));
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1) });
    expect(recordOf(fs, ID1)).toMatchObject({ originalPath: project, originalMtime: "2026-11-27T09:00:00.000Z" });
  });

  it("an unknown token, or one of another window, is refused with HC-FILE-020 and nothing is written", async () => {
    const token = await openProject(a, 1);
    const unknown = await a.recovery.write(1, { id: ID1, displayName: "x", token: "f".repeat(32), bytes: bytes(1) });
    expect(unknown).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
    const otherWindow = await a.recovery.write(2, { id: ID2, displayName: "x", token, bytes: bytes(1) });
    expect(otherWindow).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
    expect(records(fs)).toEqual([]);
    expect(containers(fs)).toEqual([]);
  });

  it("refuses an empty autosave and one over the limit with the numbers in the text", async () => {
    const empty = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes() });
    expect(empty).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
    const big = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: new Uint8Array(MAX_ENTRY + 1) });
    expect(big).toMatchObject({ kind: "error", error: { code: "HC-FILE-020", systemText: expect.stringContaining(String(MAX_ENTRY + 1)) as unknown } });
    expect(a.recovery.ownIds()).toEqual([]);
  });

  it("accepts an autosave of exactly the limit", async () => {
    const result = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: new Uint8Array(MAX_ENTRY).fill(1) });
    expect(result.kind).toBe("written");
  });

  it("refuses a document id of another window", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const result = await a.recovery.write(2, { id: ID1, displayName: "x", token: null, bytes: bytes(2) });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
  });

  it("limits the number of documents one instance keeps", async () => {
    for (let i = 0; i < MAX_RECOVERY_DOCUMENTS; i++) {
      const result = await a.recovery.write(1, { id: `document-${String(i).padStart(4, "0")}`, displayName: "x", token: null, bytes: bytes(1) });
      expect(result.kind).toBe("written");
    }
    const over = await a.recovery.write(1, { id: "document-over-limit", displayName: "x", token: null, bytes: bytes(1) });
    expect(over).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
    // Replacing one of the existing entries still works.
    const again = await a.recovery.write(1, { id: "document-0000", displayName: "x", token: null, bytes: bytes(2) });
    expect(again.kind).toBe("written");
  });

  it("refuses an id whose record belongs to another instance, even a crashed one", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    a.system.crash();
    const b = instance(fs, running, "b", 200);
    const result = await b.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(2) });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
    expect(records(fs)).toEqual([`${ID1}.json`]);
    expect(containers(fs)).toHaveLength(1);
  });

  describe("failures leave the earlier entry whole and no stray file", () => {
    it("a full drive while writing the container: HC-FILE-020 with ENOSPC, the earlier entry intact", async () => {
      await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
      const before = recordOf(fs, ID1);
      fs.fail("write", (p) => p.endsWith(".tmp"), sysError("ENOSPC", "ENOSPC: no space left on device"), 1);
      const result = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(9, 9) });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-020", systemCode: "ENOSPC" } });
      expect(recordOf(fs, ID1)).toEqual(before);
      expect(containers(fs)).toEqual([before.file]);
      expect(strays(fs)).toEqual([]);
    });

    it("a failing record write removes the new container and keeps the old pair", async () => {
      await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
      const before = recordOf(fs, ID1);
      fs.fail("rename", recordPath(ID1), sysError("EACCES", "EACCES: permission denied"), 1);
      const result = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(9, 9) });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-020", systemCode: "EACCES" } });
      expect(recordOf(fs, ID1)).toEqual(before);
      expect(containers(fs)).toEqual([before.file]);
      expect(strays(fs)).toEqual([]);
    });

    it("the error is complete: code, system code, text and the file; and it is logged", async () => {
      fs.fail("write", (p) => p.endsWith(".tmp") && !p.includes("instances"), sysError("EIO", "EIO: i/o error"), 1);
      const result = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-020", systemCode: "EIO", systemText: "EIO: i/o error", path: recordPath(ID1) } });
      expect(a.logs.some((l) => l.includes("EIO"))).toBe(true);
    });

    it("no instance marker possible: no entry is written (another instance could not tell it is alive)", async () => {
      fs.fail("write", (p) => p.includes("instances"), sysError("EACCES", "EACCES: permission denied"));
      const result = await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-020", systemCode: "EACCES" } });
      expect(records(fs)).toEqual([]);
    });
  });
});

describe("the offer after a crash", () => {
  let fs: FakeRecoveryFs;
  let running: Set<number>;
  let a: Instance;
  beforeEach(() => {
    fs = new FakeRecoveryFs();
    running = new Set();
    a = instance(fs, running, "a", 100);
  });

  it("lists nothing when there is no entry", async () => {
    const b = instance(fs, running, "b", 200);
    expect(await b.recovery.list()).toEqual({ kind: "listed", entries: [] });
  });

  it("never offers the entries of an instance that is still running, nor its own", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "Unbenannt", token: null, bytes: bytes(1) });
    const b = instance(fs, running, "b", 200);
    await b.recovery.write(1, { id: ID2, displayName: "Zwei", token: null, bytes: bytes(2) });
    expect(await b.recovery.list()).toEqual({ kind: "listed", entries: [] });
    expect(await a.recovery.list()).toEqual({ kind: "listed", entries: [] });
  });

  it("offers the entries of a crashed instance with name, time and the original's state", async () => {
    const token = await openProject(a);
    fs.mtimes.set(project, Date.parse("2026-11-27T09:00:00.000Z"));
    a.system.clock = new Date("2026-11-27T10:00:00.000Z");
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1, 2) });
    a.system.clock = new Date("2026-11-27T10:30:00.000Z");
    await a.recovery.write(1, { id: ID2, displayName: "Unbenannt", token: null, bytes: bytes(3) });
    a.system.crash();

    const b = instance(fs, running, "b", 200);
    const listed = await b.recovery.list();
    expect(listed).toEqual({
      kind: "listed",
      entries: [
        { id: ID2, displayName: "Unbenannt", autosavedAt: "2026-11-27T10:30:00.000Z", original: "none", savedAt: null, originalChanged: false, size: 1 },
        { id: ID1, displayName: "part.hcube", autosavedAt: "2026-11-27T10:00:00.000Z", original: "present", savedAt: "2026-11-27T09:00:00.000Z", originalChanged: false, size: 2 },
      ],
    });
  });

  it("never gives the page a path", async () => {
    const token = await openProject(a);
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1) });
    a.system.crash();
    const b = instance(fs, running, "b", 200);
    const text = JSON.stringify(await b.recovery.list());
    expect(text).not.toContain("projects");
    expect(text).not.toContain("hcube.lock");
  });

  it("shows a file that is gone as missing (with the time noted at the autosave) and a file changed since as changed", async () => {
    const token = await openProject(a);
    fs.mtimes.set(project, Date.parse("2026-11-27T09:00:00.000Z"));
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1) });
    a.system.crash();
    const b = instance(fs, running, "b", 200);

    fs.mtimes.set(project, Date.parse("2026-11-27T09:45:00.000Z"));
    expect(await b.recovery.list()).toMatchObject({ entries: [{ original: "present", savedAt: "2026-11-27T09:45:00.000Z", originalChanged: true }] });

    fs.files.delete(project);
    expect(await b.recovery.list()).toMatchObject({ entries: [{ original: "missing", savedAt: "2026-11-27T09:00:00.000Z", originalChanged: false }] });
  });

  it("does not go to the original itself while it makes the list: a file on a server counts as there, with the time noted at the autosave", async () => {
    const token = await openProject(a);
    fs.mtimes.set(project, Date.parse("2026-11-27T09:00:00.000Z"));
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1) });
    a.system.crash();
    const far = "\\\\server\\share\\part.hcube";
    fs.put(recordPath(ID1), JSON.stringify({ ...recordOf(fs, ID1), originalPath: far }));
    fs.ops.length = 0;
    const b = instance(fs, running, "b", 200);
    expect(await b.recovery.list()).toMatchObject({ entries: [{ original: "present", savedAt: "2026-11-27T09:00:00.000Z", originalChanged: false }] });
    expect(fs.ops.filter((o) => o.endsWith(far))).toEqual([`glance ${far}`]);
  });

  it("a restore names the file and no folder, also when somebody else has it and in every later answer", async () => {
    const token = await openProject(a);
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1) });
    a.system.crash();
    fs.put(projectLock, JSON.stringify({ user: "x", host: "y", pid: 1, since: "2026-11-27T09:00:00.000Z", app: "HalfCube" }));
    const b = instance(fs, running, "b", 200);
    const locked = await b.recovery.restore(1, { id: ID1 });
    if (locked.kind !== "locked") throw new Error(locked.kind);
    const restored = await b.recovery.restore(1, { id: ID1, token: locked.token, force: true });
    if (restored.kind !== "restored") throw new Error(restored.kind);
    const saved = await b.files.save(1, { token: restored.original!.token, saveAs: false, bytes: bytes(2) });
    for (const answer of [locked, restored.original, saved]) expect(answer).toMatchObject({ displayPath: basename(project) });
  });

  it("a project opened from a part keeps its surroundings over a crash", async () => {
    const token = await openProject(a);
    const within = dirname(dirname(project));
    vi.spyOn(a.files, "withinOf").mockReturnValue(within);
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(1) });
    a.system.crash();
    const b = instance(fs, running, "b", 200);
    const restored = await b.recovery.restore(1, { id: ID1 });
    if (restored.kind !== "restored") throw new Error(restored.kind);
    expect(b.files.withinOf(1, restored.original!.token)).toBe(within);
    expect(recordOf(fs, ID1)).toMatchObject({ originalWithin: within });
  });

  it("a marker from before the system started is dead although its process id is in use again", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const b = instance(fs, running, "b", 200, { bootTimeMs: () => Date.parse("2026-11-27T11:00:00.000Z") });
    // a's process id 100 runs (another program has it now), but a started before the system did.
    const listed = await b.recovery.list();
    expect(listed).toMatchObject({ kind: "listed", entries: [{ id: ID1 }] });
  });

  it("an instance without a marker is dead; one whose marker is damaged too", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    for (const name of fs.names(markerDir)) fs.put(join(markerDir, name), "not json");
    const b = instance(fs, running, "b", 200);
    expect(await b.recovery.list()).toMatchObject({ kind: "listed", entries: [{ id: ID1 }] });
  });

  it("skips a damaged record, once in the log, and still lists the others", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    await a.recovery.write(1, { id: ID2, displayName: "y", token: null, bytes: bytes(1) });
    a.system.crash();
    fs.put(recordPath(ID1), "{ broken");
    const b = instance(fs, running, "b", 200);
    const listed = await b.recovery.list();
    expect(listed).toMatchObject({ kind: "listed", entries: [{ id: ID2 }] });
    await b.recovery.list();
    expect(b.logs.filter((l) => l.includes(ID1))).toHaveLength(1);
  });

  it("skips records with an unexpected shape: another id, a container name from elsewhere, a path that is no project file", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    a.system.crash();
    const good = recordOf(fs, ID1);
    const b = instance(fs, running, "b", 200);
    for (const bad of [{ ...good, id: ID2 }, { ...good, file: "..\\evil.hcube" }, { ...good, originalPath: "C:\\Users\\x\\secret.txt" }, { ...good, size: 99 }, { ...good, owner: "zz" }]) {
      fs.put(recordPath(ID1), JSON.stringify(bad));
      expect(await b.recovery.list()).toEqual({ kind: "listed", entries: [] });
    }
  });

  it("an unreadable recovery folder is HC-FILE-021 with the system code", async () => {
    const b = instance(fs, running, "b", 200);
    const original = fs.readdir.bind(fs);
    fs.readdir = async (path: string) => {
      if (path === recoveryDir) throw sysError("EACCES", "EACCES: permission denied");
      return original(path);
    };
    expect(await b.recovery.list()).toMatchObject({ kind: "error", error: { code: "HC-FILE-021", systemCode: "EACCES" } });
  });
});

describe("restoring", () => {
  let fs: FakeRecoveryFs;
  let running: Set<number>;
  let a: Instance;
  let b: Instance;

  /** a writes entry ID1 for the project file and crashes; b starts. */
  async function crashWithProject(): Promise<void> {
    const token = await openProject(a);
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(5, 6, 7) });
    a.system.crash();
    // a's lock file stays behind; b takes it over silently because a's process is gone.
    b = instance(fs, running, "b", 200);
  }

  beforeEach(() => {
    fs = new FakeRecoveryFs();
    running = new Set();
    a = instance(fs, running, "a", 100);
    b = instance(fs, running, "b", 200);
  });

  it("returns the container and a token for the original file, holding its lock like an open", async () => {
    await crashWithProject();
    const result = await b.recovery.restore(1, { id: ID1 });
    expect(result).toMatchObject({ kind: "restored", id: ID1, displayName: "part.hcube", originalGone: false, original: { displayName: "part.hcube", lock: "held" } });
    if (result.kind !== "restored" || !result.original) throw new Error("expected a restore with an original");
    expect([...result.bytes]).toEqual([5, 6, 7]);
    expect(result.original.token).toMatch(/^[0-9a-f]{32}$/);
    expect(b.files.pathOf(1, result.original.token)).toBe(project);
    expect(JSON.parse(fs.text(projectLock) ?? "null")).toMatchObject({ pid: 200 });
    // The original file itself was not read: the page gets the recovered bytes.
    expect(fs.ops.filter((o) => o === `readFile ${project}`)).toHaveLength(1); // only a's own open
  });

  it("restores a never-saved document without a token", async () => {
    await a.recovery.write(1, { id: ID2, displayName: "Unbenannt", token: null, bytes: bytes(4) });
    a.system.crash();
    const result = await b.recovery.restore(1, { id: ID2 });
    expect(result).toMatchObject({ kind: "restored", displayName: "Unbenannt", original: null, originalGone: false });
  });

  it("the entry becomes ours: it is not offered again, belongs to this instance, and stays until discarded", async () => {
    await crashWithProject();
    await b.recovery.restore(7, { id: ID1 });
    expect(await b.recovery.list()).toEqual({ kind: "listed", entries: [] });
    expect(b.recovery.ownIds()).toEqual([ID1]);
    const marker = JSON.parse(fs.text(join(markerDir, fs.names(markerDir).find((n) => n.includes("b")) ?? "")) ?? "null") as { id: string };
    expect(recordOf(fs, ID1).owner).toBe(marker.id);
    // A third instance sees a running owner now and offers nothing.
    const c = instance(fs, running, "c", 300);
    expect(await c.recovery.list()).toEqual({ kind: "listed", entries: [] });
    // And b can go on autosaving the restored document under the same id.
    expect((await b.recovery.write(7, { id: ID1, displayName: "part.hcube", token: null, bytes: bytes(8) })).kind).toBe("written");
  });

  it("a file that is gone comes back as an unnamed document and says so", async () => {
    await crashWithProject();
    fs.files.delete(project);
    const result = await b.recovery.restore(1, { id: ID1 });
    expect(result).toMatchObject({ kind: "restored", original: null, originalGone: true });
    expect(recordOf(fs, ID1).originalPath).toBeNull();
    expect(b.files.tokenCount(1)).toBe(0);
  });

  it("an original that cannot be bound (no permission) is reported, and the document is restored without it", async () => {
    await crashWithProject();
    fs.fail("stat", project, sysError("EACCES", "EACCES: permission denied"));
    const result = await b.recovery.restore(1, { id: ID1 });
    expect(result).toMatchObject({ kind: "restored", original: null, originalGone: false, originalError: { code: "HC-FILE-001", systemCode: "EACCES" } });
  });

  it("a lock of someone else on the original asks the page; force continues, and nothing is restored before", async () => {
    await crashWithProject();
    fs.put(projectLock, lockJson());
    const locked = await b.recovery.restore(1, { id: ID1 });
    expect(locked).toMatchObject({ kind: "locked", id: ID1, displayName: "part.hcube", holder: { who: "named", user: "bernd", host: "PC-BERND" } });
    if (locked.kind !== "locked") return;
    expect(b.recovery.ownIds()).toEqual([]); // not adopted yet
    expect(fs.text(projectLock)).toContain("bernd");

    const forced = await b.recovery.restore(1, { id: ID1, token: locked.token, force: true });
    expect(forced).toMatchObject({ kind: "restored", original: { token: locked.token, lock: "held" } });
    // Ours now: format 2 with this instance's process id (and no name).
    expect(JSON.parse(fs.text(projectLock) ?? "")).toMatchObject({ v: 2, pid: 200 });
    expect(b.recovery.ownIds()).toEqual([ID1]);
  });

  it("continuing a locked answer without force asks again", async () => {
    await crashWithProject();
    fs.put(projectLock, lockJson());
    const locked = await b.recovery.restore(1, { id: ID1 });
    if (locked.kind !== "locked") throw new Error("expected locked");
    expect(await b.recovery.restore(1, { id: ID1, token: locked.token })).toMatchObject({ kind: "locked", token: locked.token });
  });

  it("\"Abbrechen\" at the lock warning: restore as unnamed document without touching the original", async () => {
    await crashWithProject();
    fs.put(projectLock, lockJson());
    const locked = await b.recovery.restore(1, { id: ID1 });
    if (locked.kind !== "locked") throw new Error("expected locked");
    await b.files.release(1, locked.token);
    const result = await b.recovery.restore(1, { id: ID1, ignoreOriginal: true });
    expect(result).toMatchObject({ kind: "restored", original: null, originalGone: false });
    expect(fs.text(projectLock)).toContain("bernd");
    expect(recordOf(fs, ID1).originalPath).toBeNull();
  });

  it("refuses a token that does not belong to the entry's original file", async () => {
    await crashWithProject();
    fs.put(otherProject, "X");
    b.dialogs.openPicks.push(otherProject);
    const other = await b.files.open(1, {});
    if (other.kind !== "opened") throw new Error("expected opened");
    const result = await b.recovery.restore(1, { id: ID1, token: other.token, force: true });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    expect(b.recovery.ownIds()).toEqual([]);
  });

  it("refuses an entry of a running instance", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const result = await b.recovery.restore(1, { id: ID1 });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    expect(recordOf(fs, ID1)).toBeDefined();
  });

  it("gives a window the bytes of its own entry again and changes nothing; another window or instance gets nothing", async () => {
    const token = await openProject(a);
    await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(5, 6, 7) });
    const before = fs.text(recordPath(ID1));
    const tokens = a.files.tokenCount(1);
    expect(await a.recovery.restore(1, { id: ID1, reread: true })).toEqual({ kind: "restored", id: ID1, displayName: "part.hcube", bytes: bytes(5, 6, 7), original: null, originalGone: false });
    expect(fs.text(recordPath(ID1))).toBe(before);
    expect(a.files.tokenCount(1)).toBe(tokens);
    // It is still the entry of the running document: a later write replaces it, closing the window deletes it.
    expect((await a.recovery.write(1, { id: ID1, displayName: "part.hcube", token, bytes: bytes(8) })).kind).toBe("written");
    expect(await a.recovery.restore(2, { id: ID1, reread: true })).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    expect(await b.recovery.restore(1, { id: ID1, reread: true })).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    a.system.crash();
    expect(await b.recovery.restore(1, { id: ID1, reread: true })).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
  });

  it("an unknown id and a damaged record are HC-FILE-021 with a cause", async () => {
    const unknown = await b.recovery.restore(1, { id: ID1 });
    expect(unknown).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    fs.put(recordPath(ID2), "{}");
    const damaged = await b.recovery.restore(1, { id: ID2 });
    expect(damaged).toMatchObject({ kind: "error", error: { code: "HC-FILE-021", systemText: expect.stringContaining("damaged") as unknown } });
  });

  it("a container that cannot be read gives the lock on the original back", async () => {
    await crashWithProject();
    const container = join(recoveryDir, recordOf(fs, ID1).file as string);
    fs.fail("readFile", container, sysError("EIO", "EIO: i/o error"));
    const result = await b.recovery.restore(1, { id: ID1 });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-021", systemCode: "EIO" } });
    expect(fs.files.has(projectLock)).toBe(false);
    expect(b.files.tokenCount(1)).toBe(0);
  });

  it("still restores when the record cannot be rewritten (it is offered once more at worst)", async () => {
    await crashWithProject();
    fs.fail("rename", recordPath(ID1), sysError("EACCES", "EACCES: permission denied"));
    const result = await b.recovery.restore(1, { id: ID1 });
    expect(result.kind).toBe("restored");
    expect(b.logs.some((l) => l.includes("nicht übernommen"))).toBe(true);
  });
});

describe("discarding and ending", () => {
  let fs: FakeRecoveryFs;
  let running: Set<number>;
  let a: Instance;
  beforeEach(() => {
    fs = new FakeRecoveryFs();
    running = new Set();
    a = instance(fs, running, "a", 100);
  });

  it("discard removes the record and the container of the document's own entry; an unknown id is fine", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    expect(await a.recovery.discard(1, ID1)).toEqual({ kind: "discarded" });
    expect(records(fs)).toEqual([]);
    expect(containers(fs)).toEqual([]);
    expect(a.recovery.ownIds()).toEqual([]);
    expect(await a.recovery.discard(1, ID1)).toEqual({ kind: "discarded" });
    expect(await a.recovery.discard(1, ID2)).toEqual({ kind: "discarded" });
  });

  it("discard of an entry left behind (\"Verwerfen\") removes it", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    a.system.crash();
    const b = instance(fs, running, "b", 200);
    expect(await b.recovery.discard(1, ID1)).toEqual({ kind: "discarded" });
    expect(records(fs)).toEqual([]);
    expect(containers(fs)).toEqual([]);
  });

  it("discard refuses the entry of a running instance: HC-FILE-021, nothing removed", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const b = instance(fs, running, "b", 200);
    expect(await b.recovery.discard(1, ID1)).toMatchObject({ kind: "error", error: { code: "HC-FILE-021" } });
    expect(records(fs)).toEqual([`${ID1}.json`]);
  });

  it("discard of another window's entry is refused", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    expect(await a.recovery.discard(2, ID1)).toMatchObject({ kind: "error", error: { code: "HC-FILE-020" } });
    expect(records(fs)).toEqual([`${ID1}.json`]);
  });

  it("a failing delete of an own entry is HC-FILE-020 and keeps the entry in the table", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    fs.fail("unlink", recordPath(ID1), sysError("EBUSY", "EBUSY: resource busy"), 1);
    expect(await a.recovery.discard(1, ID1)).toMatchObject({ kind: "error", error: { code: "HC-FILE-020", systemCode: "EBUSY" } });
    expect(a.recovery.ownIds()).toEqual([ID1]);
    expect(await a.recovery.discard(1, ID1)).toEqual({ kind: "discarded" });
  });

  it("a damaged record can be discarded", async () => {
    fs.put(recordPath(ID1), "garbage");
    expect(await a.recovery.discard(1, ID1)).toEqual({ kind: "discarded" });
    expect(records(fs)).toEqual([]);
  });

  it("a write and a discard of one id run one after the other, in the order they came", async () => {
    const first = a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const second = a.recovery.discard(1, ID1);
    await Promise.all([first, second]);
    expect(records(fs)).toEqual([]);
    expect(containers(fs)).toEqual([]);
  });

  it("closing a window deletes its entries and no others", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    await a.recovery.write(2, { id: ID2, displayName: "y", token: null, bytes: bytes(2) });
    await a.recovery.releaseOwner(1);
    expect(records(fs)).toEqual([`${ID2}.json`]);
    expect(containers(fs)).toHaveLength(1);
    expect(a.recovery.ownIds()).toEqual([ID2]);
  });

  it("a clean end removes the entries and the marker of this instance and leaves the others alone", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const b = instance(fs, running, "b", 200);
    await b.recovery.write(1, { id: ID2, displayName: "y", token: null, bytes: bytes(2) });
    a.recovery.shutdownSync();
    expect(records(fs)).toEqual([`${ID2}.json`]);
    expect(containers(fs)).toHaveLength(1);
    expect(fs.names(markerDir)).toHaveLength(1);
    // A crash, by contrast, leaves everything.
    b.system.crash();
    const c = instance(fs, running, "c", 300);
    expect(await c.recovery.list()).toMatchObject({ kind: "listed", entries: [{ id: ID2 }] });
  });
});

describe("entries that must survive the end of their window (review 1.1)", () => {
  let fs: FakeRecoveryFs;
  let running: Set<number>;
  let a: Instance;
  beforeEach(() => {
    fs = new FakeRecoveryFs();
    running = new Set();
    a = instance(fs, running, "a", 100);
  });

  it("a window that closes without the page's decision (crash, no answer) keeps its entries, also through a clean end of the program", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    await a.recovery.write(2, { id: ID2, displayName: "y", token: null, bytes: bytes(2) });
    a.recovery.keepOwner(1);
    await a.recovery.releaseOwner(1); // the "closed" event of the window
    await a.recovery.releaseOwner(2); // a window the page decided about: its entry goes
    expect(records(fs)).toEqual([`${ID1}.json`]);
    a.recovery.shutdownSync(); // the program ends after its last window
    expect(records(fs)).toEqual([`${ID1}.json`]);
    expect(containers(fs)).toHaveLength(1);
    expect(fs.names(markerDir)).toHaveLength(0); // the marker is gone, so the entry counts as left behind
    const b = instance(fs, running, "b", 200);
    expect(await b.recovery.list()).toMatchObject({ kind: "listed", entries: [{ id: ID1 }] });
  });

  it("a write that was still running when the window was marked does not undo the mark", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    a.recovery.keepOwner(1);
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(2) });
    await a.recovery.releaseOwner(1);
    expect(records(fs)).toEqual([`${ID1}.json`]);
  });

  it("keepOwner touches only the entries of that window", async () => {
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    await a.recovery.write(2, { id: ID2, displayName: "y", token: null, bytes: bytes(2) });
    a.recovery.keepOwner(1);
    a.recovery.shutdownSync();
    expect(records(fs)).toEqual([`${ID1}.json`]);
  });

  describe("a restored entry the page could not read", () => {
    let b: Instance;
    beforeEach(async () => {
      await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
      a.system.crash();
      b = instance(fs, running, "b", 200);
      await b.recovery.restore(7, { id: ID1 }); // the page then fails to unpack it (a newer file format, a crashed engine)
    });

    it("stays when the window closes", async () => {
      await b.recovery.releaseOwner(7);
      expect(records(fs)).toEqual([`${ID1}.json`]);
      expect(containers(fs)).toHaveLength(1);
    });

    it("stays when the program ends, and the next start offers it again", async () => {
      b.recovery.shutdownSync();
      expect(records(fs)).toEqual([`${ID1}.json`]);
      const c = instance(fs, running, "c", 300);
      expect(await c.recovery.list()).toMatchObject({ kind: "listed", entries: [{ id: ID1 }] });
    });

    it("is an entry like any other once the page confirmed with its first write: closing the window deletes it", async () => {
      expect((await b.recovery.write(7, { id: ID1, displayName: "x", token: null, bytes: bytes(2) })).kind).toBe("written");
      await b.recovery.releaseOwner(7);
      expect(records(fs)).toEqual([]);
      expect(containers(fs)).toEqual([]);
    });

    it("can still be discarded by the page (the user chose \"Verwerfen\" or saved the document)", async () => {
      expect(await b.recovery.discard(7, ID1)).toEqual({ kind: "discarded" });
      expect(records(fs)).toEqual([]);
      expect(containers(fs)).toEqual([]);
    });
  });
});

describe("start-up cleanup", () => {
  let fs: FakeRecoveryFs;
  let running: Set<number>;
  beforeEach(() => {
    fs = new FakeRecoveryFs();
    running = new Set();
  });

  it("removes old files that no entry refers to, keeps young ones and referenced ones", async () => {
    const a = instance(fs, running, "a", 100);
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    a.system.crash();
    const referenced = [...fs.names(recoveryDir)];
    const now = a.system.clock.getTime();
    fs.put(join(recoveryDir, `~${ID2}.json.0000abcd.tmp`), "old tmp");
    fs.mtimes.set(join(recoveryDir, `~${ID2}.json.0000abcd.tmp`), now - STRAY_AGE_MS - 1000);
    fs.put(join(recoveryDir, `${ID2}.deadbeef.hcube`), "old container");
    fs.mtimes.set(join(recoveryDir, `${ID2}.deadbeef.hcube`), now - STRAY_AGE_MS - 1000);
    fs.put(join(recoveryDir, `${ID2}.cafebabe.hcube`), "young container (another instance is writing it)");
    fs.mtimes.set(join(recoveryDir, `${ID2}.cafebabe.hcube`), now - 1000);
    for (const name of referenced) fs.mtimes.set(join(recoveryDir, name), now - 10 * STRAY_AGE_MS);

    const b = instance(fs, running, "b", 200);
    await b.recovery.start();
    const left = fs.names(recoveryDir);
    expect(left).toEqual(expect.arrayContaining(referenced));
    expect(left).toContain(`${ID2}.cafebabe.hcube`);
    expect(left).not.toContain(`${ID2}.deadbeef.hcube`);
    expect(left.filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("removes the marker of a dead instance that left no entry, keeps one that did, and never one that runs", async () => {
    const a = instance(fs, running, "a", 100);
    await a.recovery.write(1, { id: ID1, displayName: "x", token: null, bytes: bytes(1) });
    const noEntry = instance(fs, running, "c", 300);
    await noEntry.recovery.write(1, { id: ID2, displayName: "y", token: null, bytes: bytes(1) });
    await noEntry.recovery.discard(1, ID2);
    const live = instance(fs, running, "d", 400);
    await live.recovery.start();
    expect(fs.names(markerDir)).toHaveLength(3);
    a.system.crash();
    noEntry.system.crash();

    const b = instance(fs, running, "b", 200);
    await b.recovery.start();
    // a's marker stays (its entry is waiting), c's is gone, d's runs, and b's own is new.
    expect(fs.names(markerDir)).toHaveLength(3);
    const ids = fs.names(markerDir).map((n) => n.slice(0, -5));
    expect(ids.some((id) => id.endsWith("c1"))).toBe(false);
  });

  it("a cleanup that fails is logged and does not stop the program", async () => {
    fs.folders.add(recoveryDir);
    const original = fs.readdir.bind(fs);
    fs.readdir = async (path: string) => {
      if (path === recoveryDir) throw sysError("EIO", "EIO: i/o error");
      return original(path);
    };
    const b = instance(fs, running, "b", 200);
    await expect(b.recovery.start()).resolves.toBeUndefined();
    expect(b.logs.some((l) => l.includes("EIO"))).toBe(true);
  });
});
