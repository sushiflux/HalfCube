// The cache folder of "3D drucken": the file name made from the document name, and the clean-up that only ever deletes plain files directly
// inside the folder (never a sub-folder, a link, or anything outside). The file system is a fake.
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { CACHE_MAX_AGE_MS, isPrintFileName, printFileName, removeAllFiles, removeOldFiles, type CacheEntryInfo, type CacheFsPort } from "../../../desktop/src/print/print-cache.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-14T10:00:00Z");
const join = posix.join;

class FakeCacheFs implements CacheFsPort {
  readonly entries = new Map<string, CacheEntryInfo>();
  readonly unlinked: string[] = [];
  readonly refuse = new Set<string>();

  file(path: string, ageDays: number): this {
    this.entries.set(path, { isFile: true, isSymbolicLink: false, isDirectory: false, mtimeMs: NOW - ageDays * DAY });
    return this;
  }
  folder(path: string, link = false): this {
    this.entries.set(path, { isFile: false, isSymbolicLink: link, isDirectory: !link, mtimeMs: 0 });
    return this;
  }
  link(path: string, ageDays: number): this {
    this.entries.set(path, { isFile: false, isSymbolicLink: true, isDirectory: false, mtimeMs: NOW - ageDays * DAY });
    return this;
  }
  async mkdirp(): Promise<void> {}
  async readdir(path: string): Promise<string[]> {
    if (!this.entries.has(path)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    const prefix = `${path}/`;
    return [...this.entries.keys()].filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/")).map((p) => p.slice(prefix.length));
  }
  async lstat(path: string): Promise<CacheEntryInfo> {
    const e = this.entries.get(path);
    if (!e) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return e;
  }
  async unlink(path: string): Promise<void> {
    if (this.refuse.has(path)) throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
    this.unlinked.push(path);
    this.entries.delete(path);
  }
}

const CACHE = "/data/HalfCube/print-cache";

describe("the file name of a document's 3MF", () => {
  it("is the document name with .3mf, without the project extension", () => {
    expect(printFileName("Halter")).toBe("Halter.3mf");
    expect(printFileName("Halter.hcube")).toBe("Halter.3mf");
    expect(printFileName("Gehäuse  Deckel v2")).toBe("Gehäuse Deckel v2.3mf");
  });

  it("drops folder parts, characters Windows refuses, control and direction characters", () => {
    expect(printFileName("..\\..\\Windows\\evil")).toBe("_.._Windows_evil.3mf");
    expect(printFileName("a/b:c*d?e\"f<g>h|i")).toBe("a_b_c_d_e_f_g_h_i.3mf");
    expect(printFileName("Teil\u0000\u001f‮gpj.exe")).toBe("Teil___gpj.exe.3mf");
  });

  it("never starts with a dot or a dash, never ends with a dot or a blank, and is never a device name", () => {
    expect(printFileName("-rf")).toBe("rf.3mf");
    expect(printFileName(".hidden")).toBe("hidden.3mf");
    expect(printFileName("Teil. . ")).toBe("Teil.3mf");
    expect(printFileName("CON")).toBe("CON_.3mf");
    expect(printFileName("lpt1")).toBe("lpt1_.3mf");
    // Windows reads the part before the first dot (without blanks at its end) as the device, whatever follows.
    expect(printFileName("nul.backup")).toBe("nul_.backup.3mf");
    expect(printFileName("CON .txt")).toBe("CON _.txt.3mf");
    expect(printFileName("com1.x.y")).toBe("com1_.x.y.3mf");
  });

  it("falls back to the product name and keeps long names short", () => {
    expect(printFileName("")).toBe("HalfCube.3mf");
    expect(printFileName("   ")).toBe("HalfCube.3mf");
    expect(printFileName("\u0001\u0002")).toBe("HalfCube.3mf");
    expect(printFileName("x".repeat(500))).toBe(`${"x".repeat(100)}.3mf`);
  });

  it("every made name passes the check of a name the page may ask to show; paths and other names do not", () => {
    for (const name of ["Halter", "..\\x", "CON", "-rf", "‮", "x".repeat(300)]) expect(isPrintFileName(printFileName(name))).toBe(true);
    for (const bad of ["../secret.3mf", "a\\b.3mf", "C:x.3mf", ".3mf", "-x.3mf", "x.txt", "x‮.3mf", 42, null]) expect(isPrintFileName(bad)).toBe(false);
  });
});

describe("cleaning up at the start", () => {
  it("deletes only files older than 30 days directly in the folder", async () => {
    const fs = new FakeCacheFs().folder(CACHE).file(`${CACHE}/alt.3mf`, 31).file(`${CACHE}/neu.3mf`, 2).file(`${CACHE}/grenze.3mf`, 30);
    expect(await removeOldFiles(fs, CACHE, NOW, join)).toBe(1);
    expect(fs.unlinked).toEqual([`${CACHE}/alt.3mf`]);
    expect(CACHE_MAX_AGE_MS).toBe(30 * DAY);
  });

  it("never enters a sub-folder, never deletes a link, and never touches anything outside the folder", async () => {
    const fs = new FakeCacheFs()
      .folder(CACHE)
      .folder(`${CACHE}/sub`)
      .file(`${CACHE}/sub/alt.3mf`, 90)
      .link(`${CACHE}/link.3mf`, 90)
      .file("/data/HalfCube/settings.json", 90)
      .file("/data/HalfCube/print-cache-other/alt.3mf", 90);
    expect(await removeOldFiles(fs, CACHE, NOW, join)).toBe(0);
    expect(fs.unlinked).toEqual([]);
  });

  it("does nothing when the folder is a link or junction to somewhere else, or missing", async () => {
    const linked = new FakeCacheFs().folder(CACHE, true).file(`${CACHE}/alt.3mf`, 90);
    expect(await removeOldFiles(linked, CACHE, NOW, join)).toBe(0);
    expect(linked.unlinked).toEqual([]);
    expect(await removeOldFiles(new FakeCacheFs(), CACHE, NOW, join)).toBe(0);
  });

  it("leaves a file that is in use and goes on with the others", async () => {
    const fs = new FakeCacheFs().folder(CACHE).file(`${CACHE}/a.3mf`, 40).file(`${CACHE}/b.3mf`, 40);
    fs.refuse.add(`${CACHE}/a.3mf`);
    expect(await removeOldFiles(fs, CACHE, NOW, join)).toBe(1);
    expect(fs.unlinked).toEqual([`${CACHE}/b.3mf`]);
  });
});

describe("Leeren", () => {
  it("deletes every plain file of the folder, whatever its age, and nothing else", async () => {
    const fs = new FakeCacheFs().folder(CACHE).file(`${CACHE}/a.3mf`, 0).file(`${CACHE}/b.3mf`, 5).folder(`${CACHE}/sub`).link(`${CACHE}/l.3mf`, 0);
    expect(await removeAllFiles(fs, CACHE, join)).toEqual({ removed: 2, failure: null });
    expect(fs.unlinked.sort()).toEqual([`${CACHE}/a.3mf`, `${CACHE}/b.3mf`]);
  });

  it("tries all files and answers the first failure with how many went", async () => {
    const fs = new FakeCacheFs().folder(CACHE).file(`${CACHE}/a.3mf`, 0).file(`${CACHE}/b.3mf`, 0);
    fs.refuse.add(`${CACHE}/a.3mf`);
    const answer = await removeAllFiles(fs, CACHE, join);
    expect(answer.removed).toBe(1);
    expect((answer.failure as { code?: string }).code).toBe("EBUSY");
  });
});
