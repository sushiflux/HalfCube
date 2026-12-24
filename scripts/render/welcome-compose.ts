// Lays the photograph of the 3D view and the calculated picture over each other and cuts them at 45 degrees, in a page of a browser without a window: its
// canvas writes WebP with transparency. Beside the model the picture runs out into nothing, so the colours of every theme show.
import type { Browser } from "playwright-core";
import type { GroundPair, ViewPhotos } from "./welcome-view.ts";

export interface Sheet {
  look: "light" | "dark";
  width: number;
  height: number;
  /** The calculated picture (PNG with transparency). */
  picture: Buffer;
  /** The 3D view from the same place: the model is taken from `bare`, the ground around it from `whole`. The two may have different looks. */
  view: ViewPhotos;
}

/** The colour of the cut: the one of the logo, on a light and on a dark dialog. */
const CUT_COLOR = { light: "#1f75ae", dark: "#4cd1e0" };
/** Where the cut crosses the picture: the point in its middle, as parts of width and height. */
const CUT = { x: 0.5, y: 0.5 };
const QUALITY = 0.9;
/** Over this many pixels the ground runs out at the edges of the picture. */
const FADE = 170;
/** The same for the grid of the view, which is finer and would hardly be seen in the narrow strip beside the model. */
const GRID_FADE = 70;
/** The grid of the view runs out towards its horizon and towards the eye: from nothing to all of it, as parts of the height. */
const GRID = { far: [0.42, 0.58], near: [0.92, 0.78] };

export async function compose(browser: Browser, { picture, view, ...rest }: Sheet): Promise<{ webp: Buffer; png: Buffer }> {
  const page = await browser.newPage();
  const url = (png: Buffer): string => `data:image/png;base64,${png.toString("base64")}`;
  const pair = ({ black, white }: GroundPair): { black: string; white: string } => ({ black: url(black), white: url(white) });
  try {
    const answer = await page.evaluate(paint, {
      ...rest, picture: url(picture), whole: pair(view.whole), bare: pair(view.bare),
      cutColor: CUT_COLOR[rest.look], cut: CUT, fade: FADE, gridFade: GRID_FADE, grid: GRID, quality: QUALITY,
    });
    return { webp: Buffer.from(answer.webp, "base64"), png: Buffer.from(answer.png, "base64") };
  } finally {
    await page.close();
  }
}

interface PaintInput extends Pick<Sheet, "width" | "height"> {
  picture: string;
  whole: { black: string; white: string };
  bare: { black: string; white: string };
  cutColor: string;
  cut: typeof CUT;
  fade: number;
  gridFade: number;
  grid: typeof GRID;
  quality: number;
}

/** Runs in the page. */
async function paint(s: PaintInput): Promise<{ webp: string; png: string }> {
  const { width: w, height: h } = s;
  const canvas = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return [c, c.getContext("2d")!];
  };
  const image = async (src: string): Promise<HTMLImageElement> => {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (img.width !== w || img.height !== h) throw new Error(`A picture has ${img.width} x ${img.height} pixels instead of ${w} x ${h}.`);
    return img;
  };
  // What is different on white and on black is how much of the ground shows through.
  const cutOut = async ({ black, white }: { black: string; white: string }): Promise<HTMLCanvasElement> => {
    const [c, g] = canvas();
    const pixels = async (src: string): Promise<ImageData> => { g.drawImage(await image(src), 0, 0); return g.getImageData(0, 0, w, h); };
    const on = await pixels(black), other = await pixels(white);
    for (let i = 0; i < on.data.length; i += 4) {
      let through = 0;
      for (let k = 0; k < 3; k++) through += (other.data[i + k] - on.data[i + k]) / 765;
      const alpha = Math.min(1, Math.max(0, 1 - through));
      for (let k = 0; k < 3; k++) on.data[i + k] = alpha > 0 ? on.data[i + k] / alpha : 0;
      on.data[i + 3] = alpha * 255;
    }
    g.putImageData(on, 0, 0);
    return c;
  };
  const model = await cutOut(s.bare);
  // The ground runs out before the picture ends; the model itself keeps every pixel.
  type Run = [number, number, number, number];
  const ends = (over: number): Run[] => [[0, 0, over, 0], [w, 0, w - over, 0], [0, h, 0, h - over]];
  const grounded = (whole: CanvasImageSource, own: CanvasImageSource, fades: Run[]): HTMLCanvasElement => {
    const [c, g] = canvas();
    g.drawImage(whole, 0, 0);
    g.globalCompositeOperation = "destination-in";
    for (const [x0, y0, x1, y1] of fades) {
      const run = g.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i <= 8; i++) run.addColorStop(i / 8, `rgb(0 0 0 / ${(1 - Math.cos((Math.PI * i) / 8)) / 2})`);
      g.fillStyle = run;
      g.fillRect(0, 0, w, h);
    }
    // Only what is beside the model: the edges of another look would shine out from under its outline.
    g.globalCompositeOperation = "destination-out";
    g.drawImage(own, 0, 0);
    g.globalCompositeOperation = "lighter";
    g.drawImage(own, 0, 0);
    return c;
  };
  const photo = await image(s.picture);
  const [body, bg] = canvas();
  bg.drawImage(photo, 0, 0);
  bg.globalCompositeOperation = "destination-in";
  bg.drawImage(model, 0, 0);

  // The half plane beside the cut; the cut runs from the lower left to the upper right.
  const cx = s.cut.x * w, cy = s.cut.y * h, far = w + h;
  const [result, g] = canvas();
  const half = (side: -1 | 1, content: HTMLCanvasElement): void => {
    g.save();
    g.beginPath();
    g.moveTo(cx - far, cy + far); g.lineTo(cx + far, cy - far); g.lineTo(cx + far + side * 2 * far, cy - far + side * 2 * far); g.lineTo(cx - far + side * 2 * far, cy + far + side * 2 * far);
    g.closePath();
    g.clip();
    g.drawImage(content, 0, 0);
    g.restore();
  };
  half(1, grounded(photo, body, ends(s.fade)));
  half(-1, grounded(await cutOut(s.whole), model, [...ends(s.gridFade), ...[s.grid.far, s.grid.near].map(([none, all]): Run => [0, none * h, 0, all * h])]));

  // The cut itself: from edge to edge of the model and a little further.
  const shape = model.getContext("2d")!.getImageData(0, 0, w, h).data;
  const inside = (t: number): boolean => {
    const x = Math.round(cx + t), y = Math.round(cy - t);
    return x >= 0 && y >= 0 && x < w && y < h && shape[(y * w + x) * 4 + 3] > 127;
  };
  let from = Infinity, to = -Infinity;
  for (let t = -far; t < far; t++) if (inside(t)) { from = Math.min(from, t); to = Math.max(to, t); }
  g.strokeStyle = s.cutColor;
  g.lineCap = "round";
  g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(cx + from - 26, cy - from + 26); g.lineTo(cx + to + 26, cy - to - 26); g.stroke();
  const base64 = (type: string, quality?: number): string => result.toDataURL(type, quality).split(",")[1];
  return { webp: base64("image/webp", s.quality), png: base64("image/png") };
}
