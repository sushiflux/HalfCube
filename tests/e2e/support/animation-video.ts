// The bedside cabinet with a short animation (door, drawer, a text, a part that fades) in the animation workspace, and the pictures of the visible view to compare
// a video with.
import type { CDPSession, Page } from "@playwright/test";
import { connectCabinet } from "./connected-cabinet.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { command, look, openScene, type OpenInspect } from "./inspect.ts";
import { NIGHTSTAND_BODIES, nightstand } from "./manual-device.ts";
import { decodePng, type Image } from "./png.ts";

export const TEXT = "Tür und Schublade gehen auf";
/** The end of the animation, ms: at 30 pictures per second it falls on a picture. */
export const END = 1200;

export interface VideoScene {
  page: Page;
  cdp: CDPSession;
  door: string;
  drawer: string;
  animation: string;
}

/** `size`: the page; by default the 3D view of the animation workspace is exactly 1280 x 720 in it. */
export async function openVideoScene(app: AppUnderTest, o: OpenInspect = {}): Promise<VideoScene> {
  const { page } = app;
  const cdp = await page.context().newCDPSession(page);
  const size = o.size ?? { width: 1560, height: 1088 };
  await openScene(app, cdp, nightstand(o.lang === undefined || o.lang === "de" ? "de" : "en"), NIGHTSTAND_BODIES, { lang: "de", scale: 1, ...o, size: { width: 1560, height: 1088 } });
  await look(page, [-60, -200, 300], [0.55, -1, 0.45], 1900);
  const { door, drawer } = await connectCabinet(page);
  await page.keyboard.press("Escape");
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-animation").click();
  const made = await command(page, "animation.create", {
    name: "Auf",
    moves: [
      { kind: "joint", target: door, to: 90, start: 0, duration: 900 },
      { kind: "joint", target: drawer, to: 200, start: 300, duration: 900 },
      { kind: "text", text: TEXT, start: 0, duration: 1000 },
      { kind: "fade", target: "b7", hidden: true, start: 400, duration: 800 },
    ],
  });
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: o.scale ?? 1, mobile: false });
  if (!o.size) {
    const box = (await page.getByTestId("viewport-host").boundingBox())!;
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: size.width + 1280 - box.width, height: size.height + 720 - box.height, deviceScaleFactor: o.scale ?? 1, mobile: false });
    await expect.poll(async () => { const b = (await page.getByTestId("viewport-host").boundingBox())!; return [b.width, b.height]; }).toEqual([1280, 720]);
  }
  return { page, cdp, door, drawer, animation: (made as { animation: { id: string } }).animation.id };
}

interface Hooks {
  __halfcube: {
    animation: { player: { seek(time: number): void } };
    viewport: { setGridVisible(on: boolean): void; setOriginVisible(on: boolean): void; whenIdle(): Promise<void>; restInfo(): { moving: boolean; waiting: boolean; pipeline: boolean; samplesDone: number; frames: number } };
  };
}

/** The visible view at this moment of the shown animation, finished and without what does not belong to a picture of the model. */
export async function programPicture(page: Page, time: number): Promise<Image> {
  await page.mouse.move(2, 2);
  await page.evaluate((t) => {
    const h = (window as unknown as Hooks).__halfcube;
    h.viewport.setGridVisible(false);
    h.viewport.setOriginVisible(false);
    h.animation.player.seek(t);
  }, time);
  await page.waitForTimeout(300);
  await page.waitForFunction(() => {
    const i = (window as unknown as Hooks).__halfcube.viewport.restInfo();
    return !i.moving && !i.waiting && (!i.pipeline || i.samplesDone >= i.frames);
  });
  // A sheet made by script: the page takes no style from outside. The rest of the window comes back afterwards.
  const only = (on: boolean): Promise<void> =>
    page.evaluate((set) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("* { visibility: hidden !important; transition: none !important } [data-testid=viewport-host], [data-viewport-canvas], [data-testid=animation-text], [data-testid=animation-text] * { visibility: visible !important }");
      document.adoptedStyleSheets = set ? [...document.adoptedStyleSheets, sheet] : document.adoptedStyleSheets.slice(0, -1);
    }, on);
  await only(true);
  try {
    return decodePng(await page.getByTestId("viewport-host").screenshot());
  } finally {
    await only(false);
  }
}

/** Keeps some pictures of the next video as they are drawn, before the text is laid over them and the encoder gets them. Call it before the video begins. */
export async function keepDrawn(page: Page, pictures: readonly number[]): Promise<() => Promise<Image[]>> {
  type View = { draw(moment: unknown, read: (canvas: HTMLCanvasElement) => void): Promise<void> };
  type Kept = { __halfcube: { pictureView?: View }; __kept?: string[] };
  await page.evaluate((wanted) => {
    const w = window as unknown as Kept, kept: string[] = (w.__kept = []);
    let view: View | undefined;
    Object.defineProperty(w.__halfcube, "pictureView", {
      configurable: true,
      get: () => view,
      set: (made: View) => {
        view = made;
        const draw = made.draw.bind(made);
        let picture = 0;
        made.draw = (moment, read) => {
          const at = wanted.indexOf(picture++);
          return draw(moment, (canvas) => {
            read(canvas);
            if (at < 0) return;
            const copy = document.createElement("canvas");
            copy.width = canvas.width;
            copy.height = canvas.height;
            copy.getContext("2d")!.drawImage(canvas, 0, 0);
            kept[at] = copy.toDataURL("image/png");
          });
        };
      },
    });
  }, [...pictures]);
  return async () => (await page.evaluate(() => (window as unknown as Kept).__kept!)).map((url) => decodePng(Buffer.from(url.split(",")[1]!, "base64")));
}

export interface Deviation {
  /** The largest and the usual difference of a channel in places of one colour (5 x 5 pixels that are alike in the program). */
  flatMax: number;
  flatMean: number;
  /** The share of all pixels, edges included, that differ by more than 24 in a channel. */
  far: number;
}

export function deviation(program: Image, video: Image): Deviation {
  const { width, height } = program;
  if (video.width !== width || video.height !== height) throw new Error(`${video.width} x ${video.height} is not ${width} x ${height}.`);
  const at = (i: Image, x: number, y: number, c: number): number => i.data[(y * width + x) * 4 + c]!;
  let flatMax = 0, sum = 0, flat = 0, far = 0;
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      let differs = 0, even = true;
      for (let c = 0; c < 3; c++) {
        const own = at(program, x, y, c);
        differs = Math.max(differs, Math.abs(own - at(video, x, y, c)));
        for (let dy = -2; even && dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(at(program, x + dx, y + dy, c) - own) > 1) even = false;
      }
      if (differs > 24) far++;
      if (even) {
        flat++;
        sum += differs;
        flatMax = Math.max(flatMax, differs);
      }
    }
  }
  return { flatMax, flatMean: sum / flat, far: far / ((width - 4) * (height - 4)) };
}
