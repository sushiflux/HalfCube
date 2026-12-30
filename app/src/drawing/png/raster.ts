// A sheet as a PNG picture: the same shapes as the SVG file (svg/shapes.ts), painted on a canvas strip by strip, so that a large sheet at a fine resolution needs no
// memory for the whole picture at once. White paper, the resolution written into the file. The canvas is given from outside: the worker hands in the browser's.
import { num } from "../pdf/syntax.ts";
import type { ShapeImage, SheetShape, SheetShapes } from "../svg/shapes.ts";
import { MAX_PICTURE_EXPORT_BYTES } from "../../files/export-types.ts";
import { channelsOf, PngWriter } from "./encode.ts";

export const PNG_DPIS = [150, 300, 600] as const;
export type PngDpi = (typeof PNG_DPIS)[number];

/**
 * The most points a picture may have. The program could paint more, strip by strip; the limit is for whoever opens the file, who holds all points at once
 * (3 to 4 bytes each). A0 at 300 dpi (139.5 million) is within it, A0 at 600 dpi (558 million) is not.
 */
export const MAX_PNG_PIXELS = 160_000_000;
/** A canvas is at most this wide. */
export const MAX_PNG_SIDE = 32_000;

export interface PngChoice {
  readonly dpi: PngDpi;
  readonly width: number;
  readonly height: number;
  /** Absent: it can be made. */
  readonly refused?: "tooManyPoints";
}

const MM_PER_INCH = 25.4;

export function pngSize(widthMm: number, heightMm: number, dpi: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round((widthMm / MM_PER_INCH) * dpi)), height: Math.max(1, Math.round((heightMm / MM_PER_INCH) * dpi)) };
}

const tooMany = (width: number, height: number): boolean => width * height > MAX_PNG_PIXELS || width > MAX_PNG_SIDE || height > MAX_PNG_SIDE;

/** The resolutions for a paper, with the points each would have and whether it can be made. */
export function pngChoices(widthMm: number, heightMm: number): PngChoice[] {
  return PNG_DPIS.map((dpi) => {
    const { width, height } = pngSize(widthMm, heightMm, dpi);
    return { dpi, width, height, ...(tooMany(width, height) ? { refused: "tooManyPoints" as const } : {}) };
  });
}

export class PngRefused extends Error {
  constructor(width: number, height: number) {
    super(`A picture of ${width} x ${height} points is larger than the program makes.`);
    this.name = "PngRefused";
  }
}

/** What of a canvas's 2D context is used. P: its path, I: its picture. */
export interface PaintContext<P, I> {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: "butt" | "round" | "square";
  lineJoin: "miter" | "round" | "bevel";
  miterLimit: number;
  setLineDash(segments: number[]): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  fill(path: P): void;
  stroke(path: P): void;
  drawImage(image: I, x: number, y: number, width: number, height: number): void;
  getImageData(x: number, y: number, width: number, height: number): { readonly data: Uint8ClampedArray };
}

export interface PaintEnv<P, I> {
  canvas(width: number, height: number): PaintContext<P, I>;
  path(d: string): P;
  picture(image: ShapeImage): Promise<I>;
}

/** Points of one strip, about: 16 MB of memory. */
const STRIP_POINTS = 4_000_000;
const LEAST_STRIP_ROWS = 64;

export interface PaintOptions {
  readonly onProgress?: (done: number, total: number) => void;
  readonly maxBytes?: number;
}

/** The PNG file of the shapes. Rejects with PngRefused for more points than the program makes, PngTooLarge for a file it would not save. */
export async function paintSheetPng<P, I>(art: SheetShapes, dpi: PngDpi, env: PaintEnv<P, I>, options: PaintOptions = {}): Promise<Uint8Array> {
  if (!PNG_DPIS.includes(dpi)) throw new RangeError(`No resolution of ${num(dpi)} dpi.`);
  const { width, height } = pngSize(art.width, art.height, dpi);
  if (tooMany(width, height)) throw new PngRefused(width, height);
  const scale = dpi / MM_PER_INCH;

  const pictures = new Map<string, I>();
  for (const shape of art.shapes) {
    if (shape.kind === "image" && !pictures.has(shape.image.checksum)) pictures.set(shape.image.checksum, await env.picture(shape.image));
  }
  // Without a picture the sheet is black and white and shades between, and one channel says it all.
  const colour = pictures.size > 0 ? "rgb" : "gray";
  const channels = channelsOf(colour);
  const stripRows = Math.min(height, Math.max(LEAST_STRIP_ROWS, Math.floor(STRIP_POINTS / width)));
  const context = env.canvas(width, stripRows);
  const writer = new PngWriter(width, height, colour, { dpi, maxBytes: options.maxBytes ?? MAX_PICTURE_EXPORT_BYTES });
  const paths = new Map<SheetShape, P>();
  const path = (shape: SheetShape & { readonly d: string }): P => {
    let made = paths.get(shape);
    if (made === undefined) paths.set(shape, (made = env.path(shape.d)));
    return made;
  };

  const strips = Math.ceil(height / stripRows);
  for (let strip = 0; strip < strips; strip++) {
    const top = strip * stripRows;
    const rows = Math.min(stripRows, height - top);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, stripRows);
    context.setTransform(scale, 0, 0, scale, 0, -top);
    // A shape outside of the strip is not painted; one point of room for the soft edges.
    const from = (top - 2) / scale;
    const to = (top + rows + 2) / scale;
    for (const shape of art.shapes) {
      if (shape.box.y1 < from || shape.box.y0 > to) continue;
      if (shape.kind === "image") context.drawImage(pictures.get(shape.image.checksum)!, shape.x, shape.y, shape.width, shape.height);
      else if (shape.kind === "fill") {
        context.fillStyle = "#000";
        context.fill(path(shape));
      } else {
        context.strokeStyle = "#000";
        context.lineWidth = shape.width;
        context.lineCap = shape.cap;
        context.lineJoin = shape.join;
        context.miterLimit = 4;
        context.setLineDash(shape.dash ? [...shape.dash] : []);
        context.stroke(path(shape));
      }
    }
    const { data } = context.getImageData(0, 0, width, rows);
    const out = new Uint8Array(width * rows * channels);
    if (channels === 1) for (let i = 0; i < out.length; i++) out[i] = data[i * 4]!;
    else {
      for (let i = 0, j = 0; j < out.length; i += 4, j += 3) {
        out[j] = data[i]!;
        out[j + 1] = data[i + 1]!;
        out[j + 2] = data[i + 2]!;
      }
    }
    writer.rows(out);
    options.onProgress?.(strip + 1, strips);
  }
  return writer.finish();
}
