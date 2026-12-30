// A PNG file written row by row, so that a picture of many millions of points never lies in memory as a whole: the rows are filtered and packed as they come.
// Eight bits per channel, without interlacing. Nothing but the picture goes into the file, and its size on paper when a resolution is given.
import { Zlib, zlibSync, type ZlibOptions } from "fflate";

export type PngColour = "gray" | "graya" | "rgb" | "rgba";

const COLOURS = { gray: { type: 0, channels: 1 }, graya: { type: 4, channels: 2 }, rgb: { type: 2, channels: 3 }, rgba: { type: 6, channels: 4 } } as const;

export const channelsOf = (colour: PngColour): number => COLOURS[colour].channels;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc(parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) for (let i = 0; i < part.length; i++) c = CRC_TABLE[(c ^ part[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const word = (value: number): Uint8Array => Uint8Array.of(value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);

export interface PngOptions {
  /** Points per inch, written into the file so that it prints in true size. */
  readonly dpi?: number;
  readonly level?: ZlibOptions["level"];
  /** The file grows past this: the writing stops with an error. */
  readonly maxBytes?: number;
}

export class PngTooLarge extends Error {
  constructor(maxBytes: number) {
    super(`The picture file would be larger than ${maxBytes} bytes.`);
    this.name = "PngTooLarge";
  }
}

export class PngWriter {
  private readonly parts: Uint8Array[] = [];
  private length = 0;
  private readonly packer: Zlib;
  private readonly line: number;
  private readonly before: Uint8Array;
  private rowsLeft: number;
  private readonly maxBytes: number;

  constructor(width: number, height: number, colour: PngColour, options: PngOptions = {}) {
    if (!(Number.isInteger(width) && Number.isInteger(height) && width >= 1 && height >= 1 && width < 2 ** 31 && height < 2 ** 31)) throw new RangeError(`A picture of ${width} x ${height} points cannot be written.`);
    this.line = width * channelsOf(colour);
    this.before = new Uint8Array(this.line);
    this.rowsLeft = height;
    this.maxBytes = options.maxBytes ?? Number.POSITIVE_INFINITY;
    this.push(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a));
    const header = new Uint8Array(13);
    header.set(word(width), 0);
    header.set(word(height), 4);
    header.set([8, COLOURS[colour].type, 0, 0, 0], 8);
    this.chunk("IHDR", header);
    if (options.dpi !== undefined) {
      const perMetre = word(Math.round(options.dpi / 0.0254));
      this.chunk("pHYs", Uint8Array.of(...perMetre, ...perMetre, 1));
    }
    this.packer = new Zlib({ level: options.level ?? 6 }, (data) => {
      if (data.length > 0) this.chunk("IDAT", data);
    });
  }

  private push(bytes: Uint8Array): void {
    this.parts.push(bytes);
    this.length += bytes.length;
    if (this.length > this.maxBytes) throw new PngTooLarge(this.maxBytes);
  }

  private chunk(name: string, data: Uint8Array): void {
    const type = Uint8Array.from(name, (c) => c.charCodeAt(0));
    this.push(word(data.length));
    this.push(type);
    this.push(data);
    this.push(word(crc([type, data])));
  }

  /** Whole rows from the top downwards, each `width` points of the colour's channels. */
  rows(data: Uint8Array): void {
    const count = data.length / this.line;
    if (!Number.isInteger(count) || count > this.rowsLeft) throw new RangeError("The rows do not fit the picture.");
    if (count === 0) return;
    // The filter "up": a line drawing repeats itself downwards, so most differences are zero.
    const out = new Uint8Array(count * (this.line + 1));
    for (let y = 0; y < count; y++) {
      const from = y * this.line;
      const to = y * (this.line + 1);
      out[to] = 2;
      for (let x = 0; x < this.line; x++) out[to + 1 + x] = data[from + x]! - (y === 0 ? this.before[x]! : data[from - this.line + x]!);
    }
    this.before.set(data.subarray((count - 1) * this.line));
    this.rowsLeft -= count;
    this.packer.push(out, this.rowsLeft === 0);
  }

  /** The whole file; every row has to have been given. */
  finish(): Uint8Array {
    if (this.rowsLeft !== 0) throw new RangeError(`${this.rowsLeft} rows of the picture are missing.`);
    this.chunk("IEND", new Uint8Array(0));
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}

/** A whole picture that is in memory already. */
export function pngBytes(width: number, height: number, colour: PngColour, data: Uint8Array): Uint8Array {
  const writer = new PngWriter(width, height, colour);
  writer.rows(data);
  return writer.finish();
}

/**
 * The rows of an RGB picture packed without loss, each with the PNG filter "Paeth" in front. The same bytes are the data of a PNG and of a PDF image with the
 * PNG predictor.
 */
export function packRows(rgb: Uint8Array, columns: number, rows: number, level: NonNullable<ZlibOptions["level"]> = 6): Uint8Array {
  const line = columns * 3;
  const out = new Uint8Array(rows * (line + 1));
  for (let y = 0; y < rows; y++) {
    const from = y * line;
    let to = y * (line + 1);
    out[to++] = 4;
    for (let x = 0; x < line; x++) {
      const left = x >= 3 ? rgb[from + x - 3]! : 0;
      const up = y > 0 ? rgb[from - line + x]! : 0;
      const corner = x >= 3 && y > 0 ? rgb[from - line + x - 3]! : 0;
      // The one of the three that lies nearest to left + up - corner.
      const a = Math.abs(up - corner);
      const b = Math.abs(left - corner);
      const c = Math.abs(left + up - 2 * corner);
      out[to++] = rgb[from + x]! - (a <= b && a <= c ? left : b <= c ? up : corner);
    }
  }
  return zlibSync(out, { level });
}

/** A PNG file of such packed rows in which pure white is clear. */
export function whiteClearPng(columns: number, rows: number, packed: Uint8Array): Uint8Array {
  const chunk = (name: string, data: Uint8Array): Uint8Array[] => {
    const type = Uint8Array.from(name, (c) => c.charCodeAt(0));
    return [word(data.length), type, data, word(crc([type, data]))];
  };
  const header = new Uint8Array(13);
  header.set(word(columns), 0);
  header.set(word(rows), 4);
  header.set([8, COLOURS.rgb.type, 0, 0, 0], 8);
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    ...chunk("IHDR", header),
    // Red, green and blue of the clear colour, two bytes each.
    ...chunk("tRNS", Uint8Array.of(0, 255, 0, 255, 0, 255)),
    ...chunk("IDAT", packed),
    ...chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function base64(bytes: Uint8Array): string {
  const parts: string[] = [];
  // In pieces, so that no string is grown letter by letter over megabytes.
  for (let from = 0; from < bytes.length; from += 3 * 8192) {
    let piece = "";
    const to = Math.min(bytes.length, from + 3 * 8192);
    for (let i = from; i < to; i += 3) {
      const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
      piece += BASE64[n >> 18]! + BASE64[(n >> 12) & 63]! + (i + 1 < bytes.length ? BASE64[(n >> 6) & 63]! : "=") + (i + 2 < bytes.length ? BASE64[n & 63]! : "=");
    }
    parts.push(piece);
  }
  return parts.join("");
}
