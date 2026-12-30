// Films out of rendered pictures in the real program with the stand-in picture program, driven through the model: a turn and an animation of 5 seconds become MP4 files
// that play right, the program can be closed in the middle and goes on after its next start, and nothing done to the project meanwhile gets into the film.
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { FilmState } from "../../../app/src/film/types.ts";
import type { FilmSettings } from "../../../app/src/film/settings.ts";
import { launchElectron } from "../support/electron-app.ts";
import { openVideoScene } from "../support/animation-video.ts";
import { expect, extrudeWithDialog, makeHarness, makeSketchWithRectangle, startMain, test } from "../support/files.ts";
import { command } from "../support/inspect.ts";
import type { Image } from "../support/png.ts";
import { decodeVideo, readMp4 } from "../support/video.ts";

interface Hooks {
  __halfcube: {
    animation: { source(): unknown };
    viewport: { getCameraPose(): unknown };
    model: {
      commands: { run(id: string, p?: object): Promise<{ ok: boolean; error?: { code: string } }> };
      films: {
        getState(): FilmState;
        choose(s: Partial<FilmSettings>): void;
        start(view: object): Promise<{ ok: boolean; film?: string }>;
        pause(id: string): Promise<{ ok: boolean }>;
        resume(id: string): Promise<{ ok: boolean }>;
        delete(id: string): Promise<{ ok: boolean }>;
        saveVideo(id: string, o: object): Promise<{ ok: boolean; name?: string }>;
        play(id: string, width?: number): { load(index: number): Promise<ImageBitmap>; close(): void };
      };
    };
  };
}

const state = (page: Page): Promise<FilmState> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.films.getState());
const film = async (page: Page) => (await state(page)).films[0]!;
const call = (page: Page, name: "pause" | "resume" | "delete", id: string) => page.evaluate(([n, i]) => (window as unknown as Hooks).__halfcube.model.films[n](i), [name, id] as const);
const start = (page: Page, settings: Partial<FilmSettings>) =>
  page.evaluate((s) => {
    const { model, viewport, animation } = (window as unknown as Hooks).__halfcube;
    model.films.choose(s);
    return model.films.start({ pose: viewport.getCameraPose(), project: "Regal", ...(s.kind === "animation" ? { motion: animation.source() } : {}) });
  }, settings);
const save = (page: Page, id: string) => page.evaluate((i) => (window as unknown as Hooks).__halfcube.model.films.saveVideo(i, { suggestedName: "Film" }).then(({ ok, name }) => ({ ok, name })), id);
const finished = (page: Page) => expect.poll(async () => { const f = await film(page); return f.failure ?? f.phase; }, { timeout: 200_000 }).toBe("finished");
/** Pixels that differ by more than the video changes them on its way. */
function changes(a: Image, b: Image): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(a.data[i + k]! - b.data[i + k]!) > 16)) n++;
  return n;
}

test("a turn of 5 seconds: closed in the middle, finished after the next start, saved as a video that goes round without a jump", async () => {
  test.setTimeout(300_000);
  const dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-film-"));
  const first = await launchElectron({ language: "en", userDataFolder: join(dir, "user") });
  let second: Awaited<ReturnType<typeof launchElectron>> | null = null;
  try {
    let page = await startMain(first, "en");
    await makeSketchWithRectangle(page, 40, 25);
    await extrudeWithDialog(page, "12.5");
    const started = await start(page, { kind: "turntable", quality: "draft", size: "hd", seconds: 5 });
    expect(started.ok).toBe(true);
    // The project goes on meanwhile, and a picture has to wait.
    expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("render.start", { quality: "draft", size: "small" }))).toMatchObject({ ok: false });
    await command(page, "edit.undo", {});
    await expect.poll(async () => (await film(page)).done, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
    await first.close();

    mkdirSync(join(dir, "user"), { recursive: true });
    second = await launchElectron({ language: "en", userDataFolder: join(dir, "user") });
    page = await startMain(second, "en");
    const files = await makeHarness(second.app, dir);
    await expect.poll(async () => (await state(page)).films.length).toBe(1);
    const back = await film(page);
    expect(back).toMatchObject({ id: started.film, phase: "paused", count: 150, failure: null, rest: "possible", project: "Regal" });
    expect(back.done).toBeGreaterThanOrEqual(3);

    // What is there already is a video of its own.
    const part = join(dir, "part.mp4");
    await files.answerSave(part);
    expect(await save(page, back.id)).toEqual({ ok: true, name: "part.mp4" });
    expect(readMp4(part).samples).toHaveLength(back.done);

    expect(await call(page, "resume", back.id)).toEqual({ ok: true });
    await finished(page);
    const path = join(dir, "turn.mp4");
    await files.answerSave(path);
    expect(await save(page, back.id)).toEqual({ ok: true, name: "turn.mp4" });
    const video = readMp4(path);
    expect([video.width, video.height, video.samples.length, video.timescale / video.delta]).toEqual([1280, 720, 150, 30]);
    const { images } = await decodeVideo(page, video, [0, 1, 148, 149]);
    const step = changes(images.get(0)!, images.get(1)!);
    expect(step).toBeGreaterThan(0);
    // From the last to the first it is one step like all others; half a turn away is something else.
    const around = changes(images.get(149)!, images.get(0)!), before = changes(images.get(148)!, images.get(149)!);
    expect(around / before).toBeGreaterThan(0.5);
    expect(around / before).toBeLessThan(2);
    // The colours are those of the stored pictures: on the floor, in its brightest place and everywhere on average, but for what the compression changes.
    const wanted = await page.evaluate(async (id) => {
      const playback = (window as unknown as Hooks).__halfcube.model.films.play(id), context = new OffscreenCanvas(1280, 720).getContext("2d")!;
      context.drawImage(await playback.load(0), 0, 0);
      playback.close();
      return Array.from(context.getImageData(0, 0, 1280, 720).data);
    }, back.id);
    const shownFirst = images.get(0)!.data;
    const mean = (data: ArrayLike<number>, k: number): number => {
      let n = 0;
      for (let i = k; i < data.length; i += 4) n += data[i]!;
      return n / (data.length / 4);
    };
    for (const k of [0, 1, 2]) expect(Math.abs(mean(shownFirst, k) - mean(wanted, k)), `colour channel ${k}`).toBeLessThan(3);
    // Camera, light and ground stand still: in the stored pictures, before the video is compressed, the lower third, where the shadow of the part does not reach,
    // is the same to the last bit all the way round.
    const ground = await page.evaluate(async (id) => {
      const playback = (window as unknown as Hooks).__halfcube.model.films.play(id), out: string[] = [];
      for (const index of [0, 37, 75, 149]) {
        const context = new OffscreenCanvas(1280, 240).getContext("2d")!;
        context.drawImage(await playback.load(index), 0, -480);
        const sum = await crypto.subtle.digest("SHA-256", context.getImageData(0, 0, 1280, 240).data);
        out.push(Array.from(new Uint8Array(sum)).join());
      }
      playback.close();
      return out;
    }, back.id);
    expect(new Set(ground).size).toBe(1);

    const shown = await page.evaluate(async (id) => {
      const playback = (window as unknown as Hooks).__halfcube.model.films.play(id, 320), { width, height } = await playback.load(149);
      playback.close();
      return [width, height];
    }, back.id);
    expect(shown).toEqual([320, 180]);

    expect(await call(page, "delete", back.id)).toEqual({ ok: true });
    expect((await state(page)).films).toEqual([]);
    const all = readdirSync(dir, { recursive: true }).map(String);
    expect(all.filter((name) => name.includes(back.id))).toEqual([]);
  } finally {
    await first.close().catch(() => undefined);
    await second?.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("an animation of 5 seconds, paused and gone on with: every picture is there, also where nothing moves, with the text over it", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page, door, animation } = await openVideoScene(app);
  const long = (await command(page, "animation.create", {
    name: "Lang",
    moves: [
      { kind: "joint", target: door, to: 90, start: 0, duration: 2000 },
      { kind: "text", text: "Tür auf", start: 1000, duration: 1000 },
      { kind: "fade", target: "b7", hidden: true, start: 3500, duration: 1500 },
    ],
  })) as unknown as { animation: { id: string } };
  expect(long.animation.id).not.toBe(animation);
  expect((await start(page, { kind: "animation", animation: long.animation.id, quality: "draft", size: "hd" })).ok).toBe(true);
  await expect.poll(async () => (await film(page)).done, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  const { id } = await film(page);
  expect(await call(page, "pause", id)).toEqual({ ok: true });
  expect((await film(page)).phase).toBe("paused");
  expect(await call(page, "resume", id)).toEqual({ ok: true });
  await finished(page);
  const { count } = await film(page);
  expect(count).toBe(151);
  const path = files.path("Lang.mp4");
  await files.answerSave(path);
  expect(await save(page, id)).toEqual({ ok: true, name: "Lang.mp4" });
  const video = readMp4(path);
  expect(video.samples).toHaveLength(count);
  expect(video.duration).toBeCloseTo(count / 30, 6);
  const { images } = await decodeVideo(page, video, [0, 20, 45, 75, 90, 120, count - 1]);
  const at = (i: number): Image => images.get(i)!;
  expect(changes(at(0), at(20))).toBeGreaterThan(500);
  // Between the door and the fading nothing moves, and that takes its time in the video too.
  const still = changes(at(75), at(90));
  expect(still).toBeLessThan(changes(at(45), at(75)) / 10);
  // The board is gone at the end. The stand-in draws what fades whole until then (that the picture program draws it half there: render-cycles.test.ts).
  expect(changes(at(120), at(count - 1)), `still ${still}`).toBeGreaterThan(Math.max(5000, 5 * still));
  expect(await call(page, "delete", id)).toEqual({ ok: true });
});
