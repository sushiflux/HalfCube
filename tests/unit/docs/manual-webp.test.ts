// The pictures of the HTML manual as lossless WebP (scripts/docs-html/webp.mjs, shrink-png.mjs). The sums below belong to files that libwebp decoded to
// exactly the pixels given here; a change of the encoder needs that check again (any program that opens WebP, compared with the source). That the real
// pictures load in the program is checked by tests/e2e/specs/manual-pictures.spec.ts.
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as webpModule from "../../../scripts/docs-html/webp.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as shrinkModule from "../../../scripts/docs-html/shrink-png.mjs";

const { encodeWebp } = webpModule as unknown as { encodeWebp: (rgb: Buffer, width: number, height: number) => Buffer };
const { shrinkPicture, webpName } = shrinkModule as unknown as { shrinkPicture: (png: Buffer) => { data: Buffer; webp: boolean }; webpName: (name: string) => string };

type Pixel = (x: number, y: number) => [number, number, number];
/** One picture for every way through the encoder: one colour, 2, 4, 16 and 256 colours, more colours, one pixel wide, larger than one tile. */
const PICTURES: Record<string, [number, number, Pixel, string]> = {
  "one-colour": [1, 1, () => [31, 117, 174], "bc35f1b77bc2c575"],
  "two-colours": [37, 11, (x, y) => ((x * y) % 5 === 0 ? [0, 0, 0] : [255, 255, 255]), "4ed76f87dfed7ce8"],
  "four-colours": [70, 33, (x, y) => [((x >> 3) % 2) * 200, ((y >> 2) % 2) * 90, 40], "da72e3dbe062d05b"],
  "sixteen-colours": [129, 65, (x, y) => [((x * 7 + y * 3) % 16) * 16, 20, 255 - ((x * 7 + y * 3) % 16) * 9], "f67b57f8076f6fee"],
  "many-colours": [300, 200, (x, y) => [((x * x + y * 31) >> 3) & 255, ((x * x + y * 31) >> 3) & 255, (x >> 5) & 0], "20d412e5a726fbaf"],
  shading: [200, 150, (x, y) => [(x + y) & 255, (x * 2 + (y >> 1)) & 255, (x ^ y) & 255], "603c853414b858aa"],
  narrow: [1, 90, (_x, y) => [y * 2, 255 - y, (y * 37) & 255], "b65b8aace7782717"],
};
const pixelsOf = ([width, height, pixel]: (typeof PICTURES)[string]) => Buffer.from(Array.from({ length: width * height }, (_, i) => pixel(i % width, Math.floor(i / width))).flat());

describe("encodeWebp", () => {
  for (const [name, picture] of Object.entries(PICTURES)) {
    it(`writes the checked file: ${name}`, () => {
      const file = encodeWebp(pixelsOf(picture), picture[0], picture[1]);
      expect(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 16)).toBe("RIFFWEBPVP8L");
      expect(file.readUInt32LE(4)).toBe(file.length - 8);
      const size = file.readUInt32LE(21);
      expect([(size & 16383) + 1, ((size >>> 14) & 16383) + 1]).toEqual([picture[0], picture[1]]);
      expect(createHash("sha256").update(file).digest("hex").slice(0, 16)).toBe(picture[3]);
    });
  }

  it("refuses a size that does not fit the pixels", () => {
    expect(() => encodeWebp(Buffer.alloc(12), 2, 3)).toThrow(/size/);
    expect(() => encodeWebp(Buffer.alloc(0), 0, 0)).toThrow(/size/);
  });
});

describe("shrinkPicture", () => {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    data.copy(out, 8);
    return out;
  };
  const png = (channels: 3 | 4, alpha = 255, extra: Buffer[] = []) => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(80, 0);
    header.writeUInt32BE(40, 4);
    header.set([8, channels === 3 ? 2 : 6, 0, 0, 0], 8);
    const rows = Buffer.alloc(40 * (80 * channels + 1));
    for (let y = 0; y < 40; y += 1) for (let x = 0; x < 80; x += 1) rows.set([x % 9 ? 250 : 20, 60, 90, alpha].slice(0, channels), y * (80 * channels + 1) + 1 + x * channels);
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), ...extra, chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
  };

  it("makes a WebP of an opaque screenshot and keeps the size in pixels", () => {
    const { data, webp } = shrinkPicture(png(4));
    expect(webp).toBe(true);
    expect((data.readUInt32LE(21) & 16383) + 1).toBe(80);
  });

  it("leaves a transparent picture and one with a colour profile a PNG", () => {
    const transparent = png(4, 128);
    expect(shrinkPicture(transparent)).toEqual({ data: transparent, webp: false });
    expect(shrinkPicture(png(3, 255, [chunk("iCCP", Buffer.from("x\0\0"))])).webp).toBe(false);
  });

  it("names the WebP after the PNG", () => {
    expect(webpName("bilder/a.PNG")).toBe("bilder/a.webp");
    expect(webpName("bilder/a.svg")).toBe("bilder/a.svg");
  });
});
