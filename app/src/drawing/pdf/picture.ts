// The pictures of a sheet (a logo: PNG or JPEG). Neither is handed through as it is: a PNG is unpacked into pixels and packed again, a JPEG keeps only the parts
// the picture is made of. So nothing else a file carries (where and when a photo was taken, on which computer, by whom) gets into the PDF.
import { Unzlib, zlibSync } from "fflate";
import { MAX_DRAWING_LOGO_BYTES, MAX_DRAWING_LOGO_PIXELS } from "../../engine/generated/protocol.ts";

export interface PdfPicture {
  readonly width: number;
  readonly height: number;
  readonly colorSpace: "DeviceGray" | "DeviceRGB" | "DeviceCMYK";
  readonly filter: "FlateDecode" | "DCTDecode";
  readonly data: Uint8Array;
  /** Gray, one byte per pixel, packed (FlateDecode). */
  readonly alpha?: Uint8Array;
  /** How the values of the samples are meant, when not as they stand. */
  readonly decode?: string;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const fits = (width: number, height: number): boolean => width >= 1 && height >= 1 && width <= MAX_DRAWING_LOGO_PIXELS && height <= MAX_DRAWING_LOGO_PIXELS;

/** Undefined for anything that is not a sound PNG or JPEG within the limits of a logo. */
export function readPicture(bytes: Uint8Array): PdfPicture | undefined {
  if (bytes.length > MAX_DRAWING_LOGO_BYTES || bytes.length < 16) return undefined;
  try {
    if (PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return png(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes);
  } catch {
    // A cut off or garbled file: the sheet is written without the picture and the caller is told.
  }
  return undefined;
}

// ------------------------------------------------------------------------------------------------ PNG

/** Unpacks exactly `size` bytes; a file that holds less or more is refused without unpacking all of it. */
function unpack(parts: readonly Uint8Array[], size: number): Uint8Array | undefined {
  const out = new Uint8Array(size);
  let at = 0;
  const stream = new Unzlib((chunk) => {
    if (at + chunk.length > size) throw new Error("too much");
    out.set(chunk, at);
    at += chunk.length;
  });
  // In small steps, so that data that swells is noticed before it fills the memory.
  const STEP = 4096;
  parts.forEach((part, k) => {
    for (let i = 0; i < part.length; i += STEP) stream.push(part.subarray(i, i + STEP), k === parts.length - 1 && i + STEP >= part.length);
  });
  return at === size ? out : undefined;
}

/** Undoes the line filters of one pass, in place; returns the lines without their filter bytes. */
function unfilter(data: Uint8Array, from: number, line: number, lines: number, step: number): Uint8Array {
  const out = new Uint8Array(line * lines);
  for (let y = 0; y < lines; y++) {
    const filter = data[from + y * (line + 1)]!;
    if (filter > 4) throw new Error("filter");
    for (let x = 0; x < line; x++) {
      const left = x >= step ? out[y * line + x - step]! : 0;
      const up = y > 0 ? out[(y - 1) * line + x]! : 0;
      const corner = x >= step && y > 0 ? out[(y - 1) * line + x - step]! : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const a = Math.abs(p - left);
        const b = Math.abs(p - up);
        const c = Math.abs(p - corner);
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      out[y * line + x] = data[from + y * (line + 1) + 1 + x]! + guess;
    }
  }
  return out;
}

/** The seven passes of an interlaced picture: first column and row, then the step between columns and rows. */
const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Readonly<Record<number, readonly number[]>> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

function png(bytes: Uint8Array): PdfPicture | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = -1;
  let interlace = 0;
  let palette: Uint8Array | undefined;
  let clear: Uint8Array | undefined;
  const packed: Uint8Array[] = [];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (at + 12 + length > bytes.length) return undefined;
    const data = bytes.subarray(at + 8, at + 8 + length);
    at += 12 + length;
    if (name === "IHDR") {
      if (length !== 13) return undefined;
      width = view.getUint32(at - length - 4);
      height = view.getUint32(at - length);
      [depth = 0, type = -1] = data.subarray(8, 10);
      interlace = data[12]!;
    } else if (name === "PLTE") palette = data;
    else if (name === "tRNS") clear = data;
    else if (name === "IDAT") packed.push(data);
    else if (name === "IEND") break;
  }
  const channels = CHANNELS[type];
  if (!fits(width, height) || channels === undefined || !DEPTHS[type]!.includes(depth) || interlace > 1 || packed.length === 0) return undefined;
  if (type === 3 && (!palette || palette.length % 3 !== 0)) return undefined;

  const passes = (interlace ? PASSES : ([[0, 0, 1, 1]] as const)).map(([x, y, dx, dy]) => {
    const columns = Math.ceil((width - x) / dx);
    const rows = Math.ceil((height - y) / dy);
    const empty = columns <= 0 || rows <= 0;
    return { x, y, dx, dy, columns: empty ? 0 : columns, rows: empty ? 0 : rows, line: empty ? 0 : Math.ceil((columns * channels * depth) / 8) };
  });
  const data = unpack(packed, passes.reduce((sum, p) => sum + (p.rows ? p.rows * (p.line + 1) : 0), 0));
  if (!data) return undefined;

  const gray = type === 0 || type === 4;
  const colors = gray ? 1 : 3;
  const pixels = new Uint8Array(width * height * colors);
  const alpha = new Uint8Array(width * height).fill(255);
  let seeThrough = false;
  // The colour that counts as clear, as the raw samples have it.
  const key = clear && (type === 0 || type === 2) && clear.length >= 2 * channels ? Array.from({ length: channels }, (_, i) => (clear[2 * i]! << 8) | clear[2 * i + 1]!) : undefined;
  const step = Math.max(1, Math.ceil((channels * depth) / 8));
  const sample = new Array<number>(channels);
  let from = 0;
  for (const pass of passes) {
    if (!pass.rows) continue;
    const lines = unfilter(data, from, pass.line, pass.rows, step);
    from += pass.rows * (pass.line + 1);
    for (let row = 0; row < pass.rows; row++) {
      for (let column = 0; column < pass.columns; column++) {
        for (let c = 0; c < channels; c++) {
          const index = column * channels + c;
          const start = row * pass.line;
          if (depth === 8) sample[c] = lines[start + index]!;
          else if (depth === 16) sample[c] = (lines[start + index * 2]! << 8) | lines[start + index * 2 + 1]!;
          else sample[c] = (lines[start + Math.floor((index * depth) / 8)]! >> (8 - depth - ((index * depth) % 8))) & ((1 << depth) - 1);
        }
        const at = (pass.y + row * pass.dy) * width + pass.x + column * pass.dx;
        const byte = (v: number): number => (depth === 8 ? v : depth === 16 ? v >> 8 : Math.round((v * 255) / ((1 << depth) - 1)));
        let opacity = 255;
        if (type === 3) {
          const i = sample[0]!;
          if (i * 3 + 2 >= palette!.length) return undefined;
          pixels.set(palette!.subarray(i * 3, i * 3 + 3), at * 3);
          opacity = clear?.[i] ?? 255;
        } else {
          for (let c = 0; c < colors; c++) pixels[at * colors + c] = byte(sample[c]!);
          if (type === 4 || type === 6) opacity = byte(sample[colors]!);
          else if (key && key.every((v, c) => v === sample[c])) opacity = 0;
        }
        alpha[at] = opacity;
        if (opacity !== 255) seeThrough = true;
      }
    }
  }
  return {
    width,
    height,
    colorSpace: gray ? "DeviceGray" : "DeviceRGB",
    filter: "FlateDecode",
    data: zlibSync(pixels, { level: 6 }),
    ...(seeThrough ? { alpha: zlibSync(alpha, { level: 6 }) } : {}),
  };
}

// ------------------------------------------------------------------------------------------------ JPEG

/** Tables, the restart interval and the three usual kinds of frame: what a picture is decoded from. */
const KEPT = new Set([0xdb, 0xc4, 0xdd, 0xc0, 0xc1, 0xc2]);

function jpeg(bytes: Uint8Array): PdfPicture | undefined {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let components = 0;
  let adobe = false;
  let scanned = false;
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xd9) break;
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    const end = at + 2 + length;
    if (!(length >= 2) || end > bytes.length) return undefined;
    const segment = bytes.subarray(at, end);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // Only baseline, extended and progressive pictures of 8 bits are what every reader opens.
      if (marker > 0xc2 || segment[4] !== 8 || width !== 0) return undefined;
      height = (segment[5]! << 8) | segment[6]!;
      width = (segment[7]! << 8) | segment[8]!;
      components = segment[9]!;
    }
    // The note of Adobe says how the colours are stored, so it stays.
    const isAdobe = marker === 0xee && String.fromCharCode(...segment.subarray(4, 9)) === "Adobe" && length === 14;
    if (isAdobe) adobe = true;
    if (KEPT.has(marker) || isAdobe) parts.push(segment);
    at = end;
    if (marker !== 0xda) continue;
    // The coded picture runs to the next marker that is not a restart marker.
    parts.push(segment);
    let next = at;
    while (next + 1 < bytes.length && !(bytes[next] === 0xff && bytes[next + 1] !== 0 && !(bytes[next + 1]! >= 0xd0 && bytes[next + 1]! <= 0xd7) && bytes[next + 1] !== 0xff)) next++;
    if (next + 1 >= bytes.length) return undefined;
    parts.push(bytes.subarray(at, next));
    at = next;
    scanned = true;
  }
  if (!scanned || !fits(width, height) || (components !== 1 && components !== 3 && components !== 4)) return undefined;
  parts.push(new Uint8Array([0xff, 0xd9]));
  const data = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  return {
    width,
    height,
    colorSpace: components === 1 ? "DeviceGray" : components === 3 ? "DeviceRGB" : "DeviceCMYK",
    filter: "DCTDecode",
    data,
    // Adobe programs store CMYK the other way round.
    ...(components === 4 && adobe ? { decode: "[1 0 1 0 1 0 1 0]" } : {}),
  };
}
