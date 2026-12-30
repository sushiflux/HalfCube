// The decoded pictures of surfaces as the 3D view and a rendered picture read them: both use the very same numbers. Pure functions, tested in Node.
//
// A colour picture is sRGB. A roughness or height picture is a plain number per pixel, its brightness: 0 black (smooth, low) to 1 white (rough, high).

import { finished, type Portioned } from "./portions.ts";

/** After so many pixels the long functions below stop for a moment: well under a millisecond of work. */
const PORTION_PIXELS = 1 << 16;

/** How smooth a clear coat is: a polished lacquer. The 3D view and a rendered picture take the same value. */
export const COAT_ROUGHNESS = 0.05;

export interface SurfacePixels {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and 255 per pixel, the uppermost row first. */
  readonly rgba: Uint8Array;
}

/** Where the 3D view gets the pictures from. */
export interface SurfacePixelSource {
  /** The picture, or null as long as it is not there. Asking for it starts decoding it; onReady tells when there is something new. */
  get(checksum: string): SurfacePixels | null;
  onReady(listener: () => void): () => void;
  /** Resolves when nothing that was asked for is still being decoded. */
  settled(): Promise<void>;
}

/** The brightness of every pixel, 0 to 255. */
export const brightnessOf = (pixels: SurfacePixels): Uint8Array<ArrayBuffer> => finished(brightnessWork(pixels));

export function* brightnessWork({ width, height, rgba }: SurfacePixels): Portioned<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(width * height);
  for (let from = 0; from < out.length; from += PORTION_PIXELS) {
    const to = Math.min(out.length, from + PORTION_PIXELS);
    // Whole numbers that add up to 65536, so grey stays exactly what it is.
    for (let i = from, p = from * 4; i < to; i++, p += 4) out[i] = (rgba[p]! * 13933 + rgba[p + 1]! * 46871 + rgba[p + 2]! * 4732 + 32768) >> 16;
    yield;
  }
  return out;
}

/** How far from its edges a picture fades into itself (seamlessPixels), as a share of its width and height. */
export const SEAM_BAND = 0.15;

const seamless = new WeakMap<SurfacePixels, SurfacePixels>();

/**
 * The picture so that no edge shows where it repeats (SurfaceTexture.seamless). In a band along its edges it fades into the same picture moved by half its width,
 * then by half its height: what meets at an edge then comes from the middle of the picture, where it belongs together. The pictures of one surface all fade alike,
 * so colour, roughness and height still fit. Compared with mirrored tiles nothing turns round and no figure appears along the seams.
 */
export const seamlessPixels = (pixels: SurfacePixels): SurfacePixels => finished(seamlessWork(pixels));

export function* seamlessWork(pixels: SurfacePixels): Portioned<SurfacePixels> {
  const known = seamless.get(pixels);
  if (known) return known;
  const { width: w, height: h } = pixels;
  const rgba = new Uint8Array(pixels.rgba);
  // One line of `n` pixels that lie `step` bytes apart, from byte `start` on.
  const fade = (n: number, start: number, step: number, line: Uint8Array): void => {
    const band = Math.floor(n * SEAM_BAND), half = Math.floor(n / 2);
    if (band < 1) return;
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) line[i * 3 + c] = rgba[start + i * step + c]!;
    for (let i = 0; i < n; i++) {
      const near = Math.min(i, n - 1 - i);
      if (near >= band) continue;
      const x = near / band, share = 1 - x * x * (3 - 2 * x), other = ((i + half) % n) * 3;
      for (let c = 0; c < 3; c++) rgba[start + i * step + c] = Math.round(line[i * 3 + c]! * (1 - share) + line[other + c]! * share);
    }
  };
  const line = new Uint8Array(Math.max(w, h) * 3);
  const rows = Math.ceil(PORTION_PIXELS / w), columns = Math.ceil(PORTION_PIXELS / h);
  for (let y = 0; y < h; y++) {
    fade(w, y * w * 4, 4, line);
    if (y % rows === 0) yield;
  }
  for (let x = 0; x < w; x++) {
    fade(h, x * 4, w * 4, line);
    if (x % columns === 0) yield;
  }
  const made: SurfacePixels = { width: w, height: h, rgba };
  seamless.set(pixels, made);
  return made;
}

/** The pixels as a texture shows them. */
export function* pixelsFor(t: { seamless?: boolean }, pixels: SurfacePixels): Portioned<SurfacePixels> {
  return t.seamless ? yield* seamlessWork(pixels) : pixels;
}

const toLinear = Float64Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

/** The average of a picture: as a colour (of the light, not of the numbers in the file; #rrggbb), and as the number a roughness picture stands for (0 to 1). */
export function averageOf(pixels: SurfacePixels): { color: string; value: number } {
  const { width, height, rgba } = pixels, n = width * height;
  let r = 0, g = 0, b = 0, value = 0;
  for (let p = 0; p < n * 4; p += 4) {
    r += toLinear[rgba[p]!]!;
    g += toLinear[rgba[p + 1]!]!;
    b += toLinear[rgba[p + 2]!]!;
  }
  for (const v of brightnessOf(pixels)) value += v;
  const part = (sum: number): string => {
    const v = sum / n, s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.min(255, Math.max(0, Math.round(s * 255))).toString(16).padStart(2, "0");
  };
  return { color: `#${part(r)}${part(g)}${part(b)}`, value: value / n / 255 };
}

/** The average of the blue part of a picture, 0 to 1. */
export function averageBlueOf({ rgba }: SurfacePixels): number {
  let sum = 0;
  for (let p = 2; p < rgba.length; p += 4) sum += rgba[p]!;
  return sum / (rgba.length / 4) / 255;
}

/** How the height rises at every pixel, across and up the picture, in heights per tile (two numbers per pixel, the uppermost row first). The picture repeats. */
export const slopesOf = (pixels: SurfacePixels): Float32Array => finished(slopesWork(pixels, new Float32Array(pixels.width * pixels.height * 2), (v) => v));

/** Writes the slopes into `out`, each as `as` makes it. */
export function* slopesWork<T extends Float32Array | Uint16Array>(pixels: SurfacePixels, out: T, as: (slope: number) => number): Portioned<T> {
  const { width: w, height: h } = pixels;
  const height = yield* brightnessWork(pixels);
  // Between two pixels there are 511 differences and no more, so every slope is worked out once.
  const slopes = (perStep: number): Float64Array => Float64Array.from({ length: 511 }, (_, i) => as((i - 255) * perStep));
  const across = slopes(w / 2 / 255), up = slopes(h / 2 / 255), rows = Math.ceil(PORTION_PIXELS / w);
  for (let y = 0; y < h; y++) {
    const row = y * w, above = ((y + h - 1) % h) * w, below = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const left = (x + w - 1) % w, right = (x + 1) % w;
      out[(row + x) * 2] = across[height[row + right]! - height[row + left]! + 255]!;
      out[(row + x) * 2 + 1] = up[height[above + x]! - height[below + x]! + 255]!;
    }
    if (y % rows === 0) yield;
  }
  return out;
}

/**
 * The pixels the way a viewer shows a photograph whose camera wrote this orientation (Exif, 1 to 8): 2 and 4 are mirrored sideways and upside down, 3 is turned by half,
 * 6 and 8 are turned by a quarter to the right and to the left, 5 and 7 are mirrored along the two diagonals. The same object for 1.
 */
export function turnedPixels(pixels: SurfacePixels, orientation: number): SurfacePixels {
  if (orientation <= 1 || orientation > 8) return pixels;
  const { width: w, height: h } = pixels, lies = orientation >= 5;
  const from = new Uint32Array(pixels.rgba.slice().buffer), to = new Uint32Array(w * h), width = lies ? h : w, height = lies ? w : h;
  const right = orientation === 2 || orientation === 3 || orientation === 7 || orientation === 8, down = orientation === 3 || orientation === 4 || orientation === 6 || orientation === 7;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = lies ? y : x, b = lies ? x : y;
      to[y * width + x] = from[(down ? h - 1 - b : b) * w + (right ? w - 1 - a : a)]!;
    }
  return { width, height, rgba: new Uint8Array(to.buffer) };
}
