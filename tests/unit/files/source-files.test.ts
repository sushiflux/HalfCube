// What a window may ask about the files of linked parts (desktop/src/files/source-files.ts, source-memory.ts): what is touched without a click, what a click allows, what
// this computer remembers, and that no path gets to the page, into the log or into a project.
import { describe, expect, it } from "vitest";
import type { SourceLink, SourceLook } from "../../../app/src/files/source-types.ts";
import { DRIVES_KEPT_MS, DRIVES_RETRY_MS } from "../../../desktop/src/files/source-files.ts";
import { MAX_REMEMBERED, SourceMemory } from "../../../desktop/src/files/source-memory.ts";
import { sysError } from "./helpers.ts";
import { computer, DIGEST, MEMORY_FILE, OTHER_DIGEST } from "./source-helpers.ts";

const PROJECT = "C:\\Work\\Regal\\Regal.hcube";
const BEIN = "C:\\Work\\Teile\\Bein.hcube";
const link: SourceLink = { document: "doc-bein", file: "Bein.hcube", folder: "../Teile" };

type Ctx = ReturnType<typeof computer>;
const look = async (ctx: Ctx, asked: boolean, l: SourceLink = link, project: string | null = PROJECT): Promise<SourceLook> => {
  if (asked) ctx.click();
  return (await ctx.files.look(1, project, { links: [l], asked }))[0]!;
};

/** No answer, no line of the log and no written project names a place. */
const PLACES = /[A-Za-z]:\\|\\\\|\bWork\b|\bUsers\b|anna/i;

describe("without a click", () => {
  it("nothing is touched for a place that only the project names, whatever it says", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    const links: SourceLink[] = [link, { ...link, folder: "//evil/share" }, { ...link, folder: "../../.." }, { ...link, file: "C:Bein.hcube" }, { ...link, file: "NUL.hcube" }, { document: "doc-bein", file: "Bein.hcube" }];
    for (const project of [PROJECT, null, "\\\\nas\\cad\\Regal\\Regal.hcube"]) {
      expect(await ctx.files.look(1, project, { links, asked: false })).toEqual(links.map(() => ({ state: "notLooked", why: "unconfirmed" })));
    }
    expect(ctx.disk.touched).toEqual([]);
  });

  it("a file chosen on this computer is looked at: first size and time, then its start", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "old", 5);
    await ctx.choose(BEIN);
    expect(await look(ctx, false)).toEqual({ state: "unchanged", digest: DIGEST, source: expect.stringMatching(/^[0-9a-f]{32}$/) as string, size: 3, modifiedAt: 5, place: "remembered" });
    expect(ctx.disk.touched.some((t) => t.startsWith("open"))).toBe(false);
    ctx.disk.put(BEIN, "newer", 6);
    const changed = await look(ctx, false);
    expect(changed).toMatchObject({ state: "head", size: 5, modifiedAt: 6, place: "remembered" });
    // The page read the manifest: from now on this state is the remembered one.
    await ctx.files.remember(1, { source: (changed as { source: string }).source, document: "doc-bein", digest: OTHER_DIGEST });
    expect(await look(ctx, false)).toMatchObject({ state: "unchanged", digest: OTHER_DIGEST });
  });

  it("a file written while it was chosen and read counts as changed", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "old", 5);
    const seen = (await ctx.files.choose(BEIN))!;
    ctx.disk.put(BEIN, "new", 6);
    await ctx.files.remember(1, { source: ctx.files.chosen(1, seen), document: "doc-bein", digest: DIGEST });
    expect((await look(ctx, false)).state).toBe("head");
  });

  it.each([
    ["a share", "\\\\nas\\cad\\Teile\\Bein.hcube", "network"],
    ["a letter that stands for a server", "Z:\\Teile\\Bein.hcube", "network"],
    ["a drive of another kind", "Y:\\Teile\\Bein.hcube", "drive"],
    ["the folder of a cloud service", "C:\\Users\\anna\\OneDrive\\Teile\\Bein.hcube", "cloud"],
  ])("never goes to %s by itself, also when the user chose the file there; a click does", async (_what, path, why) => {
    const ctx = computer();
    ctx.disk.put(path, "x");
    await ctx.choose(path);
    const l = { document: "doc-bein", file: "Bein.hcube" };
    expect(await look(ctx, false, l)).toEqual({ state: "notLooked", why });
    expect(ctx.disk.touched).toEqual([]);
    expect(await look(ctx, true, l)).toMatchObject({ state: "unchanged", place: "remembered" });
  });

  it("does not go anywhere when the system does not say what the drives are, nor to a letter without a drive", async () => {
    for (const drives of [null, { drives: new Map(), cloudFolders: [] }]) {
      const ctx = computer({ drives });
      ctx.disk.put(BEIN, "x");
      await ctx.choose(BEIN);
      expect(await look(ctx, false)).toEqual({ state: "notLooked", why: "drive" });
      expect(ctx.disk.touched).toEqual([]);
    }
  });

  it("asks the system about the drives now and then, not for every file", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    await ctx.choose(BEIN);
    const later = (ms: number) => (ctx.system.clock = new Date(ctx.system.clock.getTime() + ms));
    for (let i = 0; i < 5; i++) await look(ctx, false);
    expect(ctx.facts.asked).toBe(1);
    later(DRIVES_KEPT_MS + 1);
    ctx.facts.now = { drives: new Map([["C", "network"]]), cloudFolders: [] };
    expect(await look(ctx, false)).toEqual({ state: "notLooked", why: "network" });
    // A letter that is not there now is asked about sooner.
    ctx.facts.now = { drives: new Map(), cloudFolders: [] };
    later(DRIVES_KEPT_MS + 1);
    expect(await look(ctx, false)).toEqual({ state: "notLooked", why: "drive" });
    ctx.facts.now = { drives: new Map([["C", "own"]]), cloudFolders: [] };
    later(DRIVES_RETRY_MS + 1);
    expect((await look(ctx, false)).state).toBe("unchanged");
  });

  it("does not follow a link, neither one the user chose the file through nor one that came later", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    await ctx.choose(BEIN);
    ctx.disk.link("C:\\Work\\Teile");
    expect(await look(ctx, false)).toEqual({ state: "notLooked", why: "link" });
    // It was a folder when the user chose the file, so a click does not go through either.
    expect(await look(ctx, true)).toEqual({ state: "refused", why: "link" });
    await ctx.choose(BEIN);
    expect(await look(ctx, false)).toEqual({ state: "notLooked", why: "link" });
    expect(ctx.disk.touched).toEqual([]);
    expect(await look(ctx, true)).toMatchObject({ state: "unchanged" });
  });

  it("does not tell about the old file when the project was copied together with its files", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    ctx.disk.put("D:\\Kopie\\Teile\\Bein.hcube", "copy");
    await ctx.choose(BEIN);
    const copy = "D:\\Kopie\\Regal\\Regal.hcube";
    expect(await look(ctx, false, link, copy)).toEqual({ state: "notLooked", why: "unconfirmed" });
    expect(ctx.disk.touched).toEqual([]);
    // One click takes the file next to the copy.
    const near = await look(ctx, true, link, copy);
    expect(near).toMatchObject({ state: "head", place: "near" });
    expect(ctx.disk.files.every((t) => t.includes("D:\\Kopie"))).toBe(true);
    await ctx.files.remember(1, { source: (near as { source: string }).source, document: "doc-bein", digest: DIGEST });
    expect(await look(ctx, false, link, copy)).toMatchObject({ state: "unchanged", size: 4 });
    expect(await look(ctx, false)).toMatchObject({ state: "unchanged", size: 1 });
  });
});

describe("after a click", () => {
  it("looks at the place the project names, all parts with one click, and one file once", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "bein");
    ctx.disk.put("C:\\Work\\Regal\\Brett.hcube", "brett");
    ctx.click();
    const answers = await ctx.files.look(1, PROJECT, { links: [link, { document: "doc-brett", file: "Brett.hcube" }, link], asked: true });
    expect(answers).toMatchObject([{ state: "head", place: "near" }, { state: "head", place: "near" }, { state: "head", place: "near" }]);
    expect(ctx.disk.touched.filter((t) => t === `open ${BEIN}`)).toHaveLength(1);
  });

  it("refuses every name that leads elsewhere, and a link on the way, without touching what is behind", async () => {
    const ctx = computer();
    const bad: SourceLink[] = [{ ...link, folder: "../../.." }, { ...link, folder: "//evil/share" }, { ...link, folder: "C:" }, { ...link, file: "\\\\evil\\share\\Bein.hcube" }, { ...link, file: "NUL.hcube" }, { ...link, file: "a.hcube:s" }, { ...link, file: "a.exe" }];
    ctx.click();
    expect(await ctx.files.look(1, PROJECT, { links: bad, asked: true })).toEqual(bad.map(() => ({ state: "refused", why: "name" })));
    expect(ctx.disk.touched).toEqual([]);
    ctx.disk.put(BEIN, "x");
    ctx.disk.link("C:\\Work\\Teile");
    expect(await look(ctx, true)).toEqual({ state: "refused", why: "link" });
    expect(ctx.disk.touched.at(-1)).toBe("lstat C:\\Work\\Teile");
  });

  it("finds a file at another place this computer knows when it is gone from the one the project names", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    await ctx.choose(BEIN);
    ctx.disk.put("D:\\Neu\\Regal.hcube", "x");
    expect(await look(ctx, true, { ...link, folder: "Sub" }, "D:\\Neu\\Regal.hcube")).toMatchObject({ state: "unchanged", place: "remembered" });
    ctx.disk.remove(BEIN);
    expect(await look(ctx, true)).toEqual({ state: "missing" });
  });

  it("knows no place for a project that was never saved, unless the file was chosen here", async () => {
    const ctx = computer();
    expect(await look(ctx, true, link, null)).toEqual({ state: "notLooked", why: "nowhere" });
    ctx.disk.put(BEIN, "x");
    await ctx.choose(BEIN);
    expect(await look(ctx, false, link, null)).toMatchObject({ state: "unchanged" });
  });

  it("reads the whole file by its key, and tells what is wrong without naming it", async () => {
    const ctx = computer({ maxFileBytes: 10 });
    ctx.disk.put(BEIN, "whole", 9);
    const source = await ctx.choose(BEIN);
    const read = await ctx.files.read(1, source);
    expect(read).toMatchObject({ kind: "read", displayName: "Bein.hcube" });
    expect(read.kind === "read" && new TextDecoder().decode(read.bytes)).toBe("whole");
    ctx.disk.put(BEIN, "far too large");
    ctx.click();
    const large = await ctx.files.read(1, source);
    expect(large).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", size: 13, maxSize: 10, path: "" } });
    ctx.disk.remove(BEIN);
    ctx.click();
    const gone = await ctx.files.read(1, source);
    expect(gone).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "ENOENT", path: "" } });
    expect(JSON.stringify([large, gone])).not.toMatch(PLACES);
  });

  it("keeps keys apart per window and forgets them with it", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    const source = await ctx.choose(BEIN);
    await expect(ctx.files.read(2, source)).rejects.toThrow("unknown in this window");
    ctx.files.releaseOwner(1);
    await expect(ctx.files.read(1, source)).rejects.toThrow("unknown in this window");
    await expect(ctx.files.remember(1, { source, document: "d", digest: DIGEST })).rejects.toThrow("unknown in this window");
  });
});

describe("what the project says about the folder", () => {
  it("comes from the remembered place, also after 'save as' in another folder, and touches nothing", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    const source = await ctx.choose(BEIN);
    const ask = (project: string | null, from: string | null, l: SourceLink = link) => ctx.files.folders(1, project, from, [l]);
    expect(await ctx.files.folders(1, PROJECT, PROJECT, [{ source }, link])).toEqual([{ kind: "folder", folder: "../Teile" }, { kind: "folder", folder: "../Teile" }]);
    expect(await ask("C:\\Work\\Regal.hcube", PROJECT)).toEqual([{ kind: "folder", folder: "Teile" }]);
    expect(await ask("C:\\Work\\Teile\\Regal.hcube", PROJECT)).toEqual([{ kind: "same" }]);
    expect(await ask("D:\\Regal.hcube", PROJECT)).toEqual([{ kind: "nameOnly", why: "elsewhere" }]);
    expect(await ask(null, null)).toEqual([{ kind: "nameOnly", why: "unsaved" }]);
    // Never saved before: the place where the user chose the file.
    expect(await ask(PROJECT, null, { document: "doc-bein", file: "Bein.hcube" })).toEqual([{ kind: "folder", folder: "../Teile" }]);
    expect(ctx.disk.touched).toEqual([]);
  });

  it("without a remembered place it follows what the project said, and says when it cannot", async () => {
    const ctx = computer();
    expect(await ctx.files.folders(1, "C:\\Work\\Regal.hcube", PROJECT, [link, { document: "x", file: "Bein.hcube" }, { ...link, folder: "../../.." }])).toEqual([{ kind: "folder", folder: "Teile" }, { kind: "unknown" }, { kind: "unknown" }]);
    expect(await ctx.files.folders(1, PROJECT, null, [link])).toEqual([{ kind: "unknown" }]);
    expect(ctx.disk.touched).toEqual([]);
  });
});

describe("what this computer remembers", () => {
  it("lasts over a restart, one entry per file and project, in one file of the local folder", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x", 5);
    await ctx.choose(BEIN);
    await ctx.choose(BEIN, "doc-bein", OTHER_DIGEST);
    const stored = JSON.parse(ctx.own.text(MEMORY_FILE)!) as { format: number; files: unknown[] };
    expect(stored).toEqual({ format: 1, files: [{ document: "doc-bein", path: BEIN, size: 1, mtimeMs: 5, digest: OTHER_DIGEST, linked: false, seenAt: ctx.system.clock.toISOString() }] });
    expect([...ctx.own.files.keys()]).toEqual([MEMORY_FILE]);
    expect((await ctx.make().look(1, PROJECT, { links: [link], asked: false }))[0]).toMatchObject({ state: "unchanged", digest: OTHER_DIGEST });
  });

  it("takes only whole entries, starts empty after a damaged file, and leaves the file of a newer version alone", async () => {
    const good = { document: "doc-bein", path: BEIN, size: 1, mtimeMs: 5, digest: DIGEST, linked: false, seenAt: "2026-12-01T00:00:00.000Z" };
    const bad = [{ ...good, path: "\\\\?\\C:\\Bein.hcube" }, { ...good, path: "C:Bein.hcube" }, { ...good, path: "C:\\Work\\..\\Bein.hcube" }, { ...good, path: "C:\\Bein.exe" }, { ...good, digest: "x" }, { ...good, size: -1 }, { ...good, linked: 0 }, { ...good, seenAt: "x" }, null, "x"];
    const load = async (text: string) => {
      const ctx = computer();
      ctx.own.put(MEMORY_FILE, text);
      const memory = new SourceMemory({ file: MEMORY_FILE, fs: ctx.own, system: ctx.system, log: (l) => ctx.logs.push(l) });
      return { ctx, memory, found: (await memory.find("doc-bein", "Bein.hcube")).map((e) => e.path) };
    };
    expect((await load(JSON.stringify({ format: 1, files: [...bad, good] }))).found).toEqual([BEIN]);
    const damaged = await load(`{"format":1,"files":[{"path":"C:\\\\Users\\\\anna`);
    expect(damaged.found).toEqual([]);
    expect(await damaged.memory.put(good)).toBe(true);
    const newer = await load(JSON.stringify({ format: 2, files: [] }));
    expect(await newer.memory.put(good)).toBe(false);
    expect(JSON.parse(newer.ctx.own.text(MEMORY_FILE)!)).toEqual({ format: 2, files: [] });
    for (const { ctx } of [damaged, newer]) {
      expect(ctx.logs).toHaveLength(1);
      expect(ctx.logs.join("\n")).not.toMatch(PLACES);
    }
  });

  it("forgets the oldest", async () => {
    const ctx = computer();
    const memory = new SourceMemory({ file: MEMORY_FILE, fs: ctx.own, system: ctx.system, log: () => undefined });
    const entry = (i: number) => ({ document: `d${i}`, path: `C:\\T\\${i}.hcube`, size: 1, mtimeMs: 1, digest: DIGEST, linked: false, seenAt: ctx.system.clock.toISOString() });
    await Promise.all(Array.from({ length: MAX_REMEMBERED + 1 }, (_, i) => memory.put(entry(i))));
    expect(await memory.find("d0", "0.hcube")).toEqual([]);
    expect(await memory.find(`d${MAX_REMEMBERED}`, `${MAX_REMEMBERED}.hcube`)).toHaveLength(1);
  });

  it("a drive that takes nothing more is no error for the page, and the log says why without a path", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    ctx.own.fail("create", () => true, sysError("ENOSPC", `ENOSPC: no space left on device, open '${MEMORY_FILE}'`));
    const seen = (await ctx.files.choose(BEIN))!;
    expect(await ctx.files.remember(1, { source: ctx.files.chosen(1, seen), document: "doc-bein", digest: DIGEST })).toEqual({ kept: false });
    expect(ctx.logs).toEqual(["Gedächtnis der Teile aus Dateien nicht geschrieben (ENOSPC)."]);
    expect((await look(ctx, false)).state).toBe("unchanged");
  });
});

it("no answer and no line of the log names a place", async () => {
  const ctx = computer();
  const paths = [BEIN, "\\\\nas\\cad\\Teile\\Bein.hcube", "Z:\\Teile\\Bein.hcube", "C:\\Users\\anna\\Teile\\Bein.hcube"];
  const answers: unknown[] = [];
  for (const path of paths) {
    ctx.disk.put(path, "x");
    await ctx.choose(path);
    for (const asked of [false, true]) for (const l of [link, { document: "doc-bein", file: "Bein.hcube" }]) {
      ctx.click();
      answers.push(await ctx.files.look(1, PROJECT, { links: [l], asked }));
    }
    ctx.disk.put(path, "changed", 2);
    ctx.click();
    answers.push(await ctx.files.look(1, PROJECT, { links: [link], asked: true }));
  }
  ctx.facts.now = null;
  ctx.system.clock = new Date(ctx.system.clock.getTime() + DRIVES_KEPT_MS + 1);
  answers.push(await ctx.files.look(1, PROJECT, { links: [link], asked: false }));
  expect(answers.length).toBeGreaterThan(20);
  expect(JSON.stringify(answers)).not.toMatch(PLACES);
  expect(ctx.logs).toHaveLength(1);
  expect(ctx.logs.join("\n")).not.toMatch(/[A-Za-z]:\\|Bein|anna/i);
});
