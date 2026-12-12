// The owner mark of the lock files and its secret key (desktop/src/files/lock-owner.ts), the key on the real disk.
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isOwnerMark, loadOrCreateLockKey, ownerMark, sameMark } from "../../../desktop/src/files/lock-owner.ts";

const fields = { user: "anna", host: "PC-ANNA", pid: 100, since: "2026-11-27T10:00:00.000Z" };
const key = new Uint8Array(32).fill(1);

describe("owner mark", () => {
  it("is 43 characters of base64url, the same for the same input, and names nobody", () => {
    const mark = ownerMark(key, fields);
    expect(isOwnerMark(mark)).toBe(true);
    expect(ownerMark(key, fields)).toBe(mark);
    expect(mark.toLowerCase()).not.toContain("anna");
  });

  it("compares the computer name without case, the user name with it", () => {
    expect(ownerMark(key, { ...fields, host: "pc-anna" })).toBe(ownerMark(key, fields));
    expect(ownerMark(key, { ...fields, user: "Anna" })).not.toBe(ownerMark(key, fields));
  });

  it("changes with every field and with the key", () => {
    const base = ownerMark(key, fields);
    for (const changed of [{ user: "bernd" }, { host: "LAPTOP" }, { pid: 101 }, { since: "2026-11-27T10:00:00.001Z" }]) {
      expect(ownerMark(key, { ...fields, ...changed })).not.toBe(base);
    }
    expect(ownerMark(new Uint8Array(32).fill(2), fields)).not.toBe(base);
  });

  it("cannot be confused by moving text between fields", () => {
    expect(ownerMark(key, { ...fields, user: "ann", host: "aPC-ANNA" })).not.toBe(ownerMark(key, { ...fields, user: "anna", host: "PC-ANNA" }));
  });

  it("sameMark and isOwnerMark", () => {
    const mark = ownerMark(key, fields);
    expect(sameMark(mark, mark)).toBe(true);
    expect(sameMark(mark, ownerMark(key, { ...fields, pid: 1 }))).toBe(false);
    expect(sameMark(mark, mark.slice(1))).toBe(false);
    for (const bad of ["", "short", `${mark}x`, mark.replace(/./, "+"), 42, null]) expect(isOwnerMark(bad)).toBe(false);
  });
});

describe("the lock key on the disk", () => {
  let folder = "";
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "hc-lockkey-"));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("is created once (also in a missing folder) and read again the next time", async () => {
    const path = join(folder, "data", "lock-key");
    const first = loadOrCreateLockKey(path);
    expect(first.problem).toBeNull();
    expect(first.key).toHaveLength(32);
    expect((await readFile(path, "utf8")).trim()).toMatch(/^[0-9a-f]{64}$/);
    const again = loadOrCreateLockKey(path);
    expect(again.problem).toBeNull();
    expect(Buffer.from(again.key).equals(Buffer.from(first.key))).toBe(true);
    // Readable for its owner only where the system has modes (Windows keeps the folder's rights: the user's own profile).
    const others = process.platform === "win32" ? 0 : (await stat(path)).mode & 0o077;
    expect(others).toBe(0);
  });

  it("an empty or damaged key file is replaced by a new key, which the next run reads again", async () => {
    for (const damaged of ["", "\n", "not a key", "ab".repeat(31)]) {
      const path = join(folder, "lock-key");
      await writeFile(path, damaged);
      const result = loadOrCreateLockKey(path);
      expect(result.key).toHaveLength(32);
      expect({ damaged, problem: result.problem }).toEqual({ damaged, problem: expect.stringContaining("ersetzt") });
      const stored = (await readFile(path, "utf8")).trim();
      expect(stored).toMatch(/^[0-9a-f]{64}$/);
      expect(stored).toBe(Buffer.from(result.key).toString("hex"));
      // The next run gets the same key, without a problem: its own old locks are recognised again.
      const again = loadOrCreateLockKey(path);
      expect(again.problem).toBeNull();
      expect(Buffer.from(again.key).equals(Buffer.from(result.key))).toBe(true);
      await rm(path);
    }
  });

  it("is written through a temporary file: nothing is left next to it, and a good key file is never rewritten", async () => {
    const path = join(folder, "lock-key");
    loadOrCreateLockKey(path);
    await writeFile(path, "garbage");
    loadOrCreateLockKey(path);
    expect(await readdir(folder)).toEqual(["lock-key"]);
    const before = await stat(path);
    const text = await readFile(path, "utf8");
    loadOrCreateLockKey(path);
    expect(await readFile(path, "utf8")).toBe(text);
    expect((await stat(path)).mtimeMs).toBe(before.mtimeMs);
  });

  it("a key file that cannot be read (a folder in its place) gives a key for this run, with a reason", async () => {
    const path = join(folder, "lock-key");
    await mkdir(path);
    const result = loadOrCreateLockKey(path);
    expect(result.key).toHaveLength(32);
    expect(result.problem).toContain("nicht lesbar");
  });
});
