// Films with real processes behind the real sandbox launcher: the stand-in program for everything that ends early, and Cycles, when it is there, for a short film whose
// light and ground stand still.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { MOTION_CAMERA_BYTES } from "../../../app/src/film/files.ts";
import { FilmProgram } from "../../../desktop/src/films/film-program.ts";
import type { FilmService } from "../../../desktop/src/films/film-service.ts";
import { RenderHost } from "../../../desktop/src/render-host.ts";
import type { RenderLocation } from "../../../desktop/src/render-path.ts";
import { describeUnless, nativeReleaseExe, nativeTestingExe } from "../engine/helpers/builds.ts";
import { processAlive } from "../engine/helpers/harness.ts";
import { begin, desk, filesOf, folder, litBoxesDoc, prepared, turntable } from "./helpers.ts";

const at = (dir: string, memory: number) => {
  const exe = join(dir, "halfcube-render.exe"), launcher = join(dir, "halfcube-engine-sandbox.exe");
  const missing = process.platform !== "win32" || !existsSync(exe) || !existsSync(launcher) ? `picture program missing (${exe})` : false;
  const located: RenderLocation = { ok: true, exe, source: "test", launcher: { exe: launcher, args: ["--program=render", `--memory-mb=${memory}`] } };
  const log: string[] = [];
  const program = () => new FilmProgram((createChannel) => new RenderHost({ locate: () => located, packaged: false, createChannel, log: (line) => log.push(line), pingIntervalMs: 200, pingTimeoutMs: 1500 }));
  return { missing, program, log } as const;
};
const standIn = at(join(dirname(dirname(nativeTestingExe)), "render-standin-tests"), 2048);
const cycles = at(process.env.HALFCUBE_RENDER_TEST_DIR ?? dirname(nativeReleaseExe), 6144);
const COUNT = 5;
/** The shortest turn, long enough to interrupt it. */
const LONG = 90;
const ended = (d: { service: FilmService; log: string[] }, wanted: string, ms = 20_000) =>
  vi.waitFor(async () => {
    const [film] = (await d.service.list()).films;
    expect(film?.phase, `${JSON.stringify(film?.failure)}\n${d.log.join("\n")}`).toBe(wanted);
    return film!;
  }, { timeout: ms, interval: 20 });

/** The pixels of a stored picture. */
function pixelsOf(png: Uint8Array): { width: number; height: number; rgb: Uint8Array } {
  const bytes = Buffer.from(png), width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), channels = bytes[25] === 6 ? 4 : 3;
  const data: Buffer[] = [];
  for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at) + 12) if (bytes.toString("latin1", at + 4, at + 8) === "IDAT") data.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(data)), row = width * channels, out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x < channels ? 0 : out[y * row + x - channels]!, b = y === 0 ? 0 : out[(y - 1) * row + x]!, c = x < channels || y === 0 ? 0 : out[(y - 1) * row + x - channels]!;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter!]!;
      out[y * row + x] = raw[y * (row + 1) + 1 + x]! + guess;
    }
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = out[i * channels + k]!;
  return { width, height, rgb };
}

afterEach(() => {
  delete process.env.HALFCUBE_TEST_RENDER;
});

describeUnless(standIn.missing, "a film with a real process", () => {
  it("is calculated in one process, which is gone afterwards", async () => {
    let started = 0;
    const d = desk(await folder(), () => (started++, standIn.program()));
    // The process id of the program is known a moment after that of its launcher.
    let pid = 0;
    const watch = setInterval(() => (pid = d.service.programPid ?? pid), 2);
    const id = await begin(d, filesOf(await prepared(), COUNT));
    expect(await ended(d, "finished")).toMatchObject({ done: COUNT, failure: null });
    clearInterval(watch);
    expect([started, pid > 0]).toEqual([1, true]);
    await vi.waitFor(() => expect(processAlive(pid)).toBe(false), 5000);
    const pictures = await Promise.all(Array.from({ length: COUNT }, async (_, i) => pixelsOf(((await d.service.picture(id, i)) as { bytes: Uint8Array }).bytes)));
    expect(new Set(pictures.map((p) => Buffer.from(p.rgb).toString("base64"))).size).toBe(COUNT);
  }, 30_000);

  it("has pictures in which everything has faded away", async () => {
    const files = filesOf(await prepared(), COUNT), view = new DataView(files.motion.buffer, files.motion.byteOffset, files.motion.byteLength), parts = view.getUint32(12, true);
    const start = 16 + 4 * parts, each = (files.motion.byteLength - start) / COUNT;
    for (let i = 0; i < parts; i++) view.setFloat32(start + each + MOTION_CAMERA_BYTES + i * 52, 0, true);
    const d = desk(await folder(), standIn.program), id = await begin(d, files);
    expect(await ended(d, "finished", 10_000)).toMatchObject({ done: COUNT, failure: null });
    const [full, empty] = await Promise.all([0, 1].map(async (i) => pixelsOf(((await d.service.picture(id, i)) as { bytes: Uint8Array }).bytes)));
    // Nothing but the background is left.
    const colours = (rgb: Uint8Array) => new Set(Array.from({ length: rgb.length / 3 }, (_, i) => rgb.subarray(i * 3, i * 3 + 3).join())).size;
    expect(colours(empty!.rgb)).toBeLessThan(colours(full!.rgb) / 4);
  }, 20_000);

  it("goes on at the same picture when the process is killed in the middle", async () => {
    const d = desk(await folder(), standIn.program);
    const id = await begin(d, filesOf(await prepared()));
    await vi.waitFor(() => expect(d.film(id).done).toBeGreaterThanOrEqual(3), { timeout: 20_000, interval: 1 });
    const pid = d.service.programPid!;
    process.kill(pid);
    const film = await ended(d, "finished", 40_000);
    expect(film).toMatchObject({ done: LONG, failure: null });
    expect(d.log.filter((line) => line.includes("attempt")).join("\n")).toMatch(/^film: picture \d+, attempt 1: crashed/);
  }, 70_000);

  it("a pause ends the process at once, and after a restart of the program the film goes on", async () => {
    const root = await folder(), first = desk(root, standIn.program);
    const id = await begin(first, filesOf(await prepared()));
    await vi.waitFor(() => expect(first.film(id).done).toBeGreaterThanOrEqual(3), { timeout: 20_000, interval: 1 });
    const pid = first.service.programPid!;
    // The way the program ends: nothing is waited for.
    first.service.kill();
    await vi.waitFor(() => expect(processAlive(pid)).toBe(false), 5000);
    await vi.waitFor(() => expect(first.service.running).toBe(false));
    const second = desk(root, standIn.program);
    const [film] = (await second.service.list()).films;
    expect(film).toMatchObject({ id, phase: "paused", failure: null });
    expect(film!.done).toBeGreaterThanOrEqual(3);
    expect(film!.done).toBeLessThan(LONG);
    expect(await second.service.resume(id)).toEqual({ ok: true });
    expect((await ended(second, "finished", 40_000)).done).toBe(LONG);
  }, 70_000);

  it.each([["crash", "crashed"], ["hang", "hang"], ["memory", "memory"]])("pauses when the program always ends with %s", async (behaviour, reason) => {
    process.env.HALFCUBE_TEST_RENDER = behaviour;
    const d = desk(await folder(), standIn.program);
    await begin(d, filesOf(await prepared(), COUNT));
    expect((await ended(d, "paused", 40_000)).failure).toMatchObject({ reason: "picture_failed", picture: 1, render: { reason } });
  }, 60_000);
});

describeUnless(cycles.missing, "a film with Cycles", () => {
  it("goes on when the program is killed in the middle, and makes the same pictures as without that", async () => {
    const film = filesOf(await prepared(), 8), sums: string[][] = [], crashed: unknown = expect.stringContaining("attempt 1: crashed");
    for (const kill of [false, true]) {
      const d = desk(await folder(), cycles.program, { pixelsOf: () => ({ width: 160, height: 90 }) });
      const id = await begin(d, film);
      const begun = vi.waitUntil(() => d.film(id).done >= 2, { timeout: 60_000, interval: 1 });
      if (kill) {
        await begun;
        process.kill(d.service.programPid!);
      }
      expect(await ended(d, "finished", 80_000)).toMatchObject({ done: 8, failure: null });
      // The lines themselves are compared, so a failure says what happened.
      expect(d.log.filter((line) => line.includes("attempt"))).toEqual(kill ? [crashed] : []);
      sums.push(await Promise.all(Array.from({ length: 8 }, async (_, i) => Buffer.from(((await d.service.picture(id, i)) as { bytes: Uint8Array }).bytes).toString("base64"))));
    }
    expect(sums[1]).toEqual(sums[0]);
  }, 180_000);

  it("a lamp of the user turns with the part and throws its light where it is", async () => {
    const d = desk(await folder(), cycles.program, { pixelsOf: () => ({ width: 160, height: 90 }) });
    const id = await begin(d, filesOf(await prepared(turntable({ quality: "standard", direction: "left" }, {}, litBoxesDoc())), 16));
    expect(await ended(d, "finished", 170_000)).toMatchObject({ done: 16, failure: null });
    // How far to the left the red light on the picture is, over all of it.
    const red = async (i: number): Promise<number> => {
      const { rgb } = pixelsOf(((await d.service.picture(id, i)) as { bytes: Uint8Array }).bytes);
      let [sum, all] = [0, 0];
      for (let p = 0; p < 160 * 90; p++) {
        const more = Math.max(0, rgb[p * 3]! - rgb[p * 3 + 1]! - 20);
        sum += more * (p % 160);
        all += more;
      }
      expect(all).toBeGreaterThan(1000);
      return sum / all;
    };
    const [first, last] = [await red(0), await red(15)];
    // A sixth of a turn to the left, in front of the axis.
    expect(first - last).toBeGreaterThan(8);
  }, 180_000);

  it("turns the part while floor and background stay as they are", async () => {
    const d = desk(await folder(), cycles.program, { pixelsOf: () => ({ width: 160, height: 90 }) });
    // Its first three pictures.
    const id = await begin(d, filesOf(await prepared(turntable({ quality: "standard" })), 3));
    const film = await ended(d, "finished", 170_000);
    expect(film).toMatchObject({ done: 3, failure: null });
    const [a, , b] = await Promise.all([0, 1, 2].map(async (i) => pixelsOf(((await d.service.picture(id, i)) as { bytes: Uint8Array }).bytes)));
    const differ = (x0: number, x1: number, y0: number, y1: number) => {
      let most = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(a!.rgb[(y * 160 + x) * 3 + k]! - b!.rgb[(y * 160 + x) * 3 + k]!));
      return most;
    };
    // The upper corners show the background and the far floor; the middle shows the part.
    expect(differ(0, 20, 0, 20)).toBeLessThanOrEqual(3);
    expect(differ(140, 160, 0, 20)).toBeLessThanOrEqual(3);
    expect(differ(40, 120, 20, 70)).toBeGreaterThan(10);
  }, 180_000);
});
