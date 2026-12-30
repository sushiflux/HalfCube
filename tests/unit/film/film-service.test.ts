// The films of the main process with a scripted picture program and a real folder: what is stored when, what an end of any kind costs, going on after a restart, broken
// files, a full disk, another version of the picture program, two programs at once, and that nothing sleeps while it calculates.
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readSceneFile } from "../../../app/src/film/files.ts";
import { FilmDisk, type FilmFs } from "../../../desktop/src/films/film-disk.ts";
import { systemFilmLocks } from "../../../desktop/src/films/film-lock.ts";
import { FilmProgramError } from "../../../desktop/src/films/film-program.ts";
import { StayAwake } from "../../../desktop/src/stay-awake.ts";
import { begin, desk, filesOf, folder, prepared, ScriptedProgram, type Desk } from "./helpers.ts";

const COUNT = 6;
const files = filesOf(await prepared(), COUNT);

const phase = (d: Desk, id: string, wanted: string, done?: number) =>
  vi.waitFor(() => {
    const film = d.film(id);
    expect(film.phase).toBe(wanted);
    if (done !== undefined) expect(film.done).toBe(done);
  }, 5000);
const picturesOf = async (root: string, id: string): Promise<string[]> => (await fsp.readdir(join(root, id, "pictures"))).sort();
/** Holds the program at a picture (from 0) of its own count until it is let go or closed. */
const holdAt = (program: ScriptedProgram, picture: number) => {
  let go = (): void => undefined;
  const held = new Promise<void>((resolve) => (go = resolve));
  program.before = () => (program.pictures.length - 1 === picture ? held : undefined);
  return () => go();
};
/** A film that stands paused after its first pictures, and the program that made them. */
async function pausedAt(done: number, root?: string) {
  const at = root ?? (await folder()), program = new ScriptedProgram(), d = desk(at, program.make);
  holdAt(program, done);
  const id = await begin(d, files);
  await vi.waitFor(() => expect(program.pictures).toHaveLength(done + 1), 5000);
  expect(await d.service.pause(id)).toEqual({ ok: true });
  program.before = () => undefined;
  return { root: at, program, d, id };
}

describe("a film", () => {
  it("gets every picture calculated, one after the other, with the same noise and one scene", async () => {
    const root = await folder(), program = new ScriptedProgram(), d = desk(root, program.make);
    const id = await begin(d, files);
    await phase(d, id, "finished", COUNT);
    expect(program).toMatchObject({ opened: 1, scenes: { length: 1 }, pictures: { length: COUNT } });
    expect(new Uint8Array(program.payloads[0]!)).toEqual(new Uint8Array(readSceneFile(files.scene).payload));
    expect(new Set(program.pictures.map((p) => p.seed)).size).toBe(1);
    expect(new Set(program.pictures.map((p) => JSON.stringify(p.instances))).size).toBe(COUNT);
    expect(new Set(program.pictures.map((p) => JSON.stringify(p.camera))).size).toBe(1);
    const names = await picturesOf(root, id);
    expect(names.map((n) => n.slice(0, 6))).toEqual(["000000", "000001", "000002", "000003", "000004", "000005"]);
    expect(names.every((n) => /^\d{6}\.\d+\.[0-9a-f]{32}\.png$/.test(n))).toBe(true);
    expect(await d.service.picture(id, 5)).toMatchObject({ ok: true, text: null });
    expect(await d.service.picture(id, COUNT)).toMatchObject({ ok: false, problem: { reason: "picture_lost" } });
    expect(d.film(id)).toMatchObject({ part: null, failure: null, project: "Regal", rest: "possible" });
  });

  it("goes on after a restart where it was, and does not begin by itself", async () => {
    const { root, id } = await pausedAt(3);
    const before = await picturesOf(root, id);
    const program = new ScriptedProgram(), d = desk(root, program.make);
    expect((await d.service.list()).films).toMatchObject([{ id, phase: "paused", done: 3, failure: null }]);
    expect(program.opened).toBe(0);
    expect(await d.service.resume(id)).toEqual({ ok: true });
    await phase(d, id, "finished", COUNT);
    expect(program.pictures).toHaveLength(COUNT - 3);
    expect((await picturesOf(root, id)).slice(0, 3)).toEqual(before);
  });

  it("is made of what was there when it began: the same pictures come out whether it was interrupted or not", async () => {
    const root = await folder(), program = new ScriptedProgram(), d = desk(root, program.make);
    const whole = await begin(d, files);
    await phase(d, whole, "finished");
    const { id, d: other, root: at } = await pausedAt(2);
    await other.service.resume(id);
    await phase(other, id, "finished");
    const sums = (names: string[]) => names.map((n) => n.split(".")[2]);
    expect(sums(await picturesOf(at, id))).toEqual(sums(await picturesOf(root, whole)));
  });

  it("starts the picture program anew when it ends, at the same picture, and pauses at the third time in a row", async () => {
    const program = new ScriptedProgram(), d = desk(await folder(), program.make);
    let bad = 2;
    program.before = () => {
      if (program.pictures.length >= 3 && bad-- > 0) throw new FilmProgramError("crashed", "gone");
    };
    const id = await begin(d, files);
    await phase(d, id, "finished", COUNT);
    expect(program).toMatchObject({ opened: 3, scenes: { length: 3 }, pictures: { length: COUNT + 2 } });

    const always = new ScriptedProgram(), e = desk(await folder(), always.make);
    always.before = () => {
      if (always.pictures.length > 2) throw new FilmProgramError("memory", "too much");
    };
    const film = await begin(e, files);
    await phase(e, film, "paused", 2);
    expect(always.pictures).toHaveLength(5);
    expect(e.film(film).failure).toEqual({ reason: "picture_failed", detail: "", picture: 3, render: { reason: "memory", detail: "too much" } });
    always.before = () => undefined;
    expect(await e.service.resume(film)).toEqual({ ok: true });
    await phase(e, film, "finished", COUNT);
  });

  it("does not try again when there is no picture program", async () => {
    const program = new ScriptedProgram();
    const d = desk(await folder(), () => Object.assign(program.make(), { open: () => (program.opened++, Promise.reject(new FilmProgramError("missing", "not there"))) }));
    const id = await begin(d, files);
    await phase(d, id, "paused", 0);
    expect(program.opened).toBe(1);
    expect(d.film(id).failure).toMatchObject({ reason: "picture_failed", picture: 1, render: { reason: "missing" } });
  });

  it("is deleted with everything, also while it runs", async () => {
    const root = await folder(), program = new ScriptedProgram(), d = desk(root, program.make);
    holdAt(program, 2);
    const id = await begin(d, files);
    await vi.waitFor(() => expect(program.pictures).toHaveLength(3));
    expect(await d.service.delete(id)).toEqual({ ok: true });
    expect(await fsp.readdir(root)).toEqual([]);
    expect(d.told.at(-1)).toMatchObject({ films: [], broken: [] });
    expect(await d.service.delete(id)).toMatchObject({ ok: false, problem: { reason: "gone" } });
  });
});

describe("one calculation at a time", () => {
  it("a second film, one that shall go on, and one next to a picture are told to wait", async () => {
    const root = await folder();
    const { id: first } = await pausedAt(1, root);
    const program = new ScriptedProgram();
    let rendering = false;
    const d = desk(root, program.make, { rendering: () => rendering });
    holdAt(program, 0);
    const second = await begin(d, files);
    expect(d.service.running).toBe(true);
    expect(await d.service.begin(files.request)).toEqual({ ok: false, reason: "busy" });
    expect(await d.service.resume(first)).toEqual({ ok: false, reason: "busy" });
    await d.service.pause(second);
    rendering = true;
    expect(await d.service.begin(files.request)).toEqual({ ok: false, reason: "busy" });
    expect(await d.service.resume(first)).toEqual({ ok: false, reason: "busy" });
    expect(d.service.running).toBe(false);
  });

  it("the computer stays awake exactly while a film runs", async () => {
    const active = new Set<number>();
    let ids = 0;
    const awake = new StayAwake({ start: () => (active.add(++ids), ids), stop: (id) => active.delete(id) });
    const program = new ScriptedProgram(), d = desk(await folder(), program.make, { awake });
    holdAt(program, 2);
    const id = await begin(d, files);
    expect(active.size).toBe(1);
    await vi.waitFor(() => expect(program.pictures).toHaveLength(3));
    await d.service.pause(id);
    expect(active.size).toBe(0);
    program.before = () => undefined;
    await d.service.resume(id);
    expect(active.size).toBe(1);
    await phase(d, id, "finished");
    expect([active.size, ids]).toEqual([0, 2]);
  });
});

describe("what is broken on the disk", () => {
  it("half files are never pictures: they are cleared away at the next start, finished pictures stay", async () => {
    const { root, id } = await pausedAt(2);
    const [name] = await picturesOf(root, id);
    await fsp.writeFile(join(root, id, "pictures", "000002.5.0123456789abcdef0123456789abcdef.png.a1b2c3d4.part"), "half");
    await fsp.writeFile(join(root, id, "pictures", "notes.txt"), "mine");
    const d = desk(root, new ScriptedProgram().make);
    expect((await d.service.list()).films).toMatchObject([{ done: 2, phase: "paused" }]);
    const left = await picturesOf(root, id);
    expect(left).toHaveLength(3);
    expect(left).toContain(name);
  });

  it("a picture that was cut off or changed is calculated again, the others are not", async () => {
    const { root, id } = await pausedAt(4);
    const names = await picturesOf(root, id);
    const path = (i: number) => join(root, id, "pictures", names[i]!);
    await fsp.truncate(path(1), 60);
    const program = new ScriptedProgram(), d = desk(root, program.make);
    await d.service.list();
    // One that was changed inside is found when it is shown.
    const bytes = await fsp.readFile(path(2));
    bytes[60]! ^= 0xff;
    await fsp.writeFile(path(2), bytes);
    expect(await d.service.picture(id, 2)).toMatchObject({ ok: false, problem: { reason: "picture_lost", picture: 3 } });
    expect(d.film(id).done).toBe(2);
    await d.service.resume(id);
    await phase(d, id, "finished", COUNT);
    expect(program.pictures).toHaveLength(COUNT - 4 + 2);
    expect(await picturesOf(root, id)).toHaveLength(COUNT);
    for (let i = 0; i < COUNT; i++) expect(await d.service.picture(id, i)).toMatchObject({ ok: true });
  });

  it.each(["scene.bin", "motion.bin"])("without its %s it cannot go on, but its pictures are still there", async (name) => {
    const { root, id } = await pausedAt(2);
    const bytes = await fsp.readFile(join(root, id, name));
    bytes[bytes.length - 1]! ^= 1;
    await fsp.writeFile(join(root, id, name), bytes);
    const d = desk(root, new ScriptedProgram().make);
    await d.service.list();
    expect(await d.service.resume(id)).toMatchObject({ ok: false, problem: { reason: "damaged" } });
    expect(d.film(id)).toMatchObject({ rest: "damaged", done: 2, phase: "paused" });
    expect(await d.service.picture(id, 1)).toMatchObject({ ok: true });
  });

  it.each<[string, (d: Record<string, unknown>) => unknown]>([
    ["no JSON", () => "{"],
    ["another format", (d) => ({ ...d, format: 2 })],
    ["a count nobody has", (d) => ({ ...d, count: 1e9 })],
    ["a path in it", (d) => ({ ...d, path: "C:/Windows" })],
    ["a size that is none", (d) => ({ ...d, width: "64" })],
    ["a sum that leads out of the folder", (d) => ({ ...d, scene: { bytes: 5, sha256: "../../x" } })],
  ])("a description with %s is named as broken and can only be deleted", async (_, change) => {
    const { root, id } = await pausedAt(2);
    const path = join(root, id, "film.json"), made = change(JSON.parse(await fsp.readFile(path, "utf8")) as Record<string, unknown>);
    await fsp.writeFile(path, typeof made === "string" ? made : JSON.stringify(made));
    const d = desk(root, new ScriptedProgram().make);
    const { films, broken } = await d.service.list();
    expect(films).toEqual([]);
    expect(broken).toEqual([{ id, bytes: expect.any(Number) as number }]);
    expect(await d.service.resume(id)).toMatchObject({ ok: false, problem: { reason: "gone" } });
    expect(await d.service.delete(id)).toEqual({ ok: true });
    expect(await fsp.readdir(root)).toEqual([]);
  });

  it("a film that was never completely handed over leaves nothing", async () => {
    const root = await folder(), first = desk(root, new ScriptedProgram().make);
    const begun = await first.service.begin(files.request);
    expect(begun.ok).toBe(true);
    await first.service.write({ id: (begun as { id: string }).id, part: "scene", position: 0, bytes: files.scene.subarray(0, 100) });
    // Another program that starts meanwhile leaves it alone.
    await desk(root, new ScriptedProgram().make).service.list();
    expect(await fsp.readdir(root)).toHaveLength(1);
    await first.service.discard((begun as { id: string }).id);
    expect(await fsp.readdir(root)).toEqual([]);

    await fsp.mkdir(join(root, "a".repeat(32), "pictures"), { recursive: true });
    await fsp.writeFile(join(root, "a".repeat(32), "scene.bin.part"), "x");
    await fsp.mkdir(join(root, `${"b".repeat(32)}.gone`));
    await fsp.mkdir(join(root, "mine"));
    expect(await desk(root, new ScriptedProgram().make).service.list()).toMatchObject({ films: [], broken: [] });
    expect(await fsp.readdir(root)).toEqual(["mine"]);
  });
});

describe("handing a film over", () => {
  it("refuses pieces that do not follow each other, too much, and a film nobody began", async () => {
    const d = desk(await folder(), new ScriptedProgram().make);
    const { id } = (await d.service.begin(files.request)) as { id: string };
    const piece = files.scene.subarray(0, 64);
    const write = (over: object) => d.service.write({ id, part: "scene", position: 0, bytes: piece, ...over });
    await expect(write({ id: "0".repeat(32) })).rejects.toThrow(TypeError);
    await expect(write({ position: 1 })).rejects.toThrow(TypeError);
    await expect(write({ part: "motion" })).rejects.toThrow(TypeError);
    await expect(write({ bytes: new Uint8Array(files.request.sceneBytes + 1) })).rejects.toThrow(TypeError);
    await expect(d.service.commit(id)).rejects.toThrow(TypeError);
    expect(await write({})).toEqual({ ok: true });
    await expect(write({ part: "motion" })).rejects.toThrow(TypeError);
  });

  it("does not begin a film whose scene and motion do not belong together", async () => {
    const root = await folder(), d = desk(root, new ScriptedProgram().make);
    const motion = files.motion.slice();
    new DataView(motion.buffer).setUint32(16, 7, true);
    await expect(begin(d, { ...files, motion })).rejects.toThrow(/internal/);
    expect(await fsp.readdir(root)).toEqual([]);
    expect(d.service.running).toBe(false);
  });
});

describe("a full disk", () => {
  const failing = (when: (path: string) => boolean, code: string): FilmFs => ({
    ...fsp,
    open: ((path: string, ...rest: [string, number]) => (when(path) ? Promise.reject(Object.assign(new Error(`${code}: ${path}`), { code })) : fsp.open(path, ...rest))) as FilmFs["open"],
  });

  it("is said before the start, with what is needed and what is there", async () => {
    const fs: FilmFs = { ...fsp, statfs: (() => Promise.resolve({ bavail: 10, bsize: 1000 })) as unknown as FilmFs["statfs"] };
    const root = await folder(), d = desk(root, new ScriptedProgram().make, { fs, reserve: 4000 });
    expect(await d.service.begin(files.request)).toMatchObject({ ok: false, problem: { reason: "disk_full", bytes: { free: 6000, needed: expect.any(Number) as number } } });
    expect(await fsp.readdir(root)).toEqual([]);
  });

  it("in the middle pauses the film and loses nothing: the picture that found no room is stored first when it goes on", async () => {
    let full = false;
    const root = await folder(), program = new ScriptedProgram(), d = desk(root, program.make, { fs: failing((path) => full && path.includes("pictures"), "ENOSPC") });
    program.before = () => {
      full = program.pictures.length === 4;
    };
    const id = await begin(d, files);
    await phase(d, id, "paused", 3);
    expect(d.film(id).failure).toMatchObject({ reason: "disk_full", picture: 4 });
    expect(JSON.stringify(d.told)).not.toContain(root.split(/[\\/]/).at(-1));
    expect((await picturesOf(root, id)).length).toBe(3);
    full = false;
    program.before = () => undefined;
    await d.service.resume(id);
    await phase(d, id, "finished", COUNT);
    expect(program.pictures).toHaveLength(COUNT);
  });

  it("is seen before a picture is calculated for nothing", async () => {
    let free = 1e9;
    const fs: FilmFs = { ...fsp, statfs: (() => Promise.resolve({ bavail: free, bsize: 1 })) as unknown as FilmFs["statfs"] };
    const program = new ScriptedProgram(), d = desk(await folder(), program.make, { fs, reserve: 1000 });
    program.before = () => {
      if (program.pictures.length === 2) free = 500;
    };
    const id = await begin(d, files);
    await phase(d, id, "paused", 2);
    expect(program.pictures).toHaveLength(2);
    expect(d.film(id).failure).toMatchObject({ reason: "disk_full", picture: 3 });
  });

  it("another error of the disk is named as one, by its code and without a path", async () => {
    const program = new ScriptedProgram(), root = await folder();
    let broken = false;
    const d = desk(root, program.make, { fs: failing((path) => broken && path.includes("pictures"), "EIO") });
    program.before = () => {
      broken = program.pictures.length === 2;
    };
    const id = await begin(d, files);
    await phase(d, id, "paused", 1);
    expect(d.film(id).failure).toEqual({ reason: "disk_failed", detail: "EIO", picture: 2 });
  });
});

describe("another version of the picture program", () => {
  it("does not go on with a film: its pictures would look different", async () => {
    const { root, id } = await pausedAt(2);
    const program = new ScriptedProgram(), d = desk(root, program.make);
    program.identity.revision = "b";
    await d.service.list();
    await d.service.resume(id);
    await phase(d, id, "paused", 2);
    expect(program.pictures).toHaveLength(0);
    expect(d.film(id)).toMatchObject({ rest: "other_program", failure: { reason: "other_program" } });
    expect(await d.service.picture(id, 1)).toMatchObject({ ok: true });
    // The one it was begun with goes on with it.
    program.identity.revision = "a";
    await d.service.resume(id);
    await phase(d, id, "finished", COUNT);
  });

  it("nor when nobody knows where the pictures come from; a film without pictures takes any", async () => {
    const { root, id } = await pausedAt(1);
    await fsp.rm(join(root, id, "program.json"));
    const d = desk(root, new ScriptedProgram().make);
    await d.service.list();
    await d.service.resume(id);
    await phase(d, id, "paused", 1);
    expect(d.film(id).rest).toBe("other_program");

    const none = await pausedAt(0), program = new ScriptedProgram(), e = desk(none.root, program.make);
    program.identity.revision = "b";
    await e.service.list();
    await e.service.resume(none.id);
    await phase(e, none.id, "finished", COUNT);
  });
});

describe("two programs at once", () => {
  it("a film belongs to the one that calculates it; the other sees it and can do nothing, until it is free", async () => {
    const root = await folder(), program = new ScriptedProgram(), first = desk(root, program.make), second = desk(root, new ScriptedProgram().make);
    const go = holdAt(program, 2);
    const id = await begin(first, files);
    await vi.waitFor(() => expect(program.pictures).toHaveLength(3));
    expect((await second.service.list()).films).toMatchObject([{ id, phase: "elsewhere", done: 2 }]);
    expect(await second.service.resume(id)).toMatchObject({ ok: false, problem: { reason: "elsewhere" } });
    expect(await second.service.delete(id)).toMatchObject({ ok: false, problem: { reason: "elsewhere" } });
    expect(await second.service.picture(id, 0)).toMatchObject({ ok: true });
    go();
    await phase(first, id, "finished", COUNT);
    expect((await second.service.list()).films).toMatchObject([{ phase: "finished", done: COUNT }]);
    expect(await second.service.delete(id)).toEqual({ ok: true });
    expect(await first.service.resume(id)).toMatchObject({ ok: false, problem: { reason: "gone" } });
  });

  it("the lock is taken once and is free as soon as it is let go", async () => {
    const at = await folder(), lock = await systemFilmLocks.take(at);
    expect(lock).not.toBeNull();
    expect(await systemFilmLocks.take(at)).toBeNull();
    expect(await systemFilmLocks.taken(at)).toBe(true);
    await lock!.release();
    expect(await systemFilmLocks.taken(at)).toBe(false);
    const again = await systemFilmLocks.take(at);
    expect(again).not.toBeNull();
    await again!.release();
  });
});

describe("the folder", () => {
  it("only an id leads into it, and a link in the place of a film is none", async () => {
    const root = await folder(), disk = new FilmDisk(root);
    for (const id of ["..", "../x", "a".repeat(31), `${"a".repeat(32)}/..`, "A".repeat(32), ""]) expect(() => disk.folderOf(id)).toThrow(TypeError);
    const outside = await folder();
    await fsp.writeFile(join(outside, "film.json"), "{}");
    await fsp.symlink(outside, join(root, "c".repeat(32)), "junction");
    expect(await disk.read("c".repeat(32))).toBeNull();
    await disk.tidy("c".repeat(32));
    expect(await fsp.readdir(outside)).toEqual(["film.json"]);
  });
});
