// The desktop file service (desktop/src/files/file-service.ts) against in-memory fakes: tokens, opening, atomic saving with
// every failure path, and the lock file.
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyWriteError,
  FileService,
  lockPathFor,
  MAX_TOKENS_PER_WINDOW,
  RENAME_RETRIES,
  RENAME_RETRY_DELAY_MS,
} from "../../../desktop/src/files/file-service.ts";
import type { FileError } from "../../../app/src/files/types.ts";
import { bytesOf, dir, FakeDialogs, FakeFs, FakeSystem, lockJson, lockJsonV2, lockPath, projectPath, sysError, TEST_LOCK_KEY } from "./helpers.ts";

const MAX = 1000;
const MAX_MESH = 50;

function setup() {
  const fs = new FakeFs();
  const dialogs = new FakeDialogs();
  const system = new FakeSystem();
  const logs: string[] = [];
  const service = new FileService({
    fs,
    dialogs,
    system,
    appName: "HalfCube",
    lockKey: () => TEST_LOCK_KEY,
    maxFileBytes: MAX,
    maxMeshBytes: MAX_MESH,
    log: (line) => logs.push(line),
  });
  return { fs, dialogs, system, service, logs };
}

type Ctx = ReturnType<typeof setup>;

const tempFiles = (fs: FakeFs) => [...fs.files.keys()].filter((p) => p.endsWith(".tmp"));

async function openProject(ctx: Ctx, owner = 1) {
  ctx.fs.put(projectPath, "OLD");
  ctx.dialogs.openPicks.push(projectPath);
  const result = await ctx.service.open(owner, {});
  if (result.kind !== "opened") throw new Error(`expected opened, got ${result.kind}`);
  return result;
}

describe("tokens and opening", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("opens the chosen file and returns an opaque token, the bytes and the display names", async () => {
    const result = await openProject(ctx);
    expect(result.token).toMatch(/^[0-9a-f]{32}$/);
    expect(new TextDecoder().decode(result.bytes)).toBe("OLD");
    expect(result.displayName).toBe("part.hcube");
    expect(result.displayPath).toBe(projectPath);
    expect(result.lock).toBe("held");
    expect(ctx.service.tokenCount(1)).toBe(1);
  });

  it("returns cancelled and issues no token when the dialog is cancelled", async () => {
    ctx.dialogs.openPicks.push(null);
    expect(await ctx.service.open(1, {})).toEqual({ kind: "cancelled" });
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("passes the dialog the owner, the labels and the folder of the last file", async () => {
    await openProject(ctx, 7);
    ctx.dialogs.openPicks.push(null);
    await ctx.service.open(7, { labels: { title: "Öffnen", filterName: "Projekt" } });
    expect(ctx.dialogs.openCalls[1]).toEqual({ ownerId: 7, labels: { title: "Öffnen", filterName: "Projekt" }, defaultDir: dir });
  });

  it("keeps tokens apart per window: another window cannot use or release them", async () => {
    const opened = await openProject(ctx, 1);
    await expect(ctx.service.save(2, { token: opened.token, saveAs: false, bytes: bytesOf("X") })).rejects.toThrow("unknown");
    await expect(ctx.service.open(2, { token: opened.token })).rejects.toThrow("unknown");
    await ctx.service.release(2, opened.token);
    expect(ctx.service.tokenCount(1)).toBe(1);
    expect(ctx.fs.files.has(lockPath)).toBe(true);
  });

  it("issues different tokens for different opens", async () => {
    const a = await openProject(ctx);
    ctx.fs.put(join(dir, "other.hcube"), "B");
    ctx.dialogs.openPicks.push(join(dir, "other.hcube"));
    const b = await ctx.service.open(1, {});
    expect(b.kind === "opened" && b.token).not.toBe(a.token);
  });

  it("refuses a window that holds too many tokens", async () => {
    for (let i = 0; i < MAX_TOKENS_PER_WINDOW; i++) {
      const path = join(dir, `f${i}.hcube`);
      ctx.fs.put(path, "x");
      ctx.dialogs.openPicks.push(path);
      await ctx.service.open(1, {});
    }
    ctx.fs.put(projectPath, "x");
    ctx.dialogs.openPicks.push(projectPath);
    await expect(ctx.service.open(1, {})).rejects.toThrow("at most");
  });

  it("refuses a file over the size limit before it reads it: HC-FILE-002, no token, no lock", async () => {
    ctx.fs.put(projectPath, new Uint8Array(MAX + 1));
    ctx.dialogs.openPicks.push(projectPath);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", size: MAX + 1, maxSize: MAX, path: projectPath } });
    expect(ctx.fs.count("readFile")).toBe(0);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("a file that grows after the size check is refused after a read of at most limit + 1 bytes, with its size now (review 1.1, finding 7)", async () => {
    ctx.fs.put(projectPath, new Uint8Array(MAX));
    ctx.dialogs.openPicks.push(projectPath);
    const release = ctx.fs.gate("readFile", projectPath);
    const pending = ctx.service.open(1, {});
    while (!ctx.fs.waiting.includes(`readFile ${projectPath}`)) await Promise.resolve();
    ctx.fs.put(projectPath, new Uint8Array(MAX * 50)); // another program appends while we are about to read
    release();
    const result = await pending;
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", size: MAX * 50, maxSize: MAX } });
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("reads with a bound of limit + 1 bytes", async () => {
    ctx.fs.put(projectPath, new Uint8Array(10));
    ctx.dialogs.openPicks.push(projectPath);
    const spy = vi.spyOn(ctx.fs, "readFile");
    await ctx.service.open(1, {});
    expect(spy).toHaveBeenCalledWith(projectPath, MAX + 1);
  });

  it("accepts a file of exactly the limit", async () => {
    ctx.fs.put(projectPath, new Uint8Array(MAX));
    ctx.dialogs.openPicks.push(projectPath);
    expect((await ctx.service.open(1, {})).kind).toBe("opened");
  });

  it("answers HC-FILE-001 with the system code when the file cannot be read, and gives the lock back", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.fail("readFile", projectPath, sysError("EACCES", "EACCES: permission denied, open 'part.hcube'"));
    ctx.dialogs.openPicks.push(projectPath);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({
      kind: "error",
      error: { code: "HC-FILE-001", systemCode: "EACCES", systemText: "EACCES: permission denied, open 'part.hcube'", path: projectPath },
    });
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("answers HC-FILE-001 for a file that is not there", async () => {
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "ENOENT" } });
  });

  it("release forgets the token and removes the lock; releasing twice or an unknown token is harmless", async () => {
    const opened = await openProject(ctx);
    await ctx.service.release(1, opened.token);
    await ctx.service.release(1, opened.token);
    await ctx.service.release(1, "0".repeat(32));
    expect(ctx.service.tokenCount(1)).toBe(0);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    await expect(ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("X") })).rejects.toThrow("unknown");
  });

  it("reopens a held token without a dialog", async () => {
    const opened = await openProject(ctx);
    ctx.fs.put(projectPath, "CHANGED");
    const again = await ctx.service.open(1, { token: opened.token });
    expect(again.kind === "opened" && new TextDecoder().decode(again.bytes)).toBe("CHANGED");
    expect(again.kind === "opened" && again.token).toBe(opened.token);
    expect(ctx.dialogs.openCalls).toHaveLength(1);
  });

  it("a failed reopen keeps the token of a file that was opened before", async () => {
    const opened = await openProject(ctx);
    ctx.fs.fail("readFile", projectPath, sysError("EBUSY"), 1);
    expect((await ctx.service.open(1, { token: opened.token })).kind).toBe("error");
    expect(ctx.service.tokenCount(1)).toBe(1);
    expect(ctx.fs.files.has(lockPath)).toBe(true);
  });
});

describe("saving", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("saves to the opened file's path through a temporary file next to it, fsync before the rename", async () => {
    const opened = await openProject(ctx);
    ctx.fs.ops.length = 0;
    const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
    expect(result).toEqual({ kind: "saved", token: opened.token, displayName: "part.hcube", displayPath: projectPath, lock: "held" });
    expect(ctx.fs.text(projectPath)).toBe("NEW");
    expect(tempFiles(ctx.fs)).toEqual([]);
    expect(ctx.dialogs.saveCalls).toHaveLength(0);
    const ops = ctx.fs.ops.filter((o) => !o.startsWith("stat"));
    const temp = ops[0]?.slice("create ".length) ?? "";
    expect(temp.startsWith(join(dir, "~part.hcube."))).toBe(true);
    expect(temp.endsWith(".tmp")).toBe(true);
    expect(ops).toEqual([`create ${temp}`, `write ${temp}`, `sync ${temp}`, `close ${temp}`, `rename ${projectPath}`]);
  });

  it("asks the dialog for a document that was never saved and appends the extension", async () => {
    ctx.dialogs.savePicks.push(join(dir, "Neues Teil"));
    const result = await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("NEW"), suggestedName: "Neues Teil.hcube" });
    const target = join(dir, "Neues Teil.hcube");
    expect(result).toMatchObject({ kind: "saved", displayName: "Neues Teil.hcube", displayPath: target, lock: "held" });
    expect(ctx.fs.text(target)).toBe("NEW");
    expect(ctx.fs.files.has(lockPathFor(target))).toBe(true);
    expect(ctx.dialogs.saveCalls[0]?.defaultPath).toBe("Neues Teil.hcube");
  });

  it("an appended extension that hits an existing file shows the dialog again with that name, never replacing silently", async () => {
    const existing = join(dir, "teil.v2.hcube");
    ctx.fs.put(existing, "OTHER");
    ctx.dialogs.savePicks.push(join(dir, "teil.v2"), existing);
    const result = await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("NEW"), suggestedName: "teil.hcube" });
    expect(ctx.dialogs.saveCalls.map((c) => c.defaultPath)).toEqual(["teil.hcube", existing]);
    // The second answer carries the extension itself, so the system's overwrite question covered it.
    expect(result).toMatchObject({ kind: "saved", displayPath: existing });
    expect(ctx.fs.text(existing)).toBe("NEW");
  });

  it("cancelling the repeated dialog writes nothing and leaves the existing file alone", async () => {
    const existing = join(dir, "teil.v2.hcube");
    ctx.fs.put(existing, "OTHER");
    ctx.dialogs.savePicks.push(join(dir, "teil.v2"), null);
    expect(await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("NEW") })).toEqual({ kind: "cancelled" });
    expect(ctx.fs.text(existing)).toBe("OTHER");
    expect(ctx.service.tokenCount(1)).toBe(0);
    expect(ctx.fs.count("rename")).toBe(0);
  });

  it("an appended extension on a name that is free needs no second dialog", async () => {
    ctx.fs.put(join(dir, "teil.hcube"), "OTHER"); // a different file: only the appended name counts
    ctx.dialogs.savePicks.push(join(dir, "teil.v2"));
    const result = await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("NEW") });
    expect(result).toMatchObject({ kind: "saved", displayPath: join(dir, "teil.v2.hcube") });
    expect(ctx.dialogs.saveCalls).toHaveLength(1);
  });

  it("keeps a capital extension and uses the last folder as the dialog's start", async () => {
    await openProject(ctx);
    ctx.dialogs.savePicks.push(join(dir, "X.HCUBE"));
    const result = await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("N"), suggestedName: "Name.hcube" });
    expect(result).toMatchObject({ kind: "saved", displayName: "X.HCUBE" });
    expect(ctx.dialogs.saveCalls[0]?.defaultPath).toBe(join(dir, "Name.hcube"));
  });

  it("returns cancelled and writes nothing when the save dialog is cancelled", async () => {
    ctx.dialogs.savePicks.push(null);
    expect(await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("N") })).toEqual({ kind: "cancelled" });
    expect(ctx.fs.files.size).toBe(0);
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("Save as asks again, returns a new token and leaves the old one valid", async () => {
    const opened = await openProject(ctx);
    const other = join(dir, "copy.hcube");
    ctx.dialogs.savePicks.push(other);
    const result = await ctx.service.save(1, { token: opened.token, saveAs: true, bytes: bytesOf("COPY") });
    expect(result.kind === "saved" && result.token).not.toBe(opened.token);
    expect(ctx.fs.text(other)).toBe("COPY");
    expect(ctx.fs.text(projectPath)).toBe("OLD");
    expect(ctx.dialogs.saveCalls[0]?.defaultPath).toBe(projectPath);
    expect(ctx.service.tokenCount(1)).toBe(2);
    // Both locks exist; releasing the old token only removes the old lock.
    await ctx.service.release(1, opened.token);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.fs.files.has(lockPathFor(other))).toBe(true);
  });

  it("Save as onto the same file shares the lock until both tokens are released", async () => {
    const opened = await openProject(ctx);
    ctx.dialogs.savePicks.push(projectPath);
    const result = await ctx.service.save(1, { token: opened.token, saveAs: true, bytes: bytesOf("NEW") });
    if (result.kind !== "saved") throw new Error("expected saved");
    await ctx.service.release(1, opened.token);
    expect(ctx.fs.files.has(lockPath)).toBe(true);
    await ctx.service.release(1, result.token);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
  });

  it("throws for an unknown token before any dialog opens", async () => {
    await expect(ctx.service.save(1, { token: "f".repeat(32), saveAs: true, bytes: bytesOf("N") })).rejects.toThrow("unknown");
    expect(ctx.dialogs.saveCalls).toHaveLength(0);
  });

  it("refuses to save over a file with the read-only attribute: HC-FILE-011, nothing created", async () => {
    const opened = await openProject(ctx);
    ctx.fs.put(projectPath, "OLD", true);
    ctx.fs.ops.length = 0;
    const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-011", systemCode: "EACCES", path: projectPath } });
    expect((result.kind === "error" && result.error.systemText) || "").toContain("read-only");
    expect(ctx.fs.count("create")).toBe(0);
    expect(ctx.fs.text(projectPath)).toBe("OLD");
  });

  describe("failure paths: the temporary file is removed, the original is intact, the token stays usable", () => {
    const cases: Array<[string, string, string, string, FileError["code"]]> = [
      ["the drive is full while writing", "write", "ENOSPC", "ENOSPC: no space left on device", "HC-FILE-010"],
      ["the drive is full while flushing", "sync", "ENOSPC", "ENOSPC: no space left on device", "HC-FILE-010"],
      ["the quota is used up", "write", "EDQUOT", "EDQUOT: quota", "HC-FILE-010"],
      ["there is no permission to write", "write", "EACCES", "EACCES: permission denied", "HC-FILE-011"],
      ["the drive is read-only", "write", "EROFS", "EROFS: read-only file system", "HC-FILE-011"],
      ["the name is invalid on flushing", "sync", "EINVAL", "EINVAL: invalid argument", "HC-FILE-012"],
      ["the file is busy on flushing", "sync", "EBUSY", "EBUSY: resource busy", "HC-FILE-013"],
      ["something else breaks", "write", "EIO", "EIO: i/o error", "HC-FILE-014"],
    ];

    it.each(cases)("%s", async (_name, op, code, text, expected) => {
      const opened = await openProject(ctx);
      ctx.fs.fail(op, (p) => p.endsWith(".tmp"), sysError(code, text));
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toEqual({ kind: "error", error: { code: expected, systemCode: code, systemText: text, path: projectPath } });
      expect(tempFiles(ctx.fs)).toEqual([]);
      expect(ctx.fs.text(projectPath)).toBe("OLD");
      expect(ctx.service.tokenCount(1)).toBe(1);
      expect(ctx.fs.files.has(lockPath)).toBe(true);
    });

    it("a path that is too long for the temporary file: HC-FILE-012, nothing else is touched", async () => {
      const opened = await openProject(ctx);
      ctx.fs.fail("create", (p) => p.endsWith(".tmp"), sysError("ENAMETOOLONG", "ENAMETOOLONG: name too long"));
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-012", systemCode: "ENAMETOOLONG" } });
      // The temporary file never existed, so nothing of that name was removed.
      expect(ctx.fs.ops.some((o) => o.startsWith("unlink ") && o.endsWith(".tmp"))).toBe(false);
      expect(ctx.fs.text(projectPath)).toBe("OLD");
    });

    it("a temporary name that is taken (EEXIST) is not removed, because it is not ours", async () => {
      const opened = await openProject(ctx);
      ctx.fs.fail("create", (p) => p.endsWith(".tmp"), sysError("EEXIST"), 1);
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-014", systemCode: "EEXIST" } });
      expect(ctx.fs.ops.some((o) => o.startsWith("unlink ") && o.endsWith(".tmp"))).toBe(false);
    });

    it("the folder is gone: HC-FILE-012", async () => {
      const opened = await openProject(ctx);
      ctx.fs.fail("create", (p) => p.endsWith(".tmp"), sysError("ENOENT"));
      expect(await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") })).toMatchObject({
        kind: "error",
        error: { code: "HC-FILE-012", systemCode: "ENOENT" },
      });
    });

    it("a failed first save leaves no token and no lock behind", async () => {
      const target = join(dir, "first.hcube");
      ctx.dialogs.savePicks.push(target);
      ctx.fs.fail("write", (p) => p.endsWith(".tmp"), sysError("ENOSPC"));
      const result = await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-010", path: target } });
      expect(ctx.service.tokenCount(1)).toBe(0);
      expect(ctx.fs.files.size).toBe(0);
    });

    it("the page can save again after a failure", async () => {
      const opened = await openProject(ctx);
      ctx.fs.fail("write", (p) => p.endsWith(".tmp"), sysError("ENOSPC"), 1);
      expect((await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") })).kind).toBe("error");
      expect((await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") })).kind).toBe("saved");
      expect(ctx.fs.text(projectPath)).toBe("NEW");
    });
  });

  describe("the final rename", () => {
    it.each(["EBUSY", "EPERM"])("retries %s and succeeds once the other program lets go", async (code) => {
      const opened = await openProject(ctx);
      ctx.fs.fail("rename", projectPath, sysError(code), 3);
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result.kind).toBe("saved");
      expect(ctx.system.sleeps).toEqual([RENAME_RETRY_DELAY_MS, RENAME_RETRY_DELAY_MS, RENAME_RETRY_DELAY_MS]);
      expect(ctx.fs.count("rename")).toBe(4);
      expect(ctx.fs.text(projectPath)).toBe("NEW");
      expect(tempFiles(ctx.fs)).toEqual([]);
    });

    it("gives up after 5 retries of 100 ms (6 attempts): EBUSY is HC-FILE-013", async () => {
      expect(RENAME_RETRIES).toBe(5);
      expect(RENAME_RETRY_DELAY_MS).toBe(100);
      const opened = await openProject(ctx);
      ctx.fs.fail("rename", projectPath, sysError("EBUSY", "EBUSY: resource busy"));
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-013", systemCode: "EBUSY" } });
      expect(ctx.fs.count("rename")).toBe(6);
      expect(ctx.system.sleeps).toEqual([100, 100, 100, 100, 100]);
      expect(tempFiles(ctx.fs)).toEqual([]);
      expect(ctx.fs.text(projectPath)).toBe("OLD");
    });

    it.each([
      ["a missing permission, HC-FILE-011", false, "HC-FILE-011"],
      ["in use when another program has the file open, HC-FILE-013", true, "HC-FILE-013"],
    ])("gives up after the retries: EPERM is %s", async (_what, held, code) => {
      const opened = await openProject(ctx);
      if (held) ctx.fs.held.add(projectPath);
      ctx.fs.fail("rename", projectPath, sysError("EPERM", "EPERM: operation not permitted"));
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toMatchObject({ kind: "error", error: { code, systemCode: "EPERM", systemText: "EPERM: operation not permitted" } });
      expect(ctx.fs.count("rename")).toBe(6);
      expect(tempFiles(ctx.fs)).toEqual([]);
    });

    it("does not retry other errors", async () => {
      const opened = await openProject(ctx);
      ctx.fs.fail("rename", projectPath, sysError("EACCES"));
      const result = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
      expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-011" } });
      expect(ctx.fs.count("rename")).toBe(1);
      expect(ctx.system.sleeps).toEqual([]);
      expect(tempFiles(ctx.fs)).toEqual([]);
    });
  });

  it("classifies write errors", () => {
    expect(classifyWriteError(sysError("ENOSPC")).code).toBe("HC-FILE-010");
    expect(classifyWriteError(sysError("EACCES")).code).toBe("HC-FILE-011");
    expect(classifyWriteError(sysError("EPERM")).code).toBe("HC-FILE-011");
    expect(classifyWriteError(sysError("ENAMETOOLONG")).code).toBe("HC-FILE-012");
    expect(classifyWriteError(sysError("EINVAL")).code).toBe("HC-FILE-012");
    expect(classifyWriteError(sysError("EBUSY")).code).toBe("HC-FILE-013");
    expect(classifyWriteError(new Error("plain"))).toEqual({ code: "HC-FILE-014", systemCode: "", systemText: "plain" });
    expect(classifyWriteError("text")).toMatchObject({ code: "HC-FILE-014", systemText: "text" });
  });
});

describe("the lock file", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("creates a hidden lock next to the file with program, process, time and an owner mark, and no user or computer name", async () => {
    await openProject(ctx);
    const text = ctx.fs.text(lockPath) ?? "";
    expect(text).toBe(lockJsonV2({ user: "anna", host: "PC-ANNA", pid: 100, since: "2026-11-27T10:00:00.000Z" }));
    expect(JSON.parse(text)).toEqual({ v: 2, app: "HalfCube", pid: 100, since: "2026-11-27T10:00:00.000Z", owner: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    expect(text.toLowerCase()).not.toContain("anna");
    expect(text.toLowerCase()).not.toContain("pc-anna");
    expect(ctx.system.hidden).toEqual([lockPath]);
  });

  it("the owner mark depends on the secret key: another key gives another mark for the same user, computer, process and time", () => {
    const fields = { user: "anna", host: "PC-ANNA", pid: 100, since: "2026-11-27T10:00:00.000Z" };
    expect(lockJsonV2(fields)).not.toBe(lockJsonV2(fields, new Uint8Array(32).fill(8)));
    // And on the time: two locks of the same person cannot be linked.
    expect(JSON.parse(lockJsonV2(fields)).owner).not.toBe(JSON.parse(lockJsonV2({ ...fields, since: "2026-11-27T10:00:00.001Z" })).owner);
  });

  it("names the lock file after the project: ~$<file name>.lock", () => {
    expect(lockPathFor(join("a", "b", "Teil.hcube"))).toBe(join("a", "b", "~$Teil.hcube.lock"));
  });

  it("failing to hide the lock file is no error", async () => {
    ctx.system.hideFails = true;
    expect((await openProject(ctx)).lock).toBe("held");
  });

  it("a lock of someone else (format 2) is reported as someone else's with since when, without a name, and nothing is read or taken", async () => {
    ctx.fs.put(projectPath, "OLD");
    // Another user's lock: made with another key (another user data folder).
    const theirs = lockJsonV2({}, new Uint8Array(32).fill(9));
    ctx.fs.put(lockPath, theirs);
    ctx.dialogs.openPicks.push(projectPath);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({ kind: "locked", holder: { who: "other", user: null, host: null, since: "2026-11-26T08:00:00.000Z" } });
    expect(ctx.fs.ops).not.toContain(`readFile ${projectPath}`);
    expect(ctx.fs.text(lockPath)).toBe(theirs);
  });

  it("format 2: the same user on another computer (a roaming user data folder brings the key along) is someone else", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJsonV2({ user: "anna", host: "LAPTOP", pid: 555 }));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { who: "other" } });
  });

  it("format 2: an own lock whose process still runs is named as this user's other HalfCube", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJsonV2({ user: "anna", host: "pc-anna", pid: 555 }));
    ctx.system.running.add(555);
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { who: "self", user: null, host: null } });
  });

  it("format 2: an own stale lock (process gone) is taken over silently", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJsonV2({ user: "anna", host: "PC-ANNA", pid: 555 }));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "opened", lock: "held" });
    expect(JSON.parse(ctx.fs.text(lockPath) ?? "")).toMatchObject({ v: 2, pid: 100 });
  });

  it("format 2: a stale lock of another user on this computer is not taken over (their mark is not ours)", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJsonV2({ user: "bernd", host: "PC-ANNA", pid: 555 }));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { who: "other" } });
  });

  it("a lock of a later format is a lock all the same, of nobody it can name", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, JSON.stringify({ v: 3, app: "HalfCube", pid: 1, since: "2026-11-26T08:00:00.000Z" }));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { who: "unknown" } });
  });

  it("an older version's lock (format 1) is still read: reported with who and since when, and nothing is read or taken", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    ctx.dialogs.openPicks.push(projectPath);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({
      kind: "locked",
      displayName: "part.hcube",
      displayPath: projectPath,
      holder: { who: "named", user: "bernd", host: "PC-BERND", since: "2026-11-26T08:00:00.000Z" },
    });
    expect(ctx.fs.ops).not.toContain(`readFile ${projectPath}`); // only the lock file was read, not the project
    expect(ctx.fs.text(lockPath)).toBe(lockJson());
  });

  it("reads a lock file only up to its size limit: a planted huge lock is unreadable, never loaded whole (open and release)", async () => {
    const limits: Array<number | undefined> = [];
    const read = ctx.fs.readFile.bind(ctx.fs);
    vi.spyOn(ctx.fs, "readFile").mockImplementation(async (path: string, maxBytes?: number) => {
      if (path === lockPath) limits.push(maxBytes);
      return read(path, maxBytes);
    });
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, new Uint8Array(1024 * 1024).fill(0x20)); // 1 MiB of spaces on a shared folder
    ctx.dialogs.openPicks.push(projectPath);
    const locked = await ctx.service.open(1, {});
    expect(locked).toMatchObject({ kind: "locked", holder: { who: "unknown" } });
    if (locked.kind !== "locked") throw new Error("expected locked");
    // Taken over on the user's word, then released: the release reads the lock again before it removes it.
    const opened = await ctx.service.open(1, { token: locked.token, force: true });
    if (opened.kind !== "opened") throw new Error("expected opened");
    await ctx.service.release(1, opened.token);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(limits.length).toBeGreaterThanOrEqual(2);
    for (const limit of limits) {
      expect(limit).toBeDefined();
      expect(limit).toBeLessThanOrEqual(4097);
    }
  });

  it("a lock of the same user on another computer is foreign", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson({ user: "anna", host: "LAPTOP", pid: 100 }));
    ctx.dialogs.openPicks.push(projectPath);
    expect((await ctx.service.open(1, {})).kind).toBe("locked");
  });

  it("a lock of another user on this computer is foreign even when its process is gone", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson({ user: "bernd", host: "PC-ANNA", pid: 4242 }));
    ctx.dialogs.openPicks.push(projectPath);
    expect((await ctx.service.open(1, {})).kind).toBe("locked");
  });

  it("continues a locked answer with force: the lock is taken over, the file opens", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    ctx.dialogs.openPicks.push(projectPath);
    const locked = await ctx.service.open(1, {});
    if (locked.kind !== "locked") throw new Error("expected locked");
    const opened = await ctx.service.open(1, { token: locked.token, force: true });
    expect(opened).toMatchObject({ kind: "opened", token: locked.token, lock: "held" });
    expect(ctx.fs.text(lockPath)).toBe(lockJsonV2({ user: "anna", host: "PC-ANNA", pid: 100, since: "2026-11-27T10:00:00.000Z" }));
    expect(ctx.dialogs.openCalls).toHaveLength(1);
  });

  it("continuing without force asks again", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    ctx.dialogs.openPicks.push(projectPath);
    const locked = await ctx.service.open(1, {});
    if (locked.kind !== "locked") throw new Error("expected locked");
    expect((await ctx.service.open(1, { token: locked.token })).kind).toBe("locked");
  });

  it("\"Abbrechen\" after a locked answer: release forgets the token and leaves the other user's lock alone", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    ctx.dialogs.openPicks.push(projectPath);
    const locked = await ctx.service.open(1, {});
    if (locked.kind !== "locked") throw new Error("expected locked");
    await ctx.service.release(1, locked.token);
    expect(ctx.service.tokenCount(1)).toBe(0);
    expect(ctx.fs.text(lockPath)).toBe(lockJson());
  });

  it("takes an own stale lock of format 1 (same user and computer, process gone) over silently", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson({ user: "anna", host: "pc-anna", pid: 555 }));
    ctx.dialogs.openPicks.push(projectPath);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({ kind: "opened", lock: "held" });
    expect(JSON.parse(ctx.fs.text(lockPath) ?? "")).toMatchObject({ pid: 100 });
  });

  it("an own lock whose process still runs is foreign (another HalfCube is using the file)", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson({ user: "anna", host: "PC-ANNA", pid: 555 }));
    ctx.system.running.add(555);
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { who: "named", user: "anna", host: "PC-ANNA" } });
  });

  it.each([
    ["not JSON", "garbage {"],
    ["a JSON value that is no object", "42"],
    ["missing fields", JSON.stringify({ user: "x" })],
    ["a pid that is no integer", lockJson({ pid: 1.5 })],
    ["format 2 without a valid owner mark", JSON.stringify({ v: 2, app: "HalfCube", pid: 1, since: "x", owner: "short" })],
    ["oversized", "x".repeat(5000)],
  ])("a lock that cannot be read (%s) is foreign with unknown fields", async (_name, content) => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, content);
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { who: "unknown", user: null, host: null, since: null } });
  });

  it("a lock file that cannot be read at all (EACCES) is foreign with unknown fields", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    ctx.fs.fail("readFile", lockPath, sysError("EACCES"));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "locked", holder: { user: null, host: null, since: null } });
  });

  it("force takes over an unreadable lock", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, "garbage");
    ctx.dialogs.openPicks.push(projectPath);
    const locked = await ctx.service.open(1, {});
    if (locked.kind !== "locked") throw new Error("expected locked");
    expect((await ctx.service.open(1, { token: locked.token, force: true })).kind).toBe("opened");
    expect(JSON.parse(ctx.fs.text(lockPath) ?? "")).toMatchObject({ v: 2, pid: 100 });
  });

  it("a lock that vanishes between the check and the read is created afresh", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    // The other user's program removes its lock right when we look at it.
    const original = ctx.fs.readFile.bind(ctx.fs);
    ctx.fs.readFile = async (path) => {
      if (path !== lockPath) return original(path);
      ctx.fs.files.delete(lockPath);
      ctx.fs.readFile = original;
      throw sysError("ENOENT");
    };
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "opened", lock: "held" });
    expect(JSON.parse(ctx.fs.text(lockPath) ?? "")).toMatchObject({ v: 2, pid: 100 });
  });

  it("does not block opening when the lock cannot be created (read-only share): flag unavailable", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.fail("create", lockPath, sysError("EACCES", "EACCES: permission denied"));
    ctx.dialogs.openPicks.push(projectPath);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({ kind: "opened", lock: "unavailable" });
    expect(ctx.logs.some((l) => l.includes("EACCES"))).toBe(true);
    // Releasing then has no lock file to remove and no error.
    if (result.kind === "opened") await ctx.service.release(1, result.token);
  });

  it.each(["EROFS", "ENOSPC", "ENAMETOOLONG", "EPERM"])("creating the lock fails with %s: still opens", async (code) => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.fail("create", lockPath, sysError(code));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "opened", lock: "unavailable" });
  });

  it("a lock file that cannot be written is removed again and the file still opens", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.fail("write", lockPath, sysError("ENOSPC"));
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "opened", lock: "unavailable" });
    expect(ctx.fs.files.has(lockPath)).toBe(false);
  });

  it("an old lock that cannot be removed for the takeover leaves the lock unavailable but opens", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.put(lockPath, lockJson());
    ctx.fs.fail("unlink", lockPath, sysError("EPERM"));
    ctx.dialogs.openPicks.push(projectPath);
    const locked = await ctx.service.open(1, {});
    if (locked.kind !== "locked") throw new Error("expected locked");
    expect(await ctx.service.open(1, { token: locked.token, force: true })).toMatchObject({ kind: "opened", lock: "unavailable" });
  });

  it("removes the lock when the document is released, when the window goes, and when the program ends", async () => {
    const opened = await openProject(ctx);
    await ctx.service.release(1, opened.token);
    expect(ctx.fs.files.has(lockPath)).toBe(false);

    await openProject(ctx, 2);
    expect(ctx.fs.files.has(lockPath)).toBe(true);
    await ctx.service.releaseOwner(2);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.service.tokenCount(2)).toBe(0);

    await openProject(ctx, 3);
    ctx.fs.ops.length = 0;
    ctx.service.releaseAllSync();
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.fs.ops).toEqual([`readFileSync ${lockPath}`, `unlinkSync ${lockPath}`]);
    expect(ctx.service.tokenCount(3)).toBe(0);
  });

  it("removes a lock at program exit whose asynchronous removal has not finished yet (last window closed)", async () => {
    await openProject(ctx, 3);
    const letGo = ctx.fs.gate("unlink", lockPath);
    const releasing = ctx.service.releaseOwner(3);
    await vi.waitFor(() => expect(ctx.fs.waiting).toContain(`unlink ${lockPath}`)); // the window is gone, removal under way
    ctx.service.releaseAllSync(); // the program ends before the removal finished
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    letGo();
    await releasing;
    expect(ctx.fs.files.has(lockPath)).toBe(false);
  });

  it("does not remove a lock that someone else took over from us", async () => {
    const opened = await openProject(ctx);
    ctx.fs.put(lockPath, lockJson()); // another user forced it
    await ctx.service.release(1, opened.token);
    expect(ctx.fs.text(lockPath)).toBe(lockJson());

    ctx.fs.files.delete(lockPath);
    await openProject(ctx, 2);
    ctx.fs.put(lockPath, lockJson({ user: "carla" }));
    ctx.service.releaseAllSync();
    expect(ctx.fs.text(lockPath)).toBe(lockJson({ user: "carla" }));
  });

  it("two tokens of the same file share one lock, removed with the last release", async () => {
    const a = await openProject(ctx);
    ctx.dialogs.openPicks.push(projectPath);
    const b = await ctx.service.open(1, {});
    expect(b).toMatchObject({ kind: "opened", lock: "held" });
    await ctx.service.release(1, a.token);
    expect(ctx.fs.files.has(lockPath)).toBe(true);
    if (b.kind === "opened") await ctx.service.release(1, b.token);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
  });

  it("an acquire during the removal of the same lock waits for it and creates a fresh lock (table and disk agree)", async () => {
    const a = await openProject(ctx);
    const letGo = ctx.fs.gate("unlink", lockPath);
    const releasing = ctx.service.release(1, a.token);
    await vi.waitFor(() => expect(ctx.fs.waiting).toContain(`unlink ${lockPath}`)); // the removal is under way
    ctx.dialogs.openPicks.push(projectPath);
    const reopening = ctx.service.open(1, {});
    await new Promise((resolve) => setTimeout(resolve, 0)); // the open runs on until it needs the lock
    letGo();
    await releasing;
    const b = await reopening;
    expect(b).toMatchObject({ kind: "opened", lock: "held" });
    expect(ctx.fs.files.has(lockPath)).toBe(true); // the file is there because B holds it
    if (b.kind === "opened") await ctx.service.release(1, b.token);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
  });

  it("two releases of the last two holds, racing, remove the file once", async () => {
    const a = await openProject(ctx);
    ctx.dialogs.openPicks.push(projectPath);
    const b = await ctx.service.open(1, {});
    if (b.kind !== "opened") throw new Error("expected opened");
    await Promise.all([ctx.service.release(1, a.token), ctx.service.release(1, b.token)]);
    expect(ctx.fs.files.has(lockPath)).toBe(false);
    expect(ctx.fs.count("unlink")).toBe(1);
  });

  it("a failed save does not drop a lock that was held before", async () => {
    const opened = await openProject(ctx);
    ctx.fs.fail("write", (p) => p.endsWith(".tmp"), sysError("ENOSPC"));
    await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("N") });
    expect(ctx.fs.files.has(lockPath)).toBe(true);
  });

  it("saving to a target someone else has locked asks first and writes nothing; force continues", async () => {
    const target = join(dir, "shared.hcube");
    ctx.fs.put(target, "THEIRS");
    ctx.fs.put(lockPathFor(target), lockJson());
    ctx.dialogs.savePicks.push(target);
    const locked = await ctx.service.save(1, { token: null, saveAs: false, bytes: bytesOf("MINE") });
    expect(locked).toMatchObject({ kind: "locked", displayPath: target, holder: { user: "bernd" } });
    expect(ctx.fs.text(target)).toBe("THEIRS");
    if (locked.kind !== "locked") throw new Error("expected locked");
    const saved = await ctx.service.save(1, { token: locked.token, saveAs: false, bytes: bytesOf("MINE"), force: true });
    expect(saved).toMatchObject({ kind: "saved", token: locked.token, lock: "held" });
    expect(ctx.fs.text(target)).toBe("MINE");
    expect(JSON.parse(ctx.fs.text(lockPathFor(target)) ?? "")).toMatchObject({ v: 2, pid: 100 });
  });

  it("a lock that was unavailable at opening is tried again at the next save", async () => {
    ctx.fs.put(projectPath, "OLD");
    ctx.fs.fail("create", lockPath, sysError("EACCES"), 1);
    ctx.dialogs.openPicks.push(projectPath);
    const opened = await ctx.service.open(1, {});
    if (opened.kind !== "opened") throw new Error("expected opened");
    expect(opened.lock).toBe("unavailable");
    const saved = await ctx.service.save(1, { token: opened.token, saveAs: false, bytes: bytesOf("NEW") });
    expect(saved).toMatchObject({ kind: "saved", lock: "held" });
    expect(ctx.fs.files.has(lockPath)).toBe(true);
  });
});

describe("attach and pathOf (crash recovery binds the original file without reading it)", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it("binds a path like an open does, takes the lock, and does not read the file", async () => {
    ctx.fs.put(projectPath, "ORIGINAL");
    const result = await ctx.service.attach(1, { path: projectPath }, false);
    expect(result).toMatchObject({ kind: "opened", displayName: "part.hcube", lock: "held" });
    if (result.kind !== "opened") return;
    expect(result.bytes.byteLength).toBe(0);
    expect(ctx.fs.ops).not.toContain(`readFile ${projectPath}`);
    expect(ctx.fs.files.has(lockPath)).toBe(true);
    expect(ctx.service.pathOf(1, result.token)).toBe(projectPath);
    // The token is the same kind as one from open: save to it works.
    const saved = await ctx.service.save(1, { token: result.token, saveAs: false, bytes: bytesOf("NEW") });
    expect(saved).toMatchObject({ kind: "saved", token: result.token });
  });

  it("is not subject to the size limit (nothing is read)", async () => {
    ctx.fs.put(projectPath, new Uint8Array(MAX + 1));
    expect((await ctx.service.attach(1, { path: projectPath }, false)).kind).toBe("opened");
  });

  it("answers HC-FILE-001 with ENOENT for a file that is gone and keeps no token", async () => {
    const result = await ctx.service.attach(1, { path: projectPath }, false);
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "ENOENT" } });
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("a lock of someone else answers locked; the token continues with force", async () => {
    ctx.fs.put(projectPath, "ORIGINAL");
    ctx.fs.put(lockPath, lockJson());
    const locked = await ctx.service.attach(1, { path: projectPath }, false);
    expect(locked).toMatchObject({ kind: "locked", holder: { user: "bernd" } });
    if (locked.kind !== "locked") return;
    expect(ctx.service.pathOf(1, locked.token)).toBeUndefined(); // not bound yet
    expect(ctx.service.pathOf(1, locked.token, true)).toBe(projectPath);
    const forced = await ctx.service.attach(1, { token: locked.token }, true);
    expect(forced).toMatchObject({ kind: "opened", token: locked.token, lock: "held" });
    expect(ctx.service.pathOf(1, locked.token)).toBe(projectPath);
  });

  it("pathOf knows nothing of unknown tokens and tokens of other windows", async () => {
    ctx.fs.put(projectPath, "ORIGINAL");
    const result = await ctx.service.attach(1, { path: projectPath }, false);
    if (result.kind !== "opened") throw new Error("expected opened");
    expect(ctx.service.pathOf(1, "f".repeat(32))).toBeUndefined();
    expect(ctx.service.pathOf(2, result.token)).toBeUndefined();
    expect(ctx.service.pathOf(2, result.token, true)).toBeUndefined();
  });

  it("an attach token of an unknown window throws like open does", async () => {
    await expect(ctx.service.attach(1, { token: "f".repeat(32) }, false)).rejects.toThrow("unknown");
  });
});

describe("choosing a mesh file", () => {
  const mesh = join("downloads", "Bracket.STL");
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  const chosen = async (path: string) => {
    ctx.dialogs.meshPicks.push(path);
    return ctx.service.openMesh(1, {});
  };

  it("gives the bytes, the name and the format, and keeps nothing: no token, no lock file", async () => {
    ctx.fs.put(mesh, "solid");
    expect(await chosen(mesh)).toEqual({ kind: "opened", displayName: "Bracket.STL", format: "stl", bytes: bytesOf("solid") });
    expect(ctx.service.tokenCount(1)).toBe(0);
    expect([...ctx.fs.files.keys()]).toEqual([mesh]);
    ctx.fs.put("a.obj", "v 0 0 0");
    expect(await chosen("a.obj")).toMatchObject({ kind: "opened", format: "obj" });
  });

  it("a closed dialog is cancelled; nothing is read", async () => {
    ctx.dialogs.meshPicks.push(null);
    expect(await ctx.service.openMesh(1, {})).toEqual({ kind: "cancelled" });
    expect(ctx.fs.ops).toEqual([]);
  });

  it("the dialog starts in the folder of the last mesh file, before that in the one of the last project, and leaves the project's folder alone", async () => {
    await openProject(ctx);
    ctx.fs.put(mesh, "solid");
    await chosen(mesh);
    await chosen(mesh);
    expect(ctx.dialogs.meshCalls.map((c) => c.defaultDir)).toEqual([dir, "downloads"]);
    ctx.dialogs.openPicks.push(null);
    await ctx.service.open(1, {});
    expect(ctx.dialogs.openCalls.at(-1)?.defaultDir).toBe(dir);
  });

  it.each(["secret.txt", "id_rsa", "part.hcube", "mesh.stl.exe", "stl"])("a file with another extension is refused before it is touched: %s", async (path) => {
    ctx.fs.put(path, "x");
    const result = await chosen(path);
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-008", path } });
    expect(ctx.fs.ops).toEqual([]);
  });

  it("an error never tells the page where the file is, not in its path and not in the text of the system", async () => {
    const folder = join("home", "somebody", "private");
    const path = join(folder, "part.stl");
    ctx.fs.put(path, "solid");
    ctx.fs.fail("readFile", path, Object.assign(new Error(`EACCES: permission denied, open '${path}'`), { code: "EACCES" }));
    const refused = [await chosen(path), await chosen(join(folder, "gone.stl")), await chosen(join(folder, "letter.txt"))];
    ctx.fs.put(join(folder, "large.stl"), new Uint8Array(MAX_MESH + 1));
    refused.push(await chosen(join(folder, "large.stl")));
    expect(refused.map((r) => r.kind === "error" && r.error.path)).toEqual(["part.stl", "gone.stl", "letter.txt", "large.stl"]);
    expect(JSON.stringify(refused)).not.toContain("somebody");
    expect(refused[0]).toMatchObject({ error: { systemCode: "EACCES", systemText: "EACCES: permission denied, open 'part.stl'" } });
  });

  it("a file over the limit is refused by its size before it is read; exactly the limit is read", async () => {
    ctx.fs.put(mesh, new Uint8Array(MAX_MESH + 1));
    expect(await chosen(mesh)).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", size: MAX_MESH + 1, maxSize: MAX_MESH } });
    expect(ctx.fs.count("readFile")).toBe(0);
    ctx.fs.put(mesh, new Uint8Array(MAX_MESH));
    expect(await chosen(mesh)).toMatchObject({ kind: "opened" });
  });

  it("a file that grew after its size was looked at is cut off and refused", async () => {
    ctx.fs.put(mesh, new Uint8Array(MAX_MESH));
    const open = ctx.fs.gate("readFile", mesh);
    const result = chosen(mesh);
    await vi.waitFor(() => expect(ctx.fs.waiting).toEqual([`readFile ${mesh}`]));
    ctx.fs.put(mesh, new Uint8Array(5000));
    open();
    expect(await result).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", size: 5000 } });
  });

  it("a file that is gone, a folder and a file that cannot be read name the system's reason", async () => {
    expect(await chosen(mesh)).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "ENOENT" } });
    ctx.fs.put(mesh, "x");
    ctx.fs.fail("readFile", mesh, sysError("EACCES"), 1);
    expect(await chosen(mesh)).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "EACCES" } });
    ctx.fs.stat = async () => ({ size: 0, isFile: false, readOnly: false });
    expect(await chosen(mesh)).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "EISDIR" } });
  });
});

describe("choosing a file to import in the open dialog", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it.each(["Halter.step", "Halter.STP", "teil.iges", "teil.igs", "druck.3mf"])("reads %s without a token and without a lock file, and names it without its folder", async (name) => {
    const path = join("downloads", name);
    ctx.fs.put(path, "ISO-10303-21;");
    ctx.dialogs.openPicks.push(path);
    expect(await ctx.service.open(1, {})).toEqual({ kind: "imported", displayName: name, bytes: bytesOf("ISO-10303-21;") });
    expect(ctx.service.tokenCount(1)).toBe(0);
    expect([...ctx.fs.files.keys()]).toEqual([path]);
  });

  it.each(["Teil.stl", "Gitter.OBJ"])("reads %s as a file to import too", async (name) => {
    const path = join("downloads", name);
    ctx.fs.put(path, "solid x");
    ctx.dialogs.openPicks.push(path);
    expect(await ctx.service.open(1, {})).toMatchObject({ kind: "imported", displayName: name });
  });

  it("with importOnly the dialog is asked for import files only, and what is chosen is read as an import whatever its extension, never as a project", async () => {
    const path = join("downloads", "ohne-endung");
    ctx.fs.put(path, "ISO-10303-21;");
    ctx.dialogs.openPicks.push(path);
    expect(await ctx.service.open(1, { importOnly: true })).toEqual({ kind: "imported", displayName: "ohne-endung", bytes: bytesOf("ISO-10303-21;") });
    expect(ctx.dialogs.openCalls.at(-1)).toMatchObject({ importOnly: true });
    expect(ctx.service.tokenCount(1)).toBe(0);
    ctx.fs.put("p.hcube", "{}");
    ctx.dialogs.openPicks.push("p.hcube");
    expect(await ctx.service.open(1, { importOnly: true })).toMatchObject({ kind: "imported", displayName: "p.hcube" });
    expect(ctx.service.tokenCount(1)).toBe(0);
  });

  it("without importOnly the dialog is not told about it", async () => {
    ctx.fs.put("a.step", "x");
    ctx.dialogs.openPicks.push("a.step");
    await ctx.service.open(1, {});
    expect(ctx.dialogs.openCalls.at(-1)).not.toHaveProperty("importOnly");
  });

  it("with projectOnly the dialog offers project files only, one is read without a token or a lock, and another file typed in there is refused unread", async () => {
    ctx.fs.put(projectPath, "{}");
    ctx.dialogs.openPicks.push(projectPath);
    expect(await ctx.service.open(1, { projectOnly: true })).toEqual({ kind: "imported", displayName: "part.hcube", bytes: bytesOf("{}") });
    expect(ctx.dialogs.openCalls.at(-1)).toMatchObject({ projectOnly: true });
    expect(ctx.service.tokenCount(1)).toBe(0);
    expect([...ctx.fs.files.keys()]).toEqual([projectPath]);
    const other = join(dir, "Halter.step");
    ctx.fs.put(other, "ISO-10303-21;");
    ctx.dialogs.openPicks.push(other, null);
    ctx.fs.ops.length = 0;
    expect(await ctx.service.open(1, { projectOnly: true })).toEqual({ kind: "error", error: { code: "HC-FILE-003", systemCode: "", systemText: "", path: "Halter.step" } });
    expect(ctx.fs.ops).toEqual([]);
    expect(await ctx.service.open(1, { projectOnly: true })).toEqual({ kind: "cancelled" });
  });

  it("a file to import larger than allowed is refused before it is read, without its folder", async () => {
    const path = join("home", "somebody", "big.step");
    ctx.fs.put(path, new Uint8Array(MAX_MESH + 1));
    ctx.dialogs.openPicks.push(path);
    const result = await ctx.service.open(1, {});
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", path: "big.step" } });
    expect(JSON.stringify(result)).not.toContain("somebody");
  });
});
