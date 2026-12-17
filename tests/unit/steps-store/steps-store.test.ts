// The saved steps of documents on the user's computer (desktop/src/steps/steps-store.ts) against a real folder: what is written comes back
// unchanged, whatever is not exactly that is thrown away, and no failure of the disk reaches the program.
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StepsStore, type StepsFs, type StepsStoreOptions } from "../../../desktop/src/steps/steps-store.ts";

let root: string;
let folder: string;
let exe: string;
let logs: string[];

beforeEach(async () => {
  root = await fsp.mkdtemp(join(tmpdir(), "hc-steps-"));
  folder = join(root, "session", "saved-steps");
  exe = join(root, "engine", "engine.exe");
  await fsp.mkdir(join(root, "engine"));
  await fsp.writeFile(exe, "engine build 1");
  await fsp.writeFile(join(root, "engine", "kernel.dll"), "kernel");
  logs = [];
});
afterEach(() => fsp.rm(root, { recursive: true, force: true }));

const store = (o: Partial<StepsStoreOptions> = {}) => new StepsStore({ folder, log: (l) => logs.push(l), freeSpaceKept: 0, ...o });
const bytesOf = (text: string): ArrayBuffer => new Uint8Array(Buffer.from(text)).buffer;
const textOf = (b: ArrayBuffer | undefined) => (b ? Buffer.from(b).toString() : undefined);
const stepFiles = async () => (await fsp.readdir(folder)).filter((n) => n.endsWith(".steps"));
const onlyFile = async () => {
  const names = await stepFiles();
  expect(names).toHaveLength(1);
  return join(folder, names[0]!);
};
const failing = (patch: Partial<StepsFs>): StepsFs => ({ ...fsp, ...patch });
const diskFull = () => Promise.reject(Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }));

describe("saved steps: kept and given back", () => {
  it("gives back exactly what was saved, in another run of the program and more than once", async () => {
    expect(await store().save("doc-1", "normal", exe, bytesOf("steps of one"))).toBe(true);
    for (let run = 0; run < 2; run++) {
      const loaded = await store().load("doc-1", "normal", exe);
      expect(textOf(loaded?.bytes)).toBe("steps of one");
      await loaded!.done(true);
    }
    expect(logs).toEqual([]);
  });

  it("gives back a large file unchanged (it is sealed in pieces)", async () => {
    const large = new Uint8Array(20 * 1024 * 1024 + 7).map((_, i) => (i * 31) & 255);
    await store().save("doc-1", "normal", exe, large.buffer);
    const loaded = await store().load("doc-1", "normal", exe);
    expect(Buffer.compare(Buffer.from(loaded!.bytes), Buffer.from(large))).toBe(0);
  });

  it("has nothing for another document, another accuracy or before anything was saved", async () => {
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
    await store().save("doc-1", "normal", exe, bytesOf("a"));
    expect(await store().load("doc-2", "normal", exe)).toBeNull();
    expect(await store().load("doc-1", "fine", exe)).toBeNull();
    expect(await stepFiles()).toHaveLength(1);
  });

  it("replaces the file of a document and leaves no half-written one", async () => {
    const s = store();
    await Promise.all([s.save("doc-1", "normal", exe, bytesOf("old")), s.save("doc-1", "normal", exe, bytesOf("new"))]);
    expect(textOf((await s.load("doc-1", "normal", exe))?.bytes)).toBe("new");
    expect((await fsp.readdir(folder)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("shows neither the document nor the content in the folder", async () => {
    await store().save("secret-document", "normal", exe, bytesOf("secret-content"));
    for (const name of await fsp.readdir(folder)) {
      expect(name).not.toContain("secret");
      expect((await fsp.readFile(join(folder, name))).toString("latin1")).not.toContain("secret");
    }
  });
});

describe("saved steps: files that are not what was written", () => {
  const damages: [string, (b: Buffer) => Buffer][] = [
    ["empty", () => Buffer.alloc(0)],
    ["cut off in the header", (b) => b.subarray(0, 20)],
    ["cut off at the end", (b) => b.subarray(0, b.length - 1)],
    ["one bit changed in the content", (b) => (b.writeUInt8(b[b.length - 3]! ^ 1, b.length - 3), b)],
    ["one bit changed in the seal", (b) => (b.writeUInt8(b[25]! ^ 1, 25), b)],
    ["another program's file", () => Buffer.from("PK\u0003\u0004 some other file of the user, long enough to have a header")],
    ["longer", (b) => Buffer.concat([b, Buffer.from([0])])],
  ];
  it.each(damages)("%s: thrown away, and the next save works", async (_name, damage) => {
    await store().save("doc-1", "normal", exe, bytesOf("the steps of this document"));
    const file = await onlyFile();
    await fsp.writeFile(file, damage(await fsp.readFile(file)));
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
    expect(await stepFiles()).toEqual([]);
    expect((await fsp.readdir(folder)).filter((n) => n.endsWith(".open"))).toEqual([]);
    expect(await store().save("doc-1", "normal", exe, bytesOf("again"))).toBe(true);
    expect(textOf((await store().load("doc-1", "normal", exe))?.bytes)).toBe("again");
  });

  it("a file put under another document's name does not open", async () => {
    await store().save("doc-1", "normal", exe, bytesOf("one"));
    const one = await onlyFile();
    await store().save("doc-2", "normal", exe, bytesOf("two"));
    const two = join(folder, (await stepFiles()).find((n) => join(folder, n) !== one)!);
    await fsp.copyFile(one, two);
    expect(await store().load("doc-2", "normal", exe)).toBeNull();
  });

  it("a file of another engine build or another kernel library does not open", async () => {
    await store().save("doc-1", "normal", exe, bytesOf("one"));
    await fsp.writeFile(exe, "engine build 2");
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
    await store().save("doc-1", "normal", exe, bytesOf("two"));
    await fsp.writeFile(join(root, "engine", "kernel.dll"), "another kernel");
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
  });

  it("a lost or damaged key only means that everything is computed again", async () => {
    await store().save("doc-1", "normal", exe, bytesOf("one"));
    await fsp.writeFile(join(folder, "key"), "short");
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
    expect(await store().save("doc-1", "normal", exe, bytesOf("two"))).toBe(true);
    expect(textOf((await store().load("doc-1", "normal", exe))?.bytes)).toBe("two");
  });

  it("a folder in the place of a file is left alone", async () => {
    await store().save("doc-1", "normal", exe, bytesOf("one"));
    const file = await onlyFile();
    await fsp.unlink(file);
    await fsp.mkdir(file);
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
    expect(await store().save("doc-1", "normal", exe, bytesOf("two"))).toBe(false);
    expect((await fsp.readdir(folder)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("writes, reads and deletes nothing through a folder that is a link to somewhere else", async () => {
    const elsewhere = join(root, "elsewhere");
    await fsp.mkdir(elsewhere);
    await fsp.writeFile(join(elsewhere, "diary.steps"), "mine");
    await fsp.mkdir(join(root, "session"));
    await fsp.symlink(elsewhere, folder, "junction");
    const s = store({ folderLimit: 0 });
    expect(await s.save("doc-1", "normal", exe, bytesOf("one"))).toBe(false);
    expect(await s.load("doc-1", "normal", exe)).toBeNull();
    await s.tidy();
    expect(await fsp.readdir(elsewhere)).toEqual(["diary.steps"]);
  });
});

describe("saved steps: a file the engine cannot stand", () => {
  it("is out of the way while the engine reads it and deleted when the engine refused it or ended", async () => {
    await store().save("doc-1", "normal", exe, bytesOf("one"));
    const loaded = await store().load("doc-1", "normal", exe);
    // The program ends here (or the next window opens the same document): the file is not given out a second time.
    expect(await store().load("doc-1", "normal", exe)).toBeNull();
    await loaded!.done(false);
    expect(await fsp.readdir(folder)).toEqual(["key"]);
  });

  it("does not replace a newer file another window wrote meanwhile", async () => {
    await store().save("doc-1", "normal", exe, bytesOf("old"));
    const loaded = await store().load("doc-1", "normal", exe);
    await store().save("doc-1", "normal", exe, bytesOf("new"));
    await loaded!.done(true);
    expect(textOf((await store().load("doc-1", "normal", exe))?.bytes)).toBe("new");
    expect((await fsp.readdir(folder)).filter((n) => n.endsWith(".open"))).toHaveLength(1);
  });
});

describe("saved steps: room on the disk", () => {
  it("deletes the files unused for longest when the folder is over its limit", async () => {
    let now = Date.now() - 1_000_000;
    const s = store({ folderLimit: 2500, now: () => now });
    const kb = new Uint8Array(1000).buffer;
    for (const id of ["a", "b"]) {
      await s.save(id, "normal", exe, kb);
      const newest = (await Promise.all((await stepFiles()).map(async (n) => ({ n, t: (await fsp.lstat(join(folder, n))).mtimeMs })))).sort((x, y) => y.t - x.t)[0]!;
      await fsp.utimes(join(folder, newest.n), new Date(now), new Date(now));
      now += 1000;
    }
    // "a" is used again, so "b" is the one that goes.
    await (await s.load("a", "normal", exe))!.done(true);
    await s.save("c", "normal", exe, kb);
    expect(await s.load("b", "normal", exe)).toBeNull();
    expect(await s.load("a", "normal", exe)).not.toBeNull();
    expect(await s.load("c", "normal", exe)).not.toBeNull();
  });

  it("writes nothing when the disk is nearly full, and a disk that fills up meanwhile is harmless", async () => {
    expect(await store({ freeSpaceKept: Number.MAX_SAFE_INTEGER }).save("doc-1", "normal", exe, bytesOf("one"))).toBe(false);
    await store().save("doc-1", "normal", exe, bytesOf("one"));
    const full = failing({
      open: async (...args: Parameters<typeof fsp.open>) => {
        const file = await fsp.open(...args);
        file.writeFile = diskFull;
        return file;
      },
    });
    expect(await store({ fs: full }).save("doc-1", "normal", exe, bytesOf("two"))).toBe(false);
    expect((await fsp.readdir(folder)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect(textOf((await store().load("doc-1", "normal", exe))?.bytes)).toBe("one");
  });

  it("removes leftovers and files unused for months at the start, and leaves the fresh ones", async () => {
    const s = store();
    await s.save("doc-1", "normal", exe, bytesOf("one"));
    const old = new Date(Date.now() - 100 * 24 * 3600 * 1000);
    for (const name of ["x.steps", "x.steps.ab.tmp", "x.steps.ab.open"]) {
      await fsp.writeFile(join(folder, name), "x");
      await fsp.utimes(join(folder, name), old, old);
    }
    await fsp.writeFile(join(folder, "y.steps.cd.tmp"), "another window writes it now");
    await s.tidy();
    expect((await fsp.readdir(folder)).length).toBe(3);
    expect(textOf((await s.load("doc-1", "normal", exe))?.bytes)).toBe("one");
  });
});

describe("saved steps: emptying", () => {
  it("deletes every file and the key, says how many documents went, and works on afterwards", async () => {
    const s = store();
    await s.save("a", "normal", exe, bytesOf("a"));
    await s.save("b", "normal", exe, bytesOf("b"));
    expect((await s.size()).files).toBe(2);
    expect(await s.clear()).toBe(2);
    expect(await fsp.readdir(folder)).toEqual([]);
    expect(await s.size()).toEqual({ files: 0, bytes: 0 });
    expect(await s.save("a", "normal", exe, bytesOf("a2"))).toBe(true);
    expect(textOf((await s.load("a", "normal", exe))?.bytes)).toBe("a2");
  });

  it("what was on its way before is not written after it", async () => {
    const s = store();
    const late = s.save("a", "normal", exe, bytesOf("a"));
    const cleared = s.clear();
    expect(await late).toBe(false);
    await cleared;
    expect((await s.size()).files).toBe(0);
  });

  it("says so when a file cannot be deleted", async () => {
    await store().save("a", "normal", exe, bytesOf("a"));
    const stuck = failing({ unlink: () => Promise.reject(Object.assign(new Error("EBUSY"), { code: "EBUSY" })) });
    await expect(store({ fs: stuck }).clear()).rejects.toThrow("EBUSY");
  });
});
