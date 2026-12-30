// What passes must cost nothing: a system that refuses to read for a moment, a program that does not start at the first try, an end of the whole program while a film is
// just beginning. And what does not pass is said at once: a motion somebody changed.
import { createHash } from "node:crypto";
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MOTION_CAMERA_BYTES } from "../../../app/src/film/files.ts";
import type { StartRenderResult } from "../../../app/src/render/bridge.ts";
import type { FilmFs } from "../../../desktop/src/films/film-disk.ts";
import { FilmProgram, FilmProgramError } from "../../../desktop/src/films/film-program.ts";
import { StayAwake } from "../../../desktop/src/stay-awake.ts";
import { begin, desk, filesOf, folder, prepared, ScriptedProgram, type Desk } from "./helpers.ts";

const COUNT = 5;
const files = filesOf(await prepared(), COUNT);
const still = (d: Desk, id: string) => vi.waitFor(() => expect(d.film(id).phase).not.toBe("running"), 5000);
const never = () => new Promise<void>(() => undefined);

/** A film that stands paused after its first pictures. */
async function pausedAt(done: number): Promise<{ root: string; id: string }> {
  const root = await folder(), program = new ScriptedProgram(), d = desk(root, program.make);
  program.before = () => (program.pictures.length > done ? never() : undefined);
  const id = await begin(d, files);
  await vi.waitFor(() => expect(program.pictures).toHaveLength(done + 1), 5000);
  expect(await d.service.pause(id)).toEqual({ ok: true });
  return { root, id };
}

type Call = "lstat" | "open" | "readFile" | "readdir" | "rename";
/** A file system that refuses these calls while `on`. */
function refusing(call: Call, when: (path: string) => boolean, code = "EBUSY"): { fs: FilmFs; on: boolean } {
  const state = { fs: { ...fsp } as FilmFs, on: true };
  const real = fsp[call] as (...args: unknown[]) => Promise<unknown>;
  state.fs[call] = ((path: string, ...rest: unknown[]) => (state.on && when(path) ? Promise.reject(Object.assign(new Error(`${code}: ${path}`), { code })) : real(path, ...rest))) as never;
  return state;
}

describe("a leftover that cannot be cleared away", () => {
  it.each<[string, Call, (root: string, id: string) => (path: string) => boolean]>([
    ["its folder cannot be listed", "readdir", (root, id) => (path) => path === join(root, id)],
    ["a film that was never begun cannot be moved away", "rename", (root) => (path) => path === join(root, "a".repeat(32))],
  ])("does not keep any film out of the list: %s", async (_, call, when) => {
    const { root, id } = await pausedAt(2);
    await fsp.mkdir(join(root, "a".repeat(32), "pictures"), { recursive: true });
    const { fs } = refusing(call, when(root, id), "EIO");
    const d = desk(root, new ScriptedProgram().make, { fs });
    expect(await d.service.list()).toMatchObject({ films: [{ id, done: 2, phase: "paused" }], broken: [] });
    expect(d.log.join("\n")).toMatch(/cleared away/);
  });

  it("nor does the whole folder when what was deleted before is still in it", async () => {
    const { root, id } = await pausedAt(1);
    let asked = 0;
    const { fs } = refusing("readdir", (path) => path === root && asked++ === 0, "EIO");
    expect((await desk(root, new ScriptedProgram().make, { fs }).service.list()).films).toMatchObject([{ id }]);
  });
});

describe("a system that refuses to read for a moment", () => {
  it("costs no finished picture: the film does not go on and says why, and goes on where it was afterwards", async () => {
    const { root, id } = await pausedAt(3), before = await fsp.readdir(join(root, id, "pictures"));
    for (const [call, code] of [["open", "EBUSY"], ["open", "EMFILE"], ["open", "EPERM"]] as const) {
      const program = new ScriptedProgram(), at = refusing(call, (path) => path.endsWith(".png"), code), d = desk(root, program.make, { fs: at.fs });
      await d.service.list();
      expect(await d.service.resume(id)).toMatchObject({ ok: false, problem: { reason: "disk_failed", detail: code } });
      expect(d.film(id)).toMatchObject({ phase: "paused", done: 3, rest: "possible" });
      expect(program.opened).toBe(0);
    }
    const program = new ScriptedProgram(), d = desk(root, program.make);
    await d.service.list();
    await d.service.resume(id);
    await still(d, id);
    expect(program.pictures).toHaveLength(COUNT - 3);
    expect((await fsp.readdir(join(root, id, "pictures"))).slice(0, 3)).toEqual(before);
  });

  it.each(["scene.bin", "motion.bin", "program.json"])("does not make a film whose %s it is about a damaged one or one of another program", async (name) => {
    const { root, id } = await pausedAt(1), program = new ScriptedProgram(), at = refusing("lstat", (path) => path.endsWith(name)), d = desk(root, program.make, { fs: at.fs });
    at.on = false;
    await d.service.list();
    at.on = true;
    expect(await d.service.resume(id)).toMatchObject({ ok: false, problem: { reason: "disk_failed", detail: "EBUSY" } });
    at.on = false;
    expect((await d.service.list()).films).toMatchObject([{ id, rest: "possible", done: 1, phase: "paused" }]);
    expect(await d.service.resume(id)).toEqual({ ok: true });
    await still(d, id);
    expect(d.film(id)).toMatchObject({ phase: "finished", done: COUNT });
  });

  it("does not make a picture a broken one when it is shown", async () => {
    const { root, id } = await pausedAt(2), at = refusing("readFile", (path) => path.endsWith(".png")), d = desk(root, new ScriptedProgram().make, { fs: at.fs });
    expect(await d.service.picture(id, 1)).toMatchObject({ ok: false, problem: { reason: "disk_failed", picture: 2 } });
    const lstat = refusing("lstat", (path) => path.endsWith(".png")), e = desk(root, new ScriptedProgram().make, { fs: lstat.fs });
    lstat.on = false;
    await e.service.list();
    lstat.on = true;
    expect(await e.service.picture(id, 1)).toMatchObject({ ok: false, problem: { reason: "disk_failed", detail: "EBUSY" } });
    lstat.on = false;
    expect((await e.service.list()).films).toMatchObject([{ done: 2 }]);
  });

  it.each<[string, (path: string) => boolean]>([
    ["a picture", (path) => path.endsWith(".png")],
    ["the description", (path) => path.endsWith("film.json")],
    ["the folder", (path) => /[0-9a-f]{32}$/.test(path)],
  ])("at the start of the program (%s) neither deletes the film nor offers it as a broken one; the next look finds it", async (_, when) => {
    const { root, id } = await pausedAt(2), at = refusing("lstat", when), d = desk(root, new ScriptedProgram().make, { fs: at.fs });
    expect(await d.service.list()).toMatchObject({ films: [], broken: [] });
    at.on = false;
    expect(await d.service.list()).toMatchObject({ films: [{ id, done: 2, phase: "paused" }], broken: [] });
  });

  it("a picture that is gone or cut off is a broken one all the same", async () => {
    const { root, id } = await pausedAt(3), dir = join(root, id, "pictures"), names = (await fsp.readdir(dir)).sort(), program = new ScriptedProgram(), d = desk(root, program.make);
    await d.service.list();
    await fsp.unlink(join(dir, names[0]!));
    await fsp.truncate(join(dir, names[1]!), 70);
    expect(await d.service.resume(id)).toEqual({ ok: true });
    await still(d, id);
    expect(d.film(id)).toMatchObject({ phase: "finished", done: COUNT });
    expect(program.pictures).toHaveLength(COUNT - 1);
  });
});

describe("another version of the picture program", () => {
  it("is not taken either when all finished pictures turned out to be broken", async () => {
    const { root, id } = await pausedAt(1), dir = join(root, id, "pictures"), [name] = await fsp.readdir(dir);
    await fsp.truncate(join(dir, name!), 70);
    const program = new ScriptedProgram(), d = desk(root, program.make);
    program.identity.revision = "b";
    await d.service.list();
    await d.service.resume(id);
    await still(d, id);
    expect(program.pictures).toHaveLength(0);
    expect(d.film(id)).toMatchObject({ rest: "other_program", failure: { reason: "other_program" } });
  });
});

describe("a picture program that does not start", () => {
  const opening = async (start: StartRenderResult): Promise<unknown> =>
    new FilmProgram(() => ({ start: () => Promise.resolve(start), kill: () => undefined, pid: undefined })).open().then(() => "open", (error: unknown) => (error instanceof FilmProgramError ? error.reason : error));

  it("is missing only when there is none", async () => {
    expect(await opening({ ok: false, reason: "missing", message: "not there" })).toBe("missing");
    expect(await opening({ ok: false, reason: "failed", message: "held by another program" })).toBe("crashed");
  });

  it("is tried again after a moment, three times at one picture", async () => {
    const program = new ScriptedProgram(), at: number[] = [];
    const d = desk(await folder(), () => Object.assign(program.make(), { open: () => (at.push(performance.now()), Promise.reject(new FilmProgramError("crashed", "held"))) }), { retryMs: 60 });
    const id = await begin(d, files);
    await still(d, id);
    expect(d.film(id).failure).toMatchObject({ reason: "picture_failed", picture: 1, render: { reason: "crashed" } });
    expect(at).toHaveLength(3);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(50);
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(50);
  });

  it("does not keep the user waiting: a pause ends the moment in between", async () => {
    const program = new ScriptedProgram();
    program.before = () => Promise.reject(new FilmProgramError("crashed", "gone"));
    const d = desk(await folder(), program.make, { retryMs: 3_600_000 }), id = await begin(d, files);
    await vi.waitFor(() => expect(program.closed).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(program.pictures).toHaveLength(1);
    expect(d.film(id).phase).toBe("running");
    expect(await d.service.pause(id)).toEqual({ ok: true });
    expect(d.film(id)).toMatchObject({ phase: "paused", failure: null });
  });
});

describe("a film that shall go on", () => {
  it("keeps single pictures away from the first moment, and no longer when it does not", async () => {
    const { root, id } = await pausedAt(2), d = desk(root, new ScriptedProgram().make);
    await d.service.list();
    const going = d.service.resume(id);
    expect(d.service.running).toBe(true);
    expect(await going).toEqual({ ok: true });
    expect(d.service.running).toBe(true);
    await still(d, id);
    expect(d.service.running).toBe(false);
    const nothing = d.service.resume("0".repeat(32));
    expect(d.service.running).toBe(true);
    expect(await nothing).toMatchObject({ ok: false });
    expect(d.service.running).toBe(false);
  });
});

describe("the end of the program while a film begins", () => {
  const ending = (root: string, program: ScriptedProgram) => {
    const active = new Set<number>();
    let ids = 0, d: Desk | null = null;
    const awake = new StayAwake({ start: () => (active.add(++ids), ids), stop: (id) => active.delete(id) });
    const fs: FilmFs = { ...fsp, readFile: ((path: string, ...rest: []) => (path.endsWith("scene.bin") && d!.service.kill(), fsp.readFile(path, ...rest))) as never };
    d = desk(root, program.make, { fs, awake });
    return { d, active, taken: () => ids };
  };
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 100));

  it("starts no picture program and keeps nothing awake: a film that goes on", async () => {
    const { root, id } = await pausedAt(2), program = new ScriptedProgram(), { d, active, taken } = ending(root, program);
    await d.service.list();
    await d.service.resume(id);
    await quiet();
    expect([program.opened, active.size, taken(), d.service.running]).toEqual([0, 0, 0, false]);
    // Nothing begins afterwards either.
    expect(await d.service.resume(id)).toEqual({ ok: false, reason: "busy" });
    expect(await d.service.begin(files.request)).toEqual({ ok: false, reason: "busy" });
    expect((await desk(root, new ScriptedProgram().make).service.list()).films).toMatchObject([{ id, done: 2, phase: "paused", failure: null }]);
  });

  it("starts no picture program and keeps nothing awake: a new film", async () => {
    const root = await folder(), program = new ScriptedProgram(), { d, active, taken } = ending(root, program);
    await begin(d, files).catch(() => undefined);
    await quiet();
    expect([program.opened, active.size, taken(), d.service.running]).toEqual([0, 0, 0, false]);
  });
});

describe("a motion somebody changed, with the right sums", () => {
  it.each<[string, (record: DataView) => void]>([
    ["a place that is no turn", (r) => r.setFloat32(MOTION_CAMERA_BYTES + 4, 3, true)],
    ["a mirrored part", (r) => [0, 1, 2].forEach((i) => r.setFloat32(MOTION_CAMERA_BYTES + 4 + 16 * i, -r.getFloat32(MOTION_CAMERA_BYTES + 4 + 16 * i, true), true))],
    ["a place that is no number", (r) => r.setFloat32(MOTION_CAMERA_BYTES + 16, NaN, true)],
    ["a place far beyond", (r) => r.setFloat32(MOTION_CAMERA_BYTES + 16, 1e9, true)],
    ["a camera that looks nowhere", (r) => [4, 5, 6].forEach((i) => r.setFloat64(i * 8, 0, true))],
    ["a camera without an angle", (r) => r.setFloat64(10 * 8, 0, true)],
  ])("is damaged and does not start the picture program again and again: %s", async (_, change) => {
    const { root, id } = await pausedAt(1), path = join(root, id, "motion.bin"), json = join(root, id, "film.json");
    const motion = new Uint8Array(await fsp.readFile(path)), view = new DataView(motion.buffer), each = (motion.byteLength - 24) / COUNT;
    expect(Number.isInteger(each)).toBe(true);
    change(new DataView(motion.buffer, view.byteOffset + 24 + each, each));
    await fsp.writeFile(path, motion);
    const description = JSON.parse(await fsp.readFile(json, "utf8")) as { motion: object };
    await fsp.writeFile(json, JSON.stringify({ ...description, motion: { bytes: motion.byteLength, sha256: createHash("sha256").update(motion).digest("hex") } }));
    const program = new ScriptedProgram(), d = desk(root, program.make);
    // What the real one says to such a message.
    program.before = () => Promise.reject(new FilmProgramError("internal", "bad_message"));
    await d.service.list();
    await d.service.resume(id);
    await still(d, id);
    expect(program.opened).toBe(0);
    expect(d.film(id)).toMatchObject({ phase: "paused", done: 1, rest: "damaged", failure: { reason: "damaged" } });
  });
});
