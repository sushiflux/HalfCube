// From a file the user chose, or from the one in the project, to what the program needs of a picture of surroundings. This is the whole work of the worker
// (surroundings.worker.ts); without one (tests) it runs where it is called.
import { MAX_SURROUNDINGS_WIDTH } from "../engine/generated/protocol.ts";
import { encodePng } from "../render/png.ts";
import { toned } from "../render/tone.ts";
import { isExr, openExr, type UnpackBlock } from "./exr-file.ts";
import { isHdr, openHdr, type LightSource } from "./hdr-file.ts";
import { LightGrid } from "./light-grid.ts";
import { MAX_LIGHT_FILE_BYTES } from "./limits.ts";
import { LIGHT_PICTURE_CODES, LightPictureError, type LightPictureProblem } from "./problem.ts";
import { LIGHT_OF, readSurroundings, writeSurroundings } from "./rgbe.ts";

export { MAX_LIGHT_FILE_BYTES };
/** The widest picture that is opened (16K); a wider one than MAX_SURROUNDINGS_WIDTH is made smaller. */
export const MAX_LIGHT_FILE_WIDTH = 16384;
/** The narrowest one. */
export const MIN_LIGHT_FILE_WIDTH = 32;
/** How far the width may be from twice the height: a hundredth of it. */
const SHAPE_TOLERANCE = 0.01;

/** The widths of the copies for the 3D view and of the little picture. */
export const VIEW_WIDTH = 2048;
export const THUMBNAIL_WIDTH = 256;

export interface SurroundingsPixels {
  width: number;
  height: number;
  /** As the picture program gets them (rgbe.ts). */
  rgbe: Uint8Array<ArrayBuffer>;
  /** For the 3D view: half numbers, red, green, blue and 1, rows from below. */
  view: { width: number; height: number; data: Uint16Array<ArrayBuffer> };
  /** A PNG file as the picture shows the light at brightness 0. */
  thumbnail: Uint8Array<ArrayBuffer>;
}

export interface PreparedSurroundings extends SurroundingsPixels {
  /** What is kept in the project. */
  file: Uint8Array<ArrayBuffer>;
  /** The size it had. */
  from: { width: number; height: number };
}

export type PrepareResult = { ok: true; picture: PreparedSurroundings } | { ok: false; problem: LightPictureProblem };

const limit = (what: "bytes" | "pixels" | "small", actual: number, allowed: number): LightPictureError => new LightPictureError({ code: LIGHT_PICTURE_CODES.limit, what, actual, allowed });

/**
 * Heard while blocks are unpacked by the reader of three.js: with a damaged one it can go round in circles for ever, which only an end from outside stops. A number is
 * how long the next one may take at most (ms), null says that all are done.
 */
export type OnBlock = (within: number | null) => void;
/** A sign of life at most this often (ms). */
const BEAT_MS = 1000;
/** What a block may take: a good deal more than a slow computer needs for it. */
const BLOCK_MS = 8000, BLOCK_MS_PER_PIXEL = 0.004;

/** Loaded only for the few files that need it. */
async function threeReader(): Promise<UnpackBlock> {
  const [{ EXRLoader }, { FloatType }] = await Promise.all([import("three/examples/jsm/loaders/EXRLoader.js"), import("three")]);
  const loader = new EXRLoader();
  loader.type = FloatType;
  return (file) => loader.parse(file).data as unknown as Float32Array;
}

/** Reads a .hdr or .exr file, by its content and not by its name. */
export async function prepareSurroundings(file: Uint8Array, onBlock?: OnBlock): Promise<PrepareResult> {
  try {
    if (file.length > MAX_LIGHT_FILE_BYTES) throw limit("bytes", file.length, MAX_LIGHT_FILE_BYTES);
    let source: LightSource;
    if (isExr(file)) {
      const exr = openExr(file);
      checkSize(exr);
      if (exr.needsThree) {
        const unpack = await threeReader();
        let last = -Infinity;
        exr.unpackWith((block, pixels) => {
          if (performance.now() - last > BEAT_MS) {
            onBlock?.(BLOCK_MS + pixels * BLOCK_MS_PER_PIXEL);
            last = performance.now();
          }
          return unpack(block, pixels);
        });
      }
      source = exr;
    } else if (isHdr(file)) {
      source = openHdr(file);
      checkSize(source);
    } else throw new LightPictureError({ code: LIGHT_PICTURE_CODES.notAPicture });
    const { width, height } = source;
    // Exactly twice as wide as high from here on.
    const half = Math.min(Math.floor(width / 2), height, MAX_SURROUNDINGS_WIDTH / 2), to = { width: 2 * half, height: half };
    const grid = new LightGrid(source, to);
    source.read((x, y, count, light) => grid.put(x, y, count, light));
    onBlock?.(null);
    const rgbe = grid.finish();
    return { ok: true, picture: { ...(await pixelsOf({ ...to, rgbe })), file: writeSurroundings(to.width, to.height, rgbe), from: { width, height } } };
  } catch (error) {
    if (error instanceof LightPictureError) return { ok: false, problem: error.problem };
    throw error;
  }
}

function checkSize({ width, height }: { width: number; height: number }): void {
  if (width > MAX_LIGHT_FILE_WIDTH || height > MAX_LIGHT_FILE_WIDTH) throw limit("pixels", Math.max(width, height), MAX_LIGHT_FILE_WIDTH);
  if (Math.abs(width - 2 * height) > Math.max(2, width * SHAPE_TOLERANCE)) throw new LightPictureError({ code: LIGHT_PICTURE_CODES.shape, width, height });
  if (width < MIN_LIGHT_FILE_WIDTH) throw limit("small", width, MIN_LIGHT_FILE_WIDTH);
}

/** Reads the file of a project; rejects when it is not one the program wrote. */
export async function openSurroundings(file: Uint8Array): Promise<SurroundingsPixels> {
  return pixelsOf(readSurroundings(file));
}

async function pixelsOf(picture: { width: number; height: number; rgbe: Uint8Array<ArrayBuffer> }): Promise<SurroundingsPixels> {
  const view = smaller(picture, VIEW_WIDTH);
  const data = new Uint16Array(view.width * view.height * 4);
  for (let y = 0; y < view.height; y++) {
    let from = (view.height - 1 - y) * view.width * 3, to = y * view.width * 4;
    for (let x = 0; x < view.width; x++, from += 3, to += 4) {
      data[to] = halfOf(view.light[from]!);
      data[to + 1] = halfOf(view.light[from + 1]!);
      data[to + 2] = halfOf(view.light[from + 2]!);
      data[to + 3] = 0x3c00;
    }
  }
  const little = smaller(picture, THUMBNAIL_WIDTH);
  const rgba = new Uint8ClampedArray(little.width * little.height * 4);
  const srgb = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  for (let from = 0, to = 0; to < rgba.length; from += 3, to += 4) {
    const [r, g, b] = toned([little.light[from]!, little.light[from + 1]!, little.light[from + 2]!]);
    rgba[to] = srgb(r);
    rgba[to + 1] = srgb(g);
    rgba[to + 2] = srgb(b);
    rgba[to + 3] = 255;
  }
  return { ...picture, view: { width: view.width, height: view.height, data }, thumbnail: await encodePng(little.width, little.height, rgba) };
}

/** The light of the picture in at most this width, rows from the top. */
function smaller({ width, height, rgbe }: { width: number; height: number; rgbe: Uint8Array }, most: number): { width: number; height: number; light: Float32Array } {
  const row = new Float32Array(width * 3);
  const fill = (y: number, into: Float32Array, at: number): void => {
    for (let x = 0, from = y * width * 4; x < width; x++, from += 4, at += 3) {
      const scale = LIGHT_OF[rgbe[from + 3]!]!;
      into[at] = rgbe[from]! * scale;
      into[at + 1] = rgbe[from + 1]! * scale;
      into[at + 2] = rgbe[from + 2]! * scale;
    }
  };
  if (width <= most) {
    const light = new Float32Array(width * height * 3);
    for (let y = 0; y < height; y++) fill(y, light, y * width * 3);
    return { width, height, light };
  }
  const to = { width: most, height: Math.max(1, Math.round((height * most) / width)) };
  const grid = new LightGrid({ width, height }, to);
  for (let y = 0; y < height; y++) {
    fill(y, row, 0);
    grid.put(0, y, width, row);
  }
  return { ...to, light: grid.light() };
}

const bits = new Uint32Array(1), number = new Float32Array(bits.buffer);
/** A number that is not less than 0 as a half number; the largest one for what is more. */
function halfOf(v: number): number {
  if (v >= 65504) return 0x7bff;
  if (v < 2 ** -14) return Math.round(v * 2 ** 24);
  number[0] = v;
  // Seven digits of the fraction fewer than a float has, rounded, and another zero of the exponent.
  return (bits[0]! + 0x1000 - 0x38000000) >>> 13;
}
