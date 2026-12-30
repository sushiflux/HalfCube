// What somebody else can make of the films on the disk and of the order of the calls: links in the place of folders, descriptions and pictures larger than a film has,
// a folder that cannot be read, pieces that cross the end of what they belong to, and a variable for tests in an installed program.
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { FilmBeginRequest } from "../../../app/src/film/bridge.ts";
import { QUALITY } from "../../../app/src/render/output.ts";
import { readDescription, type FilmFs } from "../../../desktop/src/films/film-disk.ts";
import { systemFilmLocks, type FilmLocks } from "../../../desktop/src/films/film-lock.ts";
import { StayAwake } from "../../../desktop/src/stay-awake.ts";
import { begin, desk, filesOf, folder, prepared, ScriptedProgram, SMALL, type Desk } from "./helpers.ts";

vi.mock("electron", () => ({ ipcMain: { handle: () => undefined } }));
const { FILMS_FOLDER, installFilms } = await import("../../../desktop/src/films/films-main.ts");

const COUNT = 3;
const files = filesOf(await prepared(), COUNT);
const still = (d: Desk, id: string) => vi.waitFor(() => expect(d.film(id).phase).not.toBe("running"), 5000);
const finished = async (d: Desk): Promise<string> => {
  const id = await begin(d, files);
  await still(d, id);
  expect(d.film(id).phase).toBe("finished");
  return id;
};
const begun = async (d: Desk, request: FilmBeginRequest = files.request): Promise<string> => {
  const answer = await d.service.begin(request);
  if (!answer.ok) throw new Error(JSON.stringify(answer));
  return answer.id;
};
/** A folder that has nothing to do with films. */
async function outside(): Promise<string> {
  const at = await folder();
  await fsp.writeFile(join(at, "precious.txt"), "x");
  return at;
}
const link = (target: string, at: string): Promise<void> => fsp.symlink(target, at, "junction");

describe("a link in the place of a folder", () => {
  it("of the pictures leads nowhere: nothing is written, read or deleted behind it", async () => {
    const root = await folder(), out = await outside(), id = await finished(desk(root, new ScriptedProgram().make));
    await fsp.rm(join(root, id, "pictures"), { recursive: true });
    await link(out, join(root, id, "pictures"));
    const d = desk(root, new ScriptedProgram().make);
    expect((await d.service.list()).films).toMatchObject([{ id, done: 0 }]);
    await d.service.resume(id);
    await still(d, id);
    expect(d.film(id)).toMatchObject({ phase: "paused", done: 0, failure: { reason: "disk_failed", detail: "ENOTDIR" } });
    expect(await d.service.delete(id)).toEqual({ ok: true });
    expect(await fsp.readdir(root)).toEqual([]);
    expect(await fsp.readdir(out)).toEqual(["precious.txt"]);
  });

  it("of all films takes no new one", async () => {
    const root = join(await folder(), "films"), out = await outside();
    await link(out, root);
    const d = desk(root, new ScriptedProgram().make);
    expect(await d.service.begin(files.request)).toMatchObject({ ok: false, problem: { reason: "disk_failed", detail: "ENOTDIR" } });
    expect(await fsp.readdir(out)).toEqual(["precious.txt"]);
  });

  it("of a film that is being deleted, or in it, is taken away and not followed", async () => {
    const root = await folder(), out = await outside(), id = await finished(desk(root, new ScriptedProgram().make));
    await link(out, join(root, id, "link"));
    await link(out, join(root, `${"d".repeat(32)}.gone`));
    const d = desk(root, new ScriptedProgram().make);
    await d.service.list();
    expect(await fsp.readdir(root)).toEqual([id]);
    expect(await d.service.delete(id)).toEqual({ ok: true });
    expect(await fsp.readdir(out)).toEqual(["precious.txt"]);
  });
});

describe("what is stored", () => {
  it("is no film when its pictures are larger than those of a film can be", async () => {
    const root = await folder(), id = await finished(desk(root, new ScriptedProgram().make)), path = join(root, id, "film.json");
    const right = JSON.parse(await fsp.readFile(path, "utf8")) as object;
    expect(readDescription({ ...right, width: 3840, height: 2160 })).toMatchObject({ width: 3840 });
    for (const size of [{ width: 8192, height: 8192 }, { width: 3841, height: 2160 }, { width: 3840, height: 2161 }]) expect(() => readDescription({ ...right, ...size })).toThrow("cannot be");
    await fsp.writeFile(path, JSON.stringify({ ...right, width: 8192, height: 8192 }));
    expect(await desk(root, new ScriptedProgram().make).service.list()).toMatchObject({ films: [], broken: [{ id }] });
  });

  it("is not read when a picture is larger than its pixels can be, and is calculated again", async () => {
    const root = await folder(), id = await finished(desk(root, new ScriptedProgram().make)), dir = join(root, id, "pictures");
    const [name] = (await fsp.readdir(dir)).sort();
    // As large as it is, it begins and ends like a picture.
    const png = await fsp.readFile(join(dir, name!));
    await fsp.writeFile(join(dir, name!), Buffer.concat([png.subarray(0, -12), Buffer.alloc(SMALL.width * SMALL.height * 8), png.subarray(-12)]));
    const read: string[] = [];
    const fs: FilmFs = { ...fsp, readFile: ((path: string, ...rest: []) => (read.push(path), fsp.readFile(path, ...rest))) as never };
    const program = new ScriptedProgram(), d = desk(root, program.make, { fs });
    await d.service.list();
    expect(await d.service.picture(id, 0)).toMatchObject({ ok: false, problem: { reason: "picture_lost", picture: 1 } });
    expect(read.filter((path) => path.endsWith(".png"))).toEqual([]);

    const again = desk(root, program.make);
    await again.service.list();
    expect(await again.service.resume(id)).toEqual({ ok: true });
    await still(again, id);
    expect(program.pictures).toHaveLength(1);
    expect(again.film(id)).toMatchObject({ phase: "finished", done: COUNT });
  });

  it("a film that cannot be read does not hide the others", async () => {
    const root = await folder(), d = desk(root, new ScriptedProgram().make), ids = [await finished(d), await finished(d)];
    for (const [i, bad] of ids.entries()) {
      const fs: FilmFs = { ...fsp, readdir: ((path: string) => (path.includes(bad) ? Promise.reject(Object.assign(new Error("no"), { code: "EPERM" })) : fsp.readdir(path))) as never };
      expect((await desk(root, new ScriptedProgram().make, { fs }).service.list()).films.map((f) => f.id)).toEqual([ids[1 - i]]);
    }
  });
});

describe("calls that cross each other", () => {
  it("a film given up while a piece is written leaves nothing", async () => {
    const root = await folder(), d = desk(root, new ScriptedProgram().make);
    for (let i = 0; i < 5; i++) {
      const id = await begun(d), writing = d.service.write({ id, part: "scene", position: 0, bytes: files.scene });
      await Promise.all([writing.catch(() => undefined), d.service.discard(id)]);
      expect(await fsp.readdir(root)).toEqual([]);
    }
  });

  it("a piece that comes while the film is begun belongs to nothing", async () => {
    const root = await folder(), d = desk(root, new ScriptedProgram().make), id = await begun(d);
    await d.service.write({ id, part: "scene", position: 0, bytes: files.scene });
    await d.service.write({ id, part: "motion", position: 0, bytes: files.motion });
    let over = false, refused = 0;
    const committed = d.service.commit(id).finally(() => (over = true));
    while (!over) {
      await d.service.write({ id, part: "motion", position: 0, bytes: new Uint8Array(8) }).catch(() => refused++);
      await new Promise((resolve) => setTimeout(resolve));
    }
    expect(await committed).toEqual({ ok: true });
    expect(refused).toBeGreaterThan(0);
    await still(d, id);
    expect((await fsp.readdir(join(root, id))).sort()).toEqual(["film.json", "motion.bin", "pictures", "program.json", "scene.bin"]);
  });

  it("a look at the list while a film is taken does not take it for one of another program", async () => {
    const root = await folder(), first = desk(root, new ScriptedProgram().make), program = new ScriptedProgram();
    const id = await begin(first, files);
    await still(first, id);
    const [name] = (await fsp.readdir(join(root, id, "pictures"))).sort().reverse();
    await fsp.unlink(join(root, id, "pictures", name!));
    let ask = (): void => undefined;
    const asked = new Promise<void>((resolve) => (ask = resolve));
    let looks = 0;
    const locks: FilmLocks = { take: (path) => systemFilmLocks.take(path), taken: (path) => (looks++ === 0 ? systemFilmLocks.taken(path) : asked.then(() => systemFilmLocks.taken(path))) };
    program.before = () => new Promise(() => undefined);
    const d = desk(root, program.make, { locks });
    await d.service.list();
    const listing = d.service.list();
    await vi.waitFor(() => expect(looks).toBe(2));
    expect(await d.service.resume(id)).toEqual({ ok: true });
    ask();
    expect((await listing).films).toMatchObject([{ id, phase: "running" }]);
  });
});

describe("a picture that shall begin", () => {
  it("is told to wait from the moment the files of a film are read", async () => {
    const root = await folder(), id = await finished(desk(root, new ScriptedProgram().make));
    const [name] = await fsp.readdir(join(root, id, "pictures"));
    await fsp.unlink(join(root, id, "pictures", name!));
    const seen: boolean[] = [];
    const fs: FilmFs = { ...fsp, readFile: ((path: string, ...rest: []) => (path.endsWith("scene.bin") && seen.push(d.service.running), fsp.readFile(path, ...rest))) as never };
    const d: Desk = desk(root, new ScriptedProgram().make, { fs });
    await d.service.resume(id);
    await still(d, id);
    await finished(d);
    // Read before the film begins and by the film itself, once when it goes on and once when it is new.
    expect(seen).toEqual([true, true, true, true]);
    expect(d.service.running).toBe(false);
  });
});

describe("the variable for tests", () => {
  it.each([[true, QUALITY.draft.samples], [false, 3]])("counts only outside of an installation (installed: %s)", async (packaged, samples) => {
    const dataFolder = await folder();
    const service = installFilms({
      locate: () => ({ ok: false, message: "none", details: "" }), packaged, dataFolder, rendering: () => false, awake: new StayAwake({ start: () => 1, stop: () => undefined }), send: () => undefined, isTrustedFrame: () => true, log: () => undefined,
      env: { HALFCUBE_TEST_FILM_SAMPLES: "3" },
    });
    const id = await begin({ service }, files);
    await vi.waitFor(() => expect(service.running).toBe(false), 5000);
    expect(JSON.parse(await fsp.readFile(join(dataFolder, FILMS_FOLDER, id, "film.json"), "utf8"))).toMatchObject({ samples });
  });
});
