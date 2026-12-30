// What a picture file for a surface is, read from its header alone: nothing is decoded to find out that a file is no picture or too large. The engine reads the
// header by the same rules (engine/src/file/surface_pictures.cpp). Pure functions, tested in Node.
import type { SurfacePicture } from "../document/types.ts";

export type PictureHeader = Pick<SurfacePicture, "type" | "width" | "height">;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const u32 = (b: Uint8Array, at: number): number => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const u16 = (b: Uint8Array, at: number): number => (b[at]! << 8) | b[at + 1]!;
const isPng = (b: Uint8Array): boolean => PNG_SIGNATURE.every((v, i) => b[i] === v);
const chunkName = (b: Uint8Array, at: number): string => String.fromCharCode(...b.subarray(at, at + 4));

/** Type and size of a PNG or JPEG file; null: it is neither, or of a kind that not every decoder shows. */
export function pictureHeader(file: Uint8Array): PictureHeader | null {
  if (isPng(file)) {
    if (file.length < 33 || u32(file, 8) !== 13 || chunkName(file, 12) !== "IHDR") return null;
    const width = u32(file, 16), height = u32(file, 20);
    return width === 0 || height === 0 ? null : { type: "png", width, height };
  }
  return jpegHeader(file);
}

function jpegHeader(file: Uint8Array): PictureHeader | null {
  if (file.length < 4 || file[0] !== 0xff || file[1] !== 0xd8) return null;
  // Segments: FF, marker, length of two bytes that counts itself. The frame header comes before the first scan.
  for (let at = 2; at + 4 <= file.length; ) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xda)) return null;
    const length = u16(file, at + 2);
    if (length < 2 || length > file.length - at - 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (marker > 0xc2 || length < 8 || file[at + 4] !== 8 || ![1, 3, 4].includes(file[at + 9]!)) return null;
      const height = u16(file, at + 5), width = u16(file, at + 7);
      return width === 0 || height === 0 ? null : { type: "jpeg", width, height };
    }
    at += 2 + length;
  }
  return null;
}

/**
 * The file with nothing but the picture: without what cameras and programs write beside it (Exif, XMP, notes: the place and time of a photograph, and how a viewer
 * should turn it, see jpegOrientation) and without what they append (the video of a moving photograph, a second picture with its own notes, the rest of a picture that
 * was cropped). Only the parts are kept that a decoder needs and the colour profile, so whatever a program invents stays out too. The pixels are shown as they are
 * stored. The same array when there is nothing to take out.
 */
export function withoutMetadata(file: Uint8Array): Uint8Array {
  const cuts = isPng(file) ? pngMetadata(file) : jpegParts(file).cuts;
  if (cuts.length === 0) return file;
  const out = new Uint8Array(file.length - cuts.reduce((n, [from, to]) => n + to - from, 0));
  let read = 0, write = 0;
  for (const [from, to] of [...cuts, [file.length, file.length] as const]) {
    out.set(file.subarray(read, from), write);
    write += from - read;
    read = to;
  }
  return out;
}

const ORIENTATION_TAG = 0x0112, SHORT = 3;

/**
 * How a viewer has to turn the stored pixels of a JPEG file, as cameras write it into the Exif data: 1 to 8 (surface-pixels.ts, turnedPixels), 1 for as they are.
 * Whatever cannot be read counts as 1.
 */
export function jpegOrientation(file: Uint8Array): number {
  if (file[0] !== 0xff || file[1] !== 0xd8) return 1;
  for (const [from, to] of jpegParts(file).notes) {
    const body = file.subarray(from + 4, to);
    if (file[from + 1] !== 0xe1 || String.fromCharCode(...body.subarray(0, 6)) !== "Exif\0\0") continue;
    // A small TIFF file: the order of the bytes, 42, where the first list of entries is; an entry is a tag, a type, a count and its value.
    const tiff = body.subarray(6), view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    if (tiff.length < 14) return 1;
    const little = view.getUint16(0) === 0x4949;
    if ((!little && view.getUint16(0) !== 0x4d4d) || view.getUint16(2, little) !== 42) return 1;
    const list = view.getUint32(4, little);
    if (list > tiff.length - 2) return 1;
    for (let at = list + 2, left = view.getUint16(list, little); left > 0 && at + 12 <= tiff.length; left--, at += 12) {
      if (view.getUint16(at, little) !== ORIENTATION_TAG) continue;
      const value = view.getUint16(at + 8, little);
      return view.getUint16(at + 2, little) === SHORT && value >= 1 && value <= 8 ? value : 1;
    }
    return 1;
  }
  return 1;
}

type Cut = readonly [from: number, to: number];

/** The chunks a PNG file keeps: the picture itself, transparency and what its colours mean. An animated one becomes its still picture. */
const PNG_KEPT: ReadonlySet<string> = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "cICP", "sBIT"]);

function pngMetadata(file: Uint8Array): Cut[] {
  const cuts: Cut[] = [];
  for (let at = 8; at < file.length; ) {
    const name = at + 8 <= file.length ? chunkName(file, at + 4) : "", end = name === "" ? file.length : Math.min(file.length, at + 12 + u32(file, at));
    if (!PNG_KEPT.has(name)) cuts.push([at, end]);
    at = end;
    if (name !== "IEND") continue;
    if (at < file.length) cuts.push([at, file.length]);
    break;
  }
  return cuts;
}

const startsWith = (file: Uint8Array, at: number, text: string): boolean => String.fromCharCode(...file.subarray(at, at + text.length)) === text;

/** Whether a JPEG file keeps an APP segment or a comment (marker E0 to EF, FE) whose content starts at `at`. */
function jpegKeeps(file: Uint8Array, marker: number, at: number, end: number): boolean {
  // The plain JFIF header has 14 bytes; a longer one has a small picture in it.
  if (marker === 0xe0) return startsWith(file, at, "JFIF\0") && end - at === 14;
  if (marker === 0xe2) return startsWith(file, at, "ICC_PROFILE\0");
  // How the colours are stored.
  return marker === 0xee && startsWith(file, at, "Adobe");
}

/** What of a JPEG file is not the picture, which of it stands before the picture (where a viewer looks for the orientation), and in how many scans the picture is stored. */
function jpegParts(file: Uint8Array): { cuts: Cut[]; notes: Cut[]; scans: number } {
  const cuts: Cut[] = [], notes: Cut[] = [];
  let scans = 0;
  for (let at = 2; ; ) {
    // The data of a scan and stray bytes end at the next marker. FF 00 is a byte of the data; 01 and D0 to D8 have no content.
    at = file.indexOf(0xff, at);
    if (at < 0 || at + 1 >= file.length) break;
    const marker = file[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    if (marker === 0xd9) {
      if (at + 2 < file.length) cuts.push([at + 2, file.length]);
      break;
    }
    const length = at + 4 <= file.length ? u16(file, at + 2) : 0, end = length < 2 ? file.length : Math.min(file.length, at + 2 + length);
    if (marker === 0xda) scans++;
    if (((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) && !jpegKeeps(file, marker, at + 4, end)) {
      cuts.push([at, end]);
      if (scans === 0) notes.push([at, end]);
    }
    at = end;
  }
  return { cuts, notes, scans };
}

/** A photograph has at most about a dozen scans. A decoder goes through the whole picture for each one, so a small file made of hundreds of thousands keeps it busy for many minutes. */
export const MAX_JPEG_SCANS = 100;

/** Whether the file is made to take a decoder very long. */
export const isEndless = (file: Uint8Array): boolean => !isPng(file) && jpegParts(file).scans > MAX_JPEG_SCANS;
