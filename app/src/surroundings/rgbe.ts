// Light in four bytes per pixel (Radiance RGBE): red, green and blue share an exponent. Every picture of surroundings is kept in the project in one form, a Radiance
// file with run-length coded rows from the top and a fixed header (protocol: Surroundings), so the same picture always gives the same bytes and nothing but the
// picture is in it. The engine checks the header, the picture program gets the pixels as they are here.
import { MAX_RENDER_SURROUNDINGS_EXPONENT } from "../render/generated/protocol.ts";

/** byte * LIGHT_OF[exponent]: the light of a part of a pixel; 1 is a white sheet in even daylight. */
export const LIGHT_OF = Float64Array.from({ length: 256 }, (_, e) => (e === 0 ? 0 : 2 ** (e - 136)));

/** The brightest light a pixel can hold here, about a million. */
export const MAX_LIGHT = 255 * 2 ** (MAX_RENDER_SURROUNDINGS_EXPONENT - 136);

/** What a file may hold in place of a number: endless is the brightest a half number can be, no number and less than nothing are no light. */
export function cleanLight(v: number): number {
  if (!(v > 0)) return 0;
  if (v === Infinity) return 65504;
  return v < MAX_LIGHT ? v : MAX_LIGHT;
}

/** Writes a pixel; the three are clean. Light that was read from four bytes gives the same light again. */
export function putLight(out: Uint8Array, at: number, r: number, g: number, b: number): void {
  const most = r > g ? (r > b ? r : b) : g > b ? g : b;
  // Below the smallest exponent there is no light.
  let e = most < 2 ** -128 ? 0 : Math.floor(Math.log2(most)) + 129;
  if (e <= 0) {
    out[at] = out[at + 1] = out[at + 2] = out[at + 3] = 0;
    return;
  }
  // log2 may round across a power of two, and so may the largest byte.
  if (most / LIGHT_OF[e]! < 127.5) e--;
  if (Math.round(most / LIGHT_OF[Math.max(e, 1)]!) > 255) e++;
  const scale = LIGHT_OF[Math.max(e, 1)]!;
  out[at] = Math.round(r / scale);
  out[at + 1] = Math.round(g / scale);
  out[at + 2] = Math.round(b / scale);
  out[at + 3] = Math.max(e, 1);
}

const headerOf = (width: number, height: number): string => `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;

/** Codes one part of a row: a byte above 128 repeats the next one (count - 128) times, one up to 128 is followed by so many bytes. */
function packPart(rgbe: Uint8Array, from: number, count: number, out: Uint8Array, to: number): number {
  let x = 0;
  while (x < count) {
    // The next run of at least four equal bytes, and what lies before it.
    let start = x, run = 0;
    while (start < count) {
      const value = rgbe[from + start * 4];
      run = 1;
      while (run < 127 && start + run < count && rgbe[from + (start + run) * 4] === value) run++;
      if (run >= 4) break;
      start += run;
    }
    if (run < 4) start = count;
    while (x < start) {
      const n = Math.min(128, start - x);
      out[to++] = n;
      for (let i = 0; i < n; i++) out[to++] = rgbe[from + x++ * 4]!;
    }
    if (start < count) {
      out[to++] = 128 + run;
      out[to++] = rgbe[from + start * 4]!;
      x += run;
    }
  }
  return to;
}

/** The file a picture is kept in. rgbe: rows from the top. */
export function writeSurroundings(width: number, height: number, rgbe: Uint8Array): Uint8Array<ArrayBuffer> {
  const header = new TextEncoder().encode(headerOf(width, height));
  const out = new Uint8Array(header.length + height * 4 * (1 + width + Math.ceil(width / 128)));
  out.set(header);
  let at = header.length;
  for (let y = 0; y < height; y++) {
    out[at++] = 2;
    out[at++] = 2;
    out[at++] = width >> 8;
    out[at++] = width & 255;
    for (let part = 0; part < 4; part++) at = packPart(rgbe, y * width * 4 + part, width, out, at);
  }
  return out.slice(0, at);
}

/** Unpacks one row of four parts into `row` (4 bytes per pixel). The place after it, or -1 when the row is damaged or cut off. */
export function unpackRow(file: Uint8Array, at: number, width: number, row: Uint8Array): number {
  for (let part = 0; part < 4; part++) {
    let x = 0;
    while (x < width) {
      if (at + 1 >= file.length) return -1;
      const n = file[at++]!;
      if (n > 128) {
        const end = x + n - 128;
        if (end > width) return -1;
        const value = file[at++]!;
        while (x < end) row[x++ * 4 + part] = value;
      } else {
        const end = x + n;
        if (n === 0 || end > width || at + n > file.length) return -1;
        while (x < end) row[x++ * 4 + part] = file[at++]!;
      }
    }
  }
  return at;
}

/** The pixels of a file written by writeSurroundings; throws for everything else. */
export function readSurroundings(file: Uint8Array): { width: number; height: number; rgbe: Uint8Array<ArrayBuffer> } {
  const text = new TextDecoder("latin1").decode(file.subarray(0, 80));
  const size = /^#\?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ([1-9]\d{0,3}) \+X ([1-9]\d{0,3})\n/.exec(text);
  if (!size) throw new Error("The file is no picture of surroundings.");
  const height = Number(size[1]), width = Number(size[2]);
  // Each part of a row takes at least two bytes for 127 pixels.
  if (width < 8 || file.length - size[0].length < height * (4 + 8 * Math.ceil(width / 127))) throw new Error("The picture of the surroundings is cut off.");
  const rgbe = new Uint8Array(width * height * 4);
  let at = size[0].length;
  for (let y = 0; y < height; y++) {
    if (file[at] !== 2 || file[at + 1] !== 2 || ((file[at + 2]! << 8) | file[at + 3]!) !== width) throw new Error(`Row ${y} of the picture of the surroundings is damaged.`);
    at = unpackRow(file, at + 4, width, rgbe.subarray(y * width * 4, (y + 1) * width * 4));
    if (at < 0) throw new Error(`Row ${y} of the picture of the surroundings is damaged.`);
  }
  if (at !== file.length) throw new Error("There is something behind the picture of the surroundings.");
  for (let i = 3; i < rgbe.length; i += 4) if (rgbe[i]! > MAX_RENDER_SURROUNDINGS_EXPONENT) throw new Error("The picture of the surroundings holds too bright a light.");
  return { width, height, rgbe };
}
