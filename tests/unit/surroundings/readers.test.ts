// Pictures of surroundings from files that may come from anywhere: every way of packing gives the same picture, and a file that is damaged, cut off, disguised, far too
// large or of an unknown kind is refused with its own code, quickly and without taking much memory.
import { readFileSync } from "node:fs";
import { zlibSync } from "three/examples/jsm/libs/fflate.module.js";
import { describe, expect, it } from "vitest";
import { prepareSurroundings, openSurroundings } from "../../../app/src/surroundings/prepare.ts";
import type { LightPictureProblem } from "../../../app/src/surroundings/problem.ts";
import { cleanLight, LIGHT_OF, MAX_LIGHT, putLight, readSurroundings, writeSurroundings } from "../../../app/src/surroundings/rgbe.ts";
import { directionsPicture, irradiance, madePicture, sunPicture } from "./pictures-made.ts";

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const joined = (...parts: (Uint8Array | readonly number[])[]): Uint8Array<ArrayBuffer> => {
  const all = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  all.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};

const W = 32, H = 16;
/** The picture of the files in tests/fixtures/light, which were written with OpenEXR itself. */
const lightAt = (x: number, y: number): [number, number, number] => [x / 8, y / 4, x === 5 && y === 3 ? 900 : 0.25];
const wanted = madePicture(W, (_, x, y) => lightAt(x, y));

/** A flat Radiance file; rows as they are given. */
const flatHdr = (header: string, rgbe: Uint8Array): Uint8Array<ArrayBuffer> => joined(text(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n${header}\n`), rgbe);

const HALF = 1, FLOAT = 2;
interface ExrOptions {
  width?: number;
  height?: number;
  compression?: number;
  type?: number;
  tile?: number;
  channels?: string[];
  light?: (x: number, y: number) => readonly number[];
  flags?: number;
  version?: number;
  /** Changes the header entries. */
  extra?: Uint8Array;
  window?: readonly number[];
}
const i32 = (...v: number[]): Uint8Array => new Uint8Array(Int32Array.from(v).buffer);
const entry = (name: string, type: string, value: Uint8Array | number[]): Uint8Array => joined(text(`${name}\0${type}\0`), i32(value.length), value);
const halfBits = (v: number): number => {
  if (Number.isNaN(v)) return 0x7e00;
  if (Math.abs(v) === Infinity) return v > 0 ? 0x7c00 : 0xfc00;
  if (v === 0) return 0;
  const e = Math.floor(Math.log2(Math.abs(v)));
  return (v < 0 ? 0x8000 : 0) | ((e + 15) << 10) | Math.round((Math.abs(v) / 2 ** e - 1) * 1024);
};

/** An OpenEXR file made here: not packed, or packed with RLE or ZIP; in rows or tiles. */
function exr({ width = W, height = H, compression = 3, type = HALF, tile, channels = ["B", "G", "R"], light = lightAt, flags = 0, version = 2, extra, window }: ExrOptions = {}): Uint8Array<ArrayBuffer> {
  const header = joined(
    [0x76, 0x2f, 0x31, 0x01, version, flags | (tile ? 2 : 0), 0, 0],
    entry("channels", "chlist", joined(...channels.map((c) => joined(text(`${c}\0`), i32(type, 0, 1, 1))), [0])),
    entry("compression", "compression", [compression]),
    entry("dataWindow", "box2i", i32(...(window ?? [0, 0, width - 1, height - 1]))),
    ...(tile ? [entry("tiles", "tiledesc", joined(i32(tile, tile), [0]))] : []),
    ...(extra ? [extra] : []),
    [0],
  );
  const rows = tile ?? (compression === 3 ? 16 : 1), columns = tile ?? width, blocks: Uint8Array[] = [];
  for (let y = 0; y < height; y += rows)
    for (let x = 0; x < width; x += columns) {
      const right = Math.min(width, x + columns), below = Math.min(height, y + rows), bytes: number[] = [];
      for (let row = y; row < below; row++)
        for (const c of channels)
          for (let column = x; column < right; column++) {
            const v = light(column, row)[{ R: 0, G: 1, B: 2 }[c] ?? 0] ?? 0;
            if (type === HALF) bytes.push(halfBits(v) & 255, halfBits(v) >> 8);
            else bytes.push(...new Uint8Array(Float32Array.of(v).buffer));
          }
      const plain = Uint8Array.from(bytes), packed = pack(plain, compression);
      const data = packed.length < plain.length ? packed : plain;
      blocks.push(joined(tile ? i32(x / tile, y / tile, 0, 0, data.length) : i32(y, data.length), data));
    }
  const table = new Uint8Array(blocks.length * 8), view = new DataView(table.buffer);
  blocks.reduce((at, b, i) => (view.setBigUint64(i * 8, BigInt(at), true), at + b.length), header.length + table.length);
  return joined(header, table, ...blocks);
}
function pack(plain: Uint8Array, compression: number): Uint8Array {
  if (compression === 0) return plain;
  const half = (plain.length + 1) >> 1, mixed = plain.map((_, i) => plain[i < half ? i * 2 : (i - half) * 2 + 1]!);
  const steps = mixed.map((v, i) => (i === 0 ? v : v - mixed[i - 1]! + 128));
  if (compression !== 1) return zlibSync(steps);
  const out: number[] = [];
  for (let i = 0; i < steps.length; ) {
    let run = 1;
    while (run < 128 && steps[i + run] === steps[i] && i + run < steps.length) run++;
    if (run > 2) out.push(run - 1, steps[i]!);
    else out.push(256 - run, ...steps.subarray(i, i + run));
    i += run;
  }
  return Uint8Array.from(out);
}

const read = async (file: Uint8Array) => {
  const result = await prepareSurroundings(file);
  if (!result.ok) throw new Error(JSON.stringify(result.problem));
  return result.picture;
};
const problemOf = async (file: Uint8Array): Promise<LightPictureProblem> => {
  const result = await prepareSurroundings(file);
  if (result.ok) throw new Error("it was taken");
  return result.problem;
};
/** Within what four bytes per pixel can hold. */
function sameLight(rgbe: Uint8Array): void {
  let worst = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = (y * W + x) * 4, scale = LIGHT_OF[rgbe[at + 3]!]!, light = lightAt(x, y), most = Math.max(...light);
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(rgbe[at + c]! * scale - light[c]!) / most);
    }
  expect(worst).toBeLessThanOrEqual(1 / 255);
}

describe("light in four bytes", () => {
  it("keeps every pixel that was in four bytes as it was, and makes what is no light clean", () => {
    const out = new Uint8Array(4);
    for (const pixel of [[128, 0, 0, 1], [255, 3, 128, 128], [200, 255, 1, 148], [128, 127, 9, 136]]) {
      const by = LIGHT_OF[pixel[3]!]!;
      putLight(out, 0, pixel[0]! * by, pixel[1]! * by, pixel[2]! * by);
      expect([...out]).toEqual(pixel);
    }
    expect([NaN, -1, -Infinity, Infinity, 3e38, 0.5].map(cleanLight)).toEqual([0, 0, 0, 65504, MAX_LIGHT, 0.5]);
    putLight(out, 0, MAX_LIGHT, 0, 0);
    expect([...out]).toEqual([255, 0, 0, 148]);
  });

  it("the file in the project gives the same pixels again, is always the same, and nothing else is read as one", () => {
    const { rgbe } = directionsPicture(128), file = writeSurroundings(128, 64, rgbe);
    expect(writeSurroundings(128, 64, rgbe)).toEqual(file);
    expect(readSurroundings(file)).toEqual({ width: 128, height: 64, rgbe });
    expect(() => readSurroundings(file.subarray(0, file.length - 1))).toThrow(/damaged/);
    expect(() => readSurroundings(joined(file, [0]))).toThrow(/behind/);
    expect(() => readSurroundings(text("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 9999 +X 9999\n"))).toThrow(/cut off/);
    expect(() => readSurroundings(flatHdr("\n-Y 16 +X 32", wanted.rgbe))).toThrow(/Row 0/);
  });
});

describe("a .hdr file", () => {
  it("is read however its rows are packed and whichever way they run", async () => {
    const { rgbe } = wanted;
    expect((await read(writeSurroundings(W, H, rgbe))).rgbe).toEqual(rgbe);
    expect((await read(flatHdr("EXPOSURE=2\n# a remark\n\n-Y 16 +X 32", rgbe))).rgbe).toEqual(rgbe);
    const turned = new Uint8Array(rgbe.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) turned.set(rgbe.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), ((H - 1 - y) * W + (W - 1 - x)) * 4);
    expect((await read(flatHdr("\n+Y 16 -X 32", turned))).rgbe).toEqual(rgbe);
    // The old way: 1, 1, 1, n repeats the pixel before.
    const row = [9, 8, 7, 130, 1, 1, 1, 31];
    const old = await read(flatHdr("\n-Y 16 +X 32", joined(...Array.from({ length: H }, () => row))));
    expect([...old.rgbe.subarray(0, 4)]).toEqual([...old.rgbe.subarray(-4)]);
    // What was read is what is kept.
    const again = await openSurroundings((await read(writeSurroundings(W, H, rgbe))).file);
    expect(again.rgbe).toEqual(rgbe);
    expect(again.view).toMatchObject({ width: W, height: H });
    expect([...again.thumbnail.subarray(1, 4)]).toEqual([...text("PNG")]);
  });

  it("is refused with its reason", async () => {
    const whole = writeSurroundings(W, H, wanted.rgbe);
    for (const cut of [40, 60, 70, 200, whole.length - 1]) expect(await problemOf(whole.subarray(0, cut)), `cut at ${cut}`).toMatchObject({ code: "HC-LIGHT-005" });
    // A run that goes beyond its row.
    const bad = whole.slice();
    bad[whole.indexOf(10, 45) + 5] = 255;
    expect(await problemOf(bad)).toMatchObject({ code: "HC-LIGHT-005" });
    expect(await problemOf(flatHdr("\n-Y 16 +X 32", joined(...Array.from({ length: H * W }, () => [1, 1, 1, 255]))))).toMatchObject({ code: "HC-LIGHT-005" });
    expect(await problemOf(text("#?RADIANCE\nFORMAT=32-bit_rle_xyze\n\n-Y 16 +X 32\n"))).toEqual({ code: "HC-LIGHT-002", what: "colors" });
    expect(await problemOf(text("#?RADIANCE\n\n+X 32 -Y 16\n"))).toEqual({ code: "HC-LIGHT-002", what: "layout" });
    expect(await problemOf(text("#?RADIANCE\n\nhow large?\n"))).toMatchObject({ code: "HC-LIGHT-005" });
    expect(await problemOf(joined(text("#?RADIANCE\n"), new Uint8Array(200_000).fill(65)))).toMatchObject({ code: "HC-LIGHT-005" });
  });
});

describe("a .exr file", () => {
  it("is read in every way of packing, with half and whole numbers, in rows and tiles", async () => {
    for (const compression of [0, 1, 2, 3])
      for (const type of [HALF, FLOAT])
        for (const tile of [undefined, 13]) sameLight((await read(exr({ compression, type, ...(tile ? { tile } : {}) }))).rgbe);
    // Other parts of the picture are passed over, and a window that does not begin at 0 is where it is.
    sameLight((await read(exr({ channels: ["A", "B", "G", "R", "Z"] }))).rgbe);
    sameLight((await read(exr({ window: [0, 0, W - 1, H - 1] }))).rgbe);
    const grey = await read(exr({ channels: ["Y"], light: () => [0.5] }));
    expect([...grey.rgbe.subarray(0, 4)]).toEqual([128, 128, 128, 128]);
  });

  it("written by OpenEXR itself is read too", async () => {
    // B44 keeps four by four numbers in 14 bytes: the bright pixel spoils its neighbours, so only the rest is compared.
    for (const name of ["zip", "piz", "pxr24"]) sameLight((await read(new Uint8Array(readFileSync(`tests/fixtures/light/${name}.exr`)))).rgbe);
    const { rgbe } = await read(new Uint8Array(readFileSync("tests/fixtures/light/b44.exr")));
    for (const [x, y] of [[20, 12], [31, 15], [12, 9]] as const) {
      const at = (y * W + x) * 4, by = LIGHT_OF[rgbe[at + 3]!]!, light = lightAt(x, y);
      for (let c = 0; c < 3; c++) expect(rgbe[at + c]! * by).toBeCloseTo(light[c]!, 0);
    }
    expect(await problemOf(new Uint8Array(readFileSync("tests/fixtures/light/dwaa.exr")))).toEqual({ code: "HC-LIGHT-002", what: "compression" });
  });

  it("has no light where a number is none", async () => {
    const odd = [NaN, -5, -Infinity, Infinity];
    for (const type of [HALF, FLOAT]) {
      const { rgbe } = await read(exr({ type, light: (x) => [odd[x % 4]!, 0, 0] }));
      expect([0, 1, 2].map((x) => rgbe[x * 4]! * LIGHT_OF[rgbe[x * 4 + 3]!]!)).toEqual([0, 0, 0]);
      expect(rgbe[12]! * LIGHT_OF[rgbe[15]!]!).toBeGreaterThan(65_000);
      expect(rgbe[12]! * LIGHT_OF[rgbe[15]!]!).toBeLessThan(66_000);
    }
  });

  it("is refused with its reason", async () => {
    const whole = exr();
    for (let cut = 9; cut < whole.length; cut += 7) expect(["HC-LIGHT-005"], `cut at ${cut}`).toContain((await problemOf(whole.subarray(0, cut))).code);
    expect(await problemOf(exr({ version: 3 }))).toMatchObject({ code: "HC-LIGHT-005" });
    expect(await problemOf(exr({ flags: 8 }))).toEqual({ code: "HC-LIGHT-002", what: "deep" });
    expect(await problemOf(exr({ flags: 16 }))).toEqual({ code: "HC-LIGHT-002", what: "parts" });
    expect(await problemOf(exr({ channels: ["Z"] }))).toEqual({ code: "HC-LIGHT-002", what: "channels" });
    expect(await problemOf(exr({ extra: entry("envmap", "envmap", [1]) }))).toEqual({ code: "HC-LIGHT-002", what: "cube" });
    expect(await problemOf(exr({ window: [5, 5, 4, 4] }))).toMatchObject({ code: "HC-LIGHT-005" });
  });

  it("that would unpack to much more than its picture takes no more room than the picture", async () => {
    // A block of 64 MB of zeros where 3 KB belong.
    const bomb = zlibSync(new Uint8Array(64 * 1024 * 1024)), whole = exr({ compression: 3, height: 16 });
    const at = whole.length - new DataView(whole.buffer).getUint32(whole.length - lastBlock(whole) - 4, true) - 8;
    const evil = joined(whole.subarray(0, at), i32(0, bomb.length), bomb);
    // Larger than an unpacked block may be; and one that fits but is longer inside.
    expect(await problemOf(evil)).toMatchObject({ code: "HC-LIGHT-005" });
    const small = zlibSync(new Uint8Array(1024 * 1024));
    expect(await problemOf(joined(whole.subarray(0, at), i32(0, small.length), small))).toMatchObject({ code: "HC-LIGHT-005" });
  });
  it("packed for the other reader, a tile is refused that would take that one far more room than the file says", async () => {
    // Brightness alone in halves: 2 bytes of each pixel in the file, 16 in that reader. The tiles are never reached here.
    const tiles = (tile: number): Uint8Array => exr({ compression: 5, channels: ["Y"], tile, window: [0, 0, 16383, 8191] });
    expect(await problemOf(tiles(16384))).toEqual({ code: "HC-LIGHT-002", what: "layout" });
    expect(await problemOf(tiles(4096))).toMatchObject({ code: "HC-LIGHT-005" });
  });

  /** The packed length of the only block. */
  function lastBlock(file: Uint8Array): number {
    const view = new DataView(file.buffer);
    for (let n = 1; n < file.length; n++) if (view.getUint32(file.length - n - 4, true) === n) return n;
    throw new Error("no block");
  }

  // PIZ is not among them: its reader can go round in circles, which only the worker ends (jobs.test.ts and the test of the whole program).
  it("changed at random is refused or read, never more", async () => {
    let seed = 7;
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const files = [exr(), exr({ compression: 1, tile: 8 }), ...["pxr24", "b44"].map((n) => new Uint8Array(readFileSync(`tests/fixtures/light/${n}.exr`))), writeSurroundings(W, H, wanted.rgbe)];
    let refused = 0;
    for (let i = 0; i < 1500; i++) {
      const file = files[i % files.length]!.slice();
      for (let n = 0; n <= random(4); n++) file[random(file.length)] = random(256);
      const result = await prepareSurroundings(file);
      if (!result.ok) refused++;
      else for (let at = 3; at < result.picture.rgbe.length; at += 4) if (result.picture.rgbe[at]! > 148) throw new Error("too bright");
    }
    expect(refused).toBeGreaterThan(300);
  }, 60_000);
});

describe("what is taken as light at all", () => {
  it("goes by the content, the size and the shape, before any room is made", async () => {
    expect(await problemOf(text("no picture at all"))).toEqual({ code: "HC-LIGHT-001" });
    expect(await problemOf(new Uint8Array(0))).toEqual({ code: "HC-LIGHT-001" });
    expect(await problemOf(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10))).toEqual({ code: "HC-LIGHT-001" });
    const size = (width: number, height: number): Uint8Array => text(`#?RADIANCE\n\n-Y ${height} +X ${width}\n`);
    expect(await problemOf(size(999_999_999, 499_999_999))).toEqual({ code: "HC-LIGHT-003", what: "pixels", actual: 999_999_999, allowed: 16384 });
    expect(await problemOf(exr({ window: [-1_000_000_000, 0, 1_000_000_000, 1_000_000_000] }))).toMatchObject({ code: "HC-LIGHT-003", what: "pixels" });
    expect(await problemOf(size(16, 8))).toEqual({ code: "HC-LIGHT-003", what: "small", actual: 16, allowed: 32 });
    expect(await problemOf(size(1920, 1080))).toEqual({ code: "HC-LIGHT-004", width: 1920, height: 1080 });
    expect(await problemOf(size(1024, 1024))).toEqual({ code: "HC-LIGHT-004", width: 1024, height: 1024 });
    // It says 16K and holds nothing.
    const begun = performance.now();
    expect(await problemOf(size(16384, 8192))).toMatchObject({ code: "HC-LIGHT-005" });
    expect(performance.now() - begun).toBeLessThan(2000);
  });

  it("one that is a few pixels off is made exactly twice as wide as high", async () => {
    for (const [w, h] of [[200, 101], [202, 100], [201, 100]] as const) {
      const { width, height, rgbe } = await read(flatHdr(`\n-Y ${h} +X ${w}`, new Uint8Array(w * h * 4).fill(128)));
      expect([width, height]).toEqual([200, 100]);
      expect(rgbe.every((v) => v === 128)).toBe(true);
    }
  });

  it("a wider picture is made smaller without losing light, also that of a small sun", async () => {
    const sun = sunPicture(6000, { azimuth: 40, elevation: 35, radius: 3, light: 40_000, sky: 0.1 });
    const { width, height, rgbe, from } = await read(writeSurroundings(sun.width, sun.height, sun.rgbe));
    expect([width, height, from]).toEqual([4096, 2048, { width: 6000, height: 3000 }]);
    const before = irradiance(sun, [0, 0, 1])[1]!, after = irradiance({ width, height, rgbe }, [0, 0, 1])[1]!;
    expect(after / before).toBeGreaterThan(0.99);
    expect(after / before).toBeLessThan(1.01);
  }, 60_000);
});
