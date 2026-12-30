// Reads a Radiance file (.hdr). It comes from anywhere: every size is checked before anything is made for it, and a file that ends too early is damaged, never half a
// picture. The three ways its rows are packed are read; light in another colour system and pictures whose rows run downwards instead of across are not.
import { damaged, LIGHT_PICTURE_CODES, LightPictureError, unsupported } from "./problem.ts";
import { LIGHT_OF, unpackRow } from "./rgbe.ts";

export interface LightSource {
  width: number;
  height: number;
  /** Hands over every pixel once: `count` of row y from x on, three numbers each. The array is used again afterwards. */
  read(put: (x: number, y: number, count: number, light: Float32Array) => void): void;
}

const MAX_HEADER = 64 * 1024;

/** The first bytes of every Radiance file. */
export const isHdr = (file: Uint8Array): boolean => file.length > 2 && file[0] === 0x23 && file[1] === 0x3f;

export function openHdr(file: Uint8Array): LightSource {
  let at = 0;
  const line = (): string => {
    const end = file.indexOf(10, at);
    if (end < 0 || end > MAX_HEADER) throw damaged("The header has no end.");
    const text = new TextDecoder("latin1").decode(file.subarray(at, end)).replace(/\r$/, "");
    at = end + 1;
    return text;
  };
  if (!/^#\?(RADIANCE|RGBE|AUTOPANO)/i.test(line())) throw new LightPictureError({ code: LIGHT_PICTURE_CODES.notAPicture });
  for (let text = line(); text !== ""; text = line()) {
    const format = /^FORMAT\s*=\s*(\S*)/i.exec(text)?.[1];
    if (format !== undefined && format.toLowerCase() !== "32-bit_rle_rgbe") throw unsupported("colors");
  }
  const resolution = line();
  if (/^[+-]X\s+\d+\s+[+-]Y\s+\d+\s*$/.test(resolution)) throw unsupported("layout");
  const size = /^([+-])Y\s+(\d{1,9})\s+([+-])X\s+(\d{1,9})\s*$/.exec(resolution);
  if (!size) throw damaged("The header does not say how large the picture is.");
  const height = Number(size[2]), width = Number(size[4]);
  const fromBelow = size[1] === "+", mirrored = size[3] === "-";
  const start = at;
  return {
    width,
    height,
    read(put) {
      // A row takes at least four bytes, however it is packed.
      if ((file.length - start) / 4 < height) throw damaged("The file ends too early.");
      const row = new Uint8Array(width * 4), light = new Float32Array(width * 3);
      let from = start;
      for (let y = 0; y < height; y++) {
        from = readRow(file, from, width, row);
        if (from < 0) throw damaged(`Row ${y + 1} of ${height} is damaged, or the file ends there.`);
        for (let x = 0; x < width; x++) {
          const scale = LIGHT_OF[row[x * 4 + 3]!]!, to = (mirrored ? width - 1 - x : x) * 3;
          light[to] = row[x * 4]! * scale;
          light[to + 1] = row[x * 4 + 1]! * scale;
          light[to + 2] = row[x * 4 + 2]! * scale;
        }
        put(0, fromBelow ? height - 1 - y : y, width, light);
      }
    },
  };
}

function readRow(file: Uint8Array, at: number, width: number, row: Uint8Array): number {
  if (at + 4 > file.length) return -1;
  // Packed part by part: two bytes 2, then the width.
  if (width >= 8 && width < 32768 && file[at] === 2 && file[at + 1] === 2 && file[at + 2]! < 128) {
    return ((file[at + 2]! << 8) | file[at + 3]!) === width ? unpackRow(file, at + 4, width, row) : -1;
  }
  // Pixel by pixel; 1, 1, 1, n repeats the one before n times, and several of these one after the other are one number.
  let shift = 0;
  for (let x = 0; x < width; ) {
    if (at + 4 > file.length) return -1;
    if (file[at] === 1 && file[at + 1] === 1 && file[at + 2] === 1) {
      const count = file[at + 3]! * 2 ** shift;
      if (x === 0 || x + count > width) return -1;
      for (let i = 0; i < count; i++, x++) row.copyWithin(x * 4, x * 4 - 4, x * 4);
      // More than three would be a run no row is wide enough for.
      shift = Math.min(shift + 8, 24);
    } else {
      for (let i = 0; i < 4; i++) row[x * 4 + i] = file[at + i]!;
      x++;
      shift = 0;
    }
    at += 4;
  }
  return at;
}
