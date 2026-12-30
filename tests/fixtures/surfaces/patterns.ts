// Test patterns for surfaces, made by the tests themselves: no picture file belongs to the repository for them. All of them tell left from right and up from down, so a
// mirrored or turned one is found.
import { encodePng } from "../../../app/src/render/png.ts";
import type { SurfacePicture } from "../../../app/src/document/types.ts";
import type { SurfacePixels } from "../../../app/src/materials/surface-pixels.ts";

type Rgb = readonly [number, number, number];

/** A picture from a function of the place: x from the left, y from the top, both 0 to 1. */
export function drawn(width: number, height: number, color: (x: number, y: number) => Rgb): SurfacePixels {
  const rgba = new Uint8Array(width * height * 4);
  for (let row = 0, at = 0; row < height; row++)
    for (let column = 0; column < width; column++, at += 4) rgba.set([...color((column + 0.5) / width, (row + 0.5) / height), 255], at);
  return { width, height, rgba };
}

/** Upright stripes like a grain, each with an arrow head's slant at the upper edge: red at the left, then white, with a blue bar along the top. */
export const stripes = (size = 256): SurfacePixels =>
  drawn(size, size, (x, y) => (y < 0.12 ? [30, 60, 200] : Math.floor(x * 4) % 2 === 1 ? [235, 235, 225] : x < 0.25 ? [200, 40, 30] : [90, 60, 40]));

/** Two by two fields, each in its own colour: upper left red, upper right green, lower left blue, lower right yellow. */
export const checker = (size = 128): SurfacePixels =>
  drawn(size, size, (x, y) => (y < 0.5 ? (x < 0.5 ? [210, 50, 40] : [50, 170, 70]) : x < 0.5 ? [50, 80, 200] : [230, 200, 60]));

/** Smooth hills that repeat without a seam, grey. */
export const hills = (size = 128, waves = 3): SurfacePixels =>
  drawn(size, size, (x, y) => {
    const v = Math.round(127.5 + 127.5 * Math.sin(2 * Math.PI * waves * x) * Math.sin(2 * Math.PI * waves * y));
    return [v, v, v];
  });

/** Noise from a fixed seed, grey. */
export function noise(size = 128, seed = 1): SurfacePixels {
  let state = seed >>> 0;
  return drawn(size, size, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const v = state >>> 24;
    return [v, v, v];
  });
}

/** The pattern as a PNG file with the facts the document holds about it. */
export async function asFile(pixels: SurfacePixels): Promise<{ bytes: Uint8Array<ArrayBuffer>; picture: SurfacePicture }> {
  const bytes = new Uint8Array(await encodePng(pixels.width, pixels.height, pixels.rgba));
  const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
  return { bytes, picture: { checksum, type: "png", width: pixels.width, height: pixels.height, bytes: bytes.byteLength } };
}

/** The Exif segment of a JPEG file with nothing but an orientation in it (after another entry). `type` 3 is right; `list`: where the entries are said to be. */
export function exifOrientation(value: number, { little = false, type = 3, list = 8 }: { little?: boolean; type?: number; list?: number } = {}): number[] {
  const tiff = new DataView(new ArrayBuffer(8 + 2 + 2 * 12 + 4));
  const entry = (at: number, tag: number, of: number, v: number): void => {
    tiff.setUint16(at, tag, little);
    tiff.setUint16(at + 2, of, little);
    tiff.setUint32(at + 4, 1, little);
    tiff.setUint16(at + 8, v, little);
  };
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, little);
  tiff.setUint32(4, list, little);
  tiff.setUint16(8, 2, little);
  entry(10, 0x0100, 3, 640);
  entry(22, 0x0112, type, value);
  const body = [...new TextEncoder().encode("Exif\0\0"), ...new Uint8Array(tiff.buffer)];
  return [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
}
