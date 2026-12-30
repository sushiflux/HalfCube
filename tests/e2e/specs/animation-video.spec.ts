// A video of an animation in the real program: the window, the pictures in the finished file (number, times, order, colours beside the visible view, text and
// fading), ending it early at every moment, a lost graphics device, a document that changes meanwhile, no encoder, and what can be chosen.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { deviation, END, keepDrawn, openVideoScene, programPicture } from "../support/animation-video.ts";
import { snapshot } from "../support/connected-cabinet.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, test, type FilesHarness } from "../support/files.ts";
import { backendLabel, command, look, openScene, renderers } from "../support/inspect.ts";
import { NIGHTSTAND_BODIES, nightstand } from "../support/manual-device.ts";
import { differenceOf, encodePng, type Image } from "../support/png.ts";
import { decodeVideo, readMp4 } from "../support/video.ts";

const SHOTS = process.env.HALFCUBE_ANIMATION_SHOTS;
async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // The window has come in completely.
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const stage = (page: Page) => page.getByTestId("video-dialog");
/** The pictures of the animation at 30 per second: the last one is its end. */
const PICTURES = (END * 30) / 1000 + 1;

async function openWindow(page: Page, size = "1280x720"): Promise<void> {
  await page.getByTestId("video-button").click();
  await expect(stage(page)).toHaveAttribute("data-stage", "choice");
  await page.getByTestId(`video-size-${size}`).click();
}

/** Chooses a file that exists already ("OLD") and begins. */
async function start(page: Page, files: FilesHarness, name: string): Promise<string> {
  const path = files.path(name);
  writeFileSync(path, "OLD");
  await files.answerSave(path);
  await page.getByTestId("video-start").click();
  return path;
}

async function make(page: Page, files: FilesHarness, name: string): Promise<string> {
  const path = await start(page, files, name);
  await expect(stage(page)).toHaveAttribute("data-stage", "saved", { timeout: 120_000 });
  return path;
}

const progress = async (page: Page): Promise<number> => Number(await page.getByRole("progressbar").getAttribute("aria-valuenow"));

/** The old file is there as it was, and nothing beside it. */
async function expectOnlyOld(files: FilesHarness, name: string): Promise<void> {
  await expect.poll(() => readdirSync(files.dir)).toEqual([name]);
  expect(readFileSync(files.path(name), "utf8")).toBe("OLD");
}

interface Hooks {
  __halfcube: { pictureView?: { viewport: { debugLoseGraphics(): Promise<unknown> } } };
}

for (const renderer of renderers) {
  test(`the video shows every picture of the animation as the program does (${backendLabel(renderer)})`, async ({ app, files }) => {
    test.setTimeout(240_000);
    const { page } = await openVideoScene(app, { renderer });
    await openWindow(page);
    await shot(page, `choice-${renderer}`);
    const drawn = await keepDrawn(page, [0, PICTURES - 1]);
    const path = await make(page, files, "Auf.mp4");
    expect(readdirSync(files.dir)).toEqual(["Auf.mp4"]);
    await shot(page, `saved-${renderer}`);
    // The keyboard goes on where the video ended.
    await expect(page.getByTestId("video-done")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(stage(page)).toHaveCount(0);

    const video = readMp4(path);
    expect([video.width, video.height, video.samples.length, video.timescale / video.delta]).toEqual([1280, 720, PICTURES, 30]);
    expect(video.duration).toBeCloseTo(PICTURES / 30, 6);
    const moments = [0, 9, 18, 27, PICTURES - 1];
    const { times, images } = await decodeVideo(page, video, Array.from({ length: PICTURES }, (_, i) => i));
    expect(times.map((t) => Math.round(t * 30))).toEqual(Array.from({ length: PICTURES }, (_, i) => i));
    // The door moves in every picture up to its end, the drawer after it: none is there twice.
    for (let i = 1; i < PICTURES - 1; i++) expect(differenceOf(images.get(i - 1)!, images.get(i)!).pixels, `picture ${i}`).toBeGreaterThan(0);

    const measured = [];
    // At the start and at the end no text lies over the picture: there it is the rest image of the view, every effect of every sample included.
    const [first, end] = await drawn();
    for (const index of moments) {
      const program = await programPicture(page, (index * 1000) / 30);
      const own = index === 0 ? first : index === PICTURES - 1 ? end : null;
      if (own) expect(differenceOf(program, own).largest, `picture ${index} as it is drawn`).toBeLessThanOrEqual(1);
      const coded = deviation(program, images.get(index)!);
      if (SHOTS) {
        // The program above the video.
        const { width, height } = program;
        writeFileSync(join(SHOTS, `picture-${renderer}-${index}.png`), encodePng({ width, height: height * 2, data: Buffer.concat([program.data, images.get(index)!.data]) }));
      }
      measured.push({ index, ...coded });
      // A neighbour is further away than the picture of this very moment.
      if (index > 0 && index < PICTURES - 1) expect(coded.far, `picture ${index}`).toBeLessThan(deviation(program, images.get(index + 2)!).far);
    }
    test.info().annotations.push({ type: "deviation", description: JSON.stringify(measured) });
    console.log(renderer, JSON.stringify(measured));
    for (const m of measured) {
      expect(m.flatMax, JSON.stringify(m)).toBeLessThanOrEqual(24);
      expect(m.flatMean, JSON.stringify(m)).toBeLessThan(2);
      expect(m.far, JSON.stringify(m)).toBeLessThan(0.01);
    }
    expect(app.errors).toEqual([]);
  });
}

// Without the graphics card the browser engine keeps canvases in main memory, and its encoders make other pictures of those: too bright ones from the graphics card,
// and none that can be used from the processor.
for (const [encoder, switches] of [["hardware", []], ["software", ["--disable-accelerated-video-encode"]]] as const) {
  const slow = test.extend<object, { electronHandle: LaunchedElectron }>({
    electronHandle: [
      // eslint-disable-next-line no-empty-pattern
      async ({}, provide) => {
        const launched = await launchElectron({ language: "en", colorMode: "light", args: ["--disable-accelerated-2d-canvas", ...switches] });
        await provide(launched);
        await launched.close();
      },
      { scope: "worker" },
    ],
  });
  slow(`the video has the colours of the program where canvases are not on the graphics card (${encoder} encoder)`, async ({ app, files }) => {
    slow.setTimeout(240_000);
    const { page } = await openVideoScene(app);
    await openWindow(page);
    const video = readMp4(await make(page, files, "Auf.mp4"));
    await page.getByTestId("video-done").click();
    const { images } = await decodeVideo(page, video, [0, PICTURES - 1]);
    for (const index of [0, PICTURES - 1]) {
      const measured = deviation(await programPicture(page, (index * 1000) / 30), images.get(index)!);
      console.log(encoder, index, JSON.stringify(measured));
      expect(measured.flatMean, JSON.stringify(measured)).toBeLessThan(3);
      expect(measured.far, JSON.stringify(measured)).toBeLessThan(0.01);
    }
    expect(app.errors).toEqual([]);
  });
}

test("ending it early at the start, in the middle and at the end leaves no part file, the older file and a program that works", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = await openVideoScene(app);
  await openWindow(page, "1920x1080");
  await page.getByTestId("video-fps-60").click();

  // The save dialog is cancelled: nothing begins.
  await files.answerSave(null);
  await page.getByTestId("video-start").click();
  await expect(page.getByTestId("video-start")).toBeEnabled();
  await expect(stage(page)).toHaveAttribute("data-stage", "choice");

  for (const [name, from] of [["start.mp4", 0], ["middle.mp4", 40], ["end.mp4", 90]] as const) {
    await start(page, files, name);
    await expect(stage(page)).toHaveAttribute("data-stage", "running");
    await expect.poll(() => progress(page), { intervals: [10], timeout: 60_000 }).toBeGreaterThanOrEqual(from);
    if (from === 40) await shot(page, "running");
    await page.getByTestId("video-stop").click();
    await expect(stage(page)).toHaveAttribute("data-stage", "choice");
    await expect(page.getByTestId("status-message")).toContainText("Es wurde kein Video gespeichert");
    await expectOnlyOld(files, name);

    rmSync(files.path(name));
  }

  // Esc asks first; going on is possible, and the window stays in front.
  await start(page, files, "esc.mp4");
  await expect.poll(() => progress(page), { intervals: [10] }).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog");
  await expect(question).toBeVisible();
  await shot(page, "asked");
  await question.getByRole("button", { name: "Weitermachen" }).click();
  await expect(stage(page)).toHaveAttribute("data-stage", "running");
  await page.keyboard.press("Escape");
  await question.getByRole("button", { name: "Video abbrechen" }).click();
  await expect(stage(page)).toHaveAttribute("data-stage", "choice");
  await expectOnlyOld(files, "esc.mp4");
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

for (const renderer of renderers) {
  test(`the graphics device goes: a reason with its code, no part file, and the next video is made (${backendLabel(renderer)})`, async ({ app, files }) => {
    test.setTimeout(240_000);
    const { page } = await openVideoScene(app, { renderer });
    await openWindow(page, "1920x1080");
    await page.getByTestId("video-fps-60").click();
    await start(page, files, "a.mp4");
    await expect.poll(() => progress(page), { intervals: [10], timeout: 60_000 }).toBeGreaterThan(10);
    await page.evaluate(() => void (window as unknown as Hooks).__halfcube.pictureView!.viewport.debugLoseGraphics().catch(() => undefined));
    await expect(stage(page)).toHaveAttribute("data-stage", "failed", { timeout: 30_000 });
    await expect(page.getByTestId("video-error")).toContainText("HC-VIDEO-013");
    await expectOnlyOld(files, "a.mp4");
    await shot(page, `failed-${renderer}`);
    await page.getByTestId("video-again").click();
    await page.getByTestId("video-size-1280x720").click();
    await page.getByTestId("video-fps-30").click();
    expect(readMp4(await make(page, files, "a.mp4")).samples).toHaveLength(PICTURES);
  });
}

test("a document that changes while the video is made does not change it", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page, drawer, animation } = await openVideoScene(app);
  await openWindow(page);
  const before = readMp4(await make(page, files, "before.mp4"));
  await page.getByTestId("video-done").click();
  await openWindow(page);
  const path = await start(page, files, "during.mp4");
  await expect(stage(page)).toHaveAttribute("data-stage", "running");
  // Commands from elsewhere: the drawer's movement is gone, the plinth is invisible, the text is another one.
  const moves = (await snapshot(page)).animations!.find((a) => a.id === animation)!.moves;
  await command(page, "animation.deleteMove", { move: moves.find((m) => m.kind === "joint" && m.joint === drawer)!.id });
  await command(page, "animation.changeMove", { move: moves.find((m) => m.kind === "text")!.id, text: "Etwas anderes" });
  expect(await stage(page).getAttribute("data-stage"), "the changes came while the video was made").toBe("running");
  await expect(stage(page)).toHaveAttribute("data-stage", "saved", { timeout: 120_000 });
  const during = readMp4(path);
  expect(during.samples).toHaveLength(PICTURES);
  const wanted = [15, PICTURES - 1];
  const [a, b] = [await decodeVideo(page, before, wanted), await decodeVideo(page, during, wanted)];
  for (const i of wanted) expect(deviation(a.images.get(i) as Image, b.images.get(i) as Image).far, `picture ${i}`).toBeLessThan(0.0005);
});

/** What the test below does with the view of the pictures, once the video has drawn all of them. */
interface ManyHooks {
  __halfcube: { pictureView?: { draw(moment: unknown, read: (canvas: HTMLCanvasElement) => void): Promise<void>; viewport: ManyView } };
  __many?: Compared[];
}
interface ManyView {
  setBatchFrom(bodies: number): void;
  batchInfo(): { bodies: number; faces: number; edges: number };
  setDisplayStyle(style: string): void;
  setAnalysis(content: unknown): void;
}
interface Compared {
  what: string;
  picture: number;
  faces: number;
  edges: number;
  max: number;
  mean: number;
  strong: number;
}

for (const renderer of renderers) {
  test(`many moving parts, merged for the video, give the pictures they give one by one (${backendLabel(renderer)})`, async ({ app, files }) => {
    test.setTimeout(400_000);
    const { page } = app;
    const cdp = await page.context().newCDPSession(page);
    const CABINETS = 7, one = nightstand("de");
    const occurrences = Array.from({ length: CABINETS }).flatMap((_, i) =>
      (one.occurrences ?? []).map((o): typeof o => ({ ...o, id: `${o.id}x${i}`, place: { ...o.place!, move: { x: (i % 4) * 600, y: Math.floor(i / 4) * 700, z: 0 } } })),
    );
    await openScene(app, cdp, { ...one, occurrences }, NIGHTSTAND_BODIES, { lang: "de", scale: 1, renderer, size: { width: 1560, height: 1088 } });
    await look(page, [900, 350, 300], [0.55, -1, 0.6], 4200);
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-animation").click();
    await command(page, "animation.create", { name: "Alle", moves: [{ kind: "explode", to: 1, start: 0, duration: 600 }, { kind: "turntable", by: 60, start: 0, duration: 600 }, { kind: "fade", target: "b7", hidden: true, start: 200, duration: 300 }] });
    // When the last picture is done, the same moments are drawn again: in a row with the bodies merged, and the compared ones once more body by body.
    await page.evaluate((last) => {
      const w = window as unknown as ManyHooks, moments: unknown[] = [], compared = [3, 9, 12, last];
      let view: ManyHooks["__halfcube"]["pictureView"];
      Object.defineProperty(w.__halfcube, "pictureView", {
        configurable: true,
        get: () => view,
        set: (made: NonNullable<typeof view>) => {
          view = made;
          const draw = made.draw.bind(made), v = made.viewport;
          const pixels = async (moment: unknown): Promise<ImageData> => {
            let data: ImageData | undefined;
            await draw(moment, (canvas) => {
              const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d", { willReadFrequently: true })!;
              copy.drawImage(canvas, 0, 0);
              data = copy.getImageData(0, 0, canvas.width, canvas.height);
            });
            return data!;
          };
          const compare = async (what: string): Promise<Compared[]> => {
            const merged = new Map<number, { data: ImageData; faces: number; edges: number }>(), out: Compared[] = [];
            v.setBatchFrom(64);
            for (const [i, m] of moments.entries()) {
              const data = await pixels(m);
              if (compared.includes(i)) merged.set(i, { data, ...v.batchInfo() });
            }
            v.setBatchFrom(Infinity);
            for (const [picture, { data: { data: a }, faces, edges }] of merged) {
              const b = (await pixels(moments[picture])).data;
              let max = 0, sum = 0, strong = 0;
              for (let k = 0; k < a.length; k += 4) {
                const d = Math.max(Math.abs(a[k]! - b[k]!), Math.abs(a[k + 1]! - b[k + 1]!), Math.abs(a[k + 2]! - b[k + 2]!));
                max = Math.max(max, d);
                sum += d;
                if (d > 8) strong++;
              }
              out.push({ what, picture, faces, edges, max, mean: sum / (a.length / 4), strong });
            }
            return out;
          };
          made.draw = async (moment, read) => {
            await draw(moment, read);
            if (moments.push(moment) <= last) return;
            const all: Compared[] = [];
            for (const style of ["shadedEdges", "shaded", "wireframeVisible", "shadedHidden"]) {
              v.setDisplayStyle(style);
              all.push(...(await compare(style)));
            }
            v.setDisplayStyle("shadedEdges");
            // The plane cuts bodies that move through it.
            const bodies = [...(moment as { places: ReadonlyMap<string, unknown> }).places.keys()];
            v.setAnalysis({ surfaces: [], combs: [], sections: [{ key: "s", bodies, point: [900, 350, 300], normal: [0, 1, 0], showCap: true }] });
            all.push(...(await compare("section")));
            w.__many = all;
          };
        },
      });
    }, 18);
    await openWindow(page);
    const path = await start(page, files, "many.mp4");
    await expect(stage(page)).toHaveAttribute("data-stage", "saved", { timeout: 300_000 });
    expect(readMp4(path).samples).toHaveLength(19);
    const all = (await page.evaluate(() => (window as unknown as ManyHooks).__many))!;
    for (const c of all) console.log(`[many] ${JSON.stringify(c)}`);
    expect(all).toHaveLength(20);
    const bodies = CABINETS * NIGHTSTAND_BODIES;
    for (const { what, picture, faces, strong } of all) {
      // The fading boards are drawn alone, and hidden lines keep moving bodies out.
      if (what !== "shadedHidden") expect(faces, `${what}, picture ${picture}: the moving bodies are merged`).toBeGreaterThan(bodies * 0.8);
      // Where lines cross, their soft rims are laid over each other in another order: single pixels differ.
      expect(strong, `${what}, picture ${picture}`).toBeLessThanOrEqual(1280 * 720 * 0.0002);
    }
  });
}

test("what can be chosen: 60 per second not in the largest size, all animations in a row, and no encoder is said with its code", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page, door } = await openVideoScene(app, { lang: "en", size: { width: 960, height: 700 } });
  await openWindow(page, "1920x1080");
  await page.getByTestId("video-fps-60").click();
  await page.getByTestId("video-size-3840x2160").click();
  await expect(page.getByTestId("video-fps-60")).toBeDisabled();
  await expect(page.getByTestId("video-fps-30")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("video-size-1920x1080").click();
  await expect(page.getByTestId("video-fps-60")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("video-content-all")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveCount(0);

  const second = (await command(page, "animation.create", { name: "Zu", moves: [{ kind: "joint", target: door, to: 45, start: 0, duration: 400 }] })) as { animation: { id: string } };
  expect(second.animation.id).toBeTruthy();
  await openWindow(page);
  await page.getByTestId("video-fps-30").click();
  await page.getByTestId("video-content-all").click();
  const { samples } = readMp4(await make(page, files, "all.mp4"));
  // The first ends with the door open, the second begins closed.
  expect(samples).toHaveLength(PICTURES + 13);
  await page.getByTestId("video-done").click();

  await page.evaluate(() => {
    VideoEncoder.isConfigSupported = (config) => Promise.resolve({ supported: false, config });
  });
  await openWindow(page);
  await start(page, files, "none.mp4");
  await expect(page.getByTestId("video-error")).toContainText("HC-VIDEO-010", { timeout: 30_000 });
  expect(existsSync(files.path("none.mp4"))).toBe(true);
  expect(readFileSync(files.path("none.mp4"), "utf8")).toBe("OLD");
  await shot(page, "no-encoder-960");
});
