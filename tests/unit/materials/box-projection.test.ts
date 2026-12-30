// How the pictures of a surface lie on a body: upright and never mirrored on all six sides, in their size in mm, turned counter-clockwise, blended in a narrow band,
// and one side alone on a chamfer of 45 degrees.
import { describe, expect, it } from "vitest";
import { BOX_BLEND, boxSides, boxSlope, NUMBERS, tileAt, tilingOf, type Triple } from "../../../app/src/materials/box-projection.ts";
import { averageOf, brightnessOf, SEAM_BAND, seamlessPixels, slopesOf } from "../../../app/src/materials/surface-pixels.ts";
import { checker, drawn, noise } from "../../fixtures/surfaces/patterns.ts";

type V = Triple<number>;
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const plain = tilingOf({ tileWidth: 1, tileHeight: 1, rotation: 0 });
const at = (p: V, n: V, t = plain): { u: number; v: number; weight: number } => boxSides(NUMBERS, p, n, t).reduce((a, b) => (b.weight > a.weight ? b : a));
/** Which way on the body the picture runs to the right and up. */
function ways(n: V, t = plain): { right: V; up: V } {
  const from = at([0, 0, 0], n, t);
  const step = (k: "u" | "v"): V => [0, 1, 2].map((i) => at([0, 1, 2].map((j) => (i === j ? 1 : 0)) as unknown as V, n, t)[k] - from[k]) as unknown as V;
  return { right: step("u"), up: step("v") };
}
const SIDES: V[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

describe("the projection from the six sides of a box", () => {
  it.each(SIDES)("side %i %i %i: right times up looks out of the body, so nothing is mirrored, and up is +Z or, on top and bottom, +Y", (...n) => {
    const { right, up } = ways(n);
    cross(right, up).forEach((v, i) => expect(v).toBeCloseTo(n[i]!, 12));
    up.forEach((v, i) => expect(v).toBeCloseTo((n[2] === 0 ? [0, 0, 1] : [0, 1, 0])[i]!, 12));
    expect(at([3, 4, 5], n).weight).toBe(1);
  });

  it.each(SIDES)("side %i %i %i: a turn runs counter-clockwise seen from outside", (...n) => {
    const still = ways(n), turned = ways(n, tilingOf({ tileWidth: 1, tileHeight: 1, rotation: 90 }));
    // The right of the picture points where its top was.
    turned.right.forEach((v, i) => expect(v).toBeCloseTo(still.up[i]!, 12));
  });

  it("one tile is as large as it says", () => {
    const t = tilingOf({ tileWidth: 40, tileHeight: 25, rotation: 0 });
    expect(at([80, 50, 7], [0, 0, 1], t)).toMatchObject({ u: 2, v: 2 });
  });

  it("the shares add up to 1, and a face at 45 degrees or in a corner shows one side alone", () => {
    for (let i = 0; i < 500; i++) {
      const n: V = [Math.sin(i * 1.7), Math.sin(i * 2.9 + 1), Math.sin(i * 0.77 + 2)];
      expect(boxSides(NUMBERS, [1, 2, 3], n, plain).reduce((sum, s) => sum + s.weight, 0)).toBeCloseTo(1, 12);
    }
    for (const n of [[1, 0, 1], [0, 1, 1], [1, 1, 0], [-1, 0, 1], [1, 1, 1], [-1, 1, -1]] as V[]) expect(at([1, 2, 3], n).weight).toBeCloseTo(1, 9);
    expect(BOX_BLEND).toBeGreaterThan(0.05);
  });

  it("the slope on the body is the one of the height drawn on it", () => {
    const height = (u: number, v: number): number => 0.3 * Math.sin(2 * u + 0.4) + 0.2 * Math.cos(3 * v);
    const t = tilingOf({ tileWidth: 3, tileHeight: 2, rotation: 33 });
    for (const n of [...SIDES, [0.9, 0.1, 0.95], [0.5, -0.45, -0.2]] as V[]) {
      const total = (p: V): number => boxSides(NUMBERS, p, n, t).reduce((sum, s) => sum + s.weight * height(s.u, s.v), 0);
      const p: V = [0.7, -1.2, 2.1], h = 1e-5;
      const sides = boxSides(NUMBERS, p, n, t);
      const slopes = sides.map((s) => [0.6 * Math.cos(2 * s.u + 0.4), -0.6 * Math.sin(3 * s.v)]) as unknown as Triple<readonly [number, number]>;
      boxSlope(NUMBERS, slopes, sides, n, t).forEach((v, i) => {
        const moved = (d: number): V => p.map((x, k) => (k === i ? x + d : x)) as unknown as V;
        expect(v).toBeCloseTo((total(moved(h)) - total(moved(-h))) / (2 * h), 6);
      });
    }
  });
});

describe("one tile on a body", () => {
  const t = { tileWidth: 40, tileHeight: 25, rotation: 33 };
  it.each([...SIDES, [0.2, 0.9, 0.3], [1, 0, 1], [-0.1, -0.2, -5]] as V[])("where the surface looks to %f %f %f: a frame whose corner is a corner of the picture", (...n) => {
    const point: V = [71, -38, 12.5], tile = tileAt(t, point, n), tiling = tilingOf(t);
    const shares = boxSides(NUMBERS, point, n, tiling).map((s) => s.weight), main = shares.indexOf(Math.max(...shares)) as 0 | 1 | 2;
    expect(["x", "y", "z"][main]).toBe(tile.axis);
    const lies = (p: V): [number, number] => { const s = boxSides(NUMBERS, p, n, tiling)[main]; return [s.u, s.v]; };
    const moved = (a: number, b: number): V => tile.origin.map((v, i) => v + tile.across[i]! * a + tile.up[i]! * b) as unknown as V;
    const [u, v] = lies(tile.origin), [pu, pv] = lies(point);
    expect([u, v].map((x) => Math.abs(x - Math.round(x)) < 1e-9)).toEqual([true, true]);
    expect([pu - u, pv - v].every((x) => x >= -1e-9 && x < 1 + 1e-9)).toBe(true);
    [lies(moved(tile.width, 0)), lies(moved(0, tile.height))].forEach(([a, b], i) => {
      expect(a - u).toBeCloseTo(i === 0 ? 1 : 0, 9);
      expect(b - v).toBeCloseTo(i === 0 ? 0 : 1, 9);
    });
    // Right-handed, out of the body, and in the plane through the point.
    cross(tile.across, tile.up).forEach((x, i) => expect(x).toBeCloseTo(tile.normal[i]!, 12));
    expect(tile.normal[main]).toBe(Math.sign(n[main]));
    expect(tile.origin[main]).toBeCloseTo(point[main], 12);
  });
});

describe("the numbers of a picture", () => {
  it("without edges: the picture goes on where it repeats, only a band at the edges changes, and the file's pixels stay", () => {
    for (const [w, h] of [[64, 64], [65, 47], [1, 5]] as const) {
      const ramp = drawn(w, h, (x, y) => [Math.round(255 * x), Math.round(255 * y), 100]), before = Uint8Array.from(ramp.rgba), out = seamlessPixels(ramp);
      const at = (p: typeof ramp, x: number, y: number, c: number): number => p.rgba[(y * w + x) * 4 + c]!;
      expect(ramp.rgba).toEqual(before);
      expect(seamlessPixels(ramp)).toBe(out);
      if (w < 10) continue;
      for (let y = 0; y < h; y++) expect(Math.abs(at(out, 0, y, 0) - at(out, w - 1, y, 0)), `row ${y}`).toBeLessThan(12);
      for (let x = 0; x < w; x++) expect(Math.abs(at(out, x, 0, 1) - at(out, x, h - 1, 1)), `column ${x}`).toBeLessThan(12);
      const inside = Math.ceil(w * SEAM_BAND) + 1, low = Math.ceil(h * SEAM_BAND) + 1;
      expect([at(out, inside, low, 0), at(out, inside, low, 1)]).toEqual([at(ramp, inside, low, 0), at(ramp, inside, low, 1)]);
    }
    // Every byte is still a full pixel.
    expect(seamlessPixels(noise(32)).rgba.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true);
  });

  it("the average is the one of the light", () => {
    expect(averageOf(drawn(2, 2, (x) => (x < 0.5 ? [255, 0, 80] : [0, 0, 80])))).toEqual({ color: "#bc0050", value: expect.any(Number) as number });
    expect(averageOf(drawn(2, 2, () => [51, 51, 51]))).toEqual({ color: "#333333", value: 0.2 });
  });

  it("brightness: grey stays what it is, colours count as the eye sees them", () => {
    for (const v of [0, 1, 77, 128, 254, 255]) expect(brightnessOf(drawn(1, 1, () => [v, v, v]))[0]).toBe(v);
    const [red, green] = brightnessOf(checker(2));
    expect(green!).toBeGreaterThan(red!);
  });

  it("a height that rises to the right and to the top has that slope, also over the seam", () => {
    const size = 16, ramp = drawn(size, size, (x, y) => { const v = Math.round(64 + 64 * x + 32 * (1 - y)); return [v, v, v]; });
    const slopes = slopesOf(ramp), middle = (8 * size + 8) * 2;
    expect(slopes[middle]).toBeCloseTo(64 / 255, 1);
    expect(slopes[middle + 1]).toBeCloseTo(32 / 255, 1);
    // At the left edge the picture falls back to its beginning.
    expect(slopes[8 * size * 2]!).toBeLessThan(0);
  });
});
