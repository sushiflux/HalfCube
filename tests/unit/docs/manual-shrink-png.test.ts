// The PNG screenshots of the HTML manual get a palette (scripts/docs-html/shrink-png.mjs): same size in pixels, frequent colours exact, and everything
// the step cannot keep faithfully stays byte for byte.
import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as shrinkModule from "../../../scripts/docs-html/shrink-png.mjs";

const { shrinkPng, pngChunks } = shrinkModule as unknown as {
  shrinkPng: (png: Buffer) => Buffer;
  pngChunks: (png: Buffer) => { type: string; data: Buffer }[];
};

/** A PNG with `channels` 3 or 4, unfiltered rows; the CRCs are not looked at. */
function png(width: number, height: number, channels: 3 | 4, pixel: (x: number, y: number) => number[]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    data.copy(out, 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, channels === 3 ? 2 : 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * channels + 1));
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rows.set(pixel(x, y), y * (width * channels + 1) + 1 + x * channels);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
}

const interface_ = (x: number) => (x % 7 === 0 ? [15, 29, 42] : [255, 255, 255]);

describe("shrinkPng", () => {
  it("writes a screenshot with a palette, pixel for pixel the same when its colours are few", () => {
    for (const channels of [3, 4] as const) {
      const source = png(60, 40, channels, (x) => [...interface_(x), ...(channels === 4 ? [255] : [])]);
      const out = shrinkPng(source);
      expect(out.length).toBeLessThan(source.length);
      const chunks = pngChunks(out);
      const header = chunks[0]!.data;
      expect([header.readUInt32BE(0), header.readUInt32BE(4), header[9]]).toEqual([60, 40, 3]);
      const table = chunks.find((c) => c.type === "PLTE")!.data;
      const rows = inflateSync(chunks.find((c) => c.type === "IDAT")!.data);
      for (let x = 0; x < 60; x += 1) {
        const index = rows[1 + x]!;
        expect([...table.subarray(index * 3, index * 3 + 3)]).toEqual(interface_(x));
      }
    }
  });

  it("leaves a picture with soft shading and one with transparency as they are", () => {
    const shading = png(64, 64, 3, (x, y) => [x * 4, y * 4, (x + y) * 2]);
    expect(shrinkPng(shading)).toBe(shading);
    const transparent = png(60, 40, 4, (x) => [...interface_(x), x === 3 ? 0 : 255]);
    expect(shrinkPng(transparent)).toBe(transparent);
  });
});
