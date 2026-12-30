// The filling of a view: which points are filled, with what, and the limits of it.
import { describe, expect, it } from "vitest";
import { SHADE_LIMITS, shadeSizes } from "../../../../app/src/drawing/shade/limits.ts";
import { shadePicture, type ShadeRefused } from "../../../../app/src/drawing/shade/raster.ts";
import type { ShadeBody, ShadeMesh, ShadeRequest } from "../../../../app/src/drawing/types.ts";
import { basisOf } from "../../../../app/src/drawing/viewspace.ts";

/** A flat mesh seen from above: corners (x, y, z), three per triangle; the normals look up unless said otherwise. */
function mesh(corners: readonly (readonly [number, number, number])[], indices: readonly number[], normal: readonly [number, number, number] = [0, 0, 1], faces?: readonly number[]): ShadeMesh {
  return {
    origin: { x: 0, y: 0, z: 0 },
    positions: new Float32Array(corners.flat()),
    normals: new Float32Array(corners.flatMap(() => [...normal])),
    indices: new Uint32Array(indices),
    triangleFace: new Uint32Array(faces ?? Array.from({ length: indices.length / 3 }, () => 0)),
  };
}

const square = (x0: number, y0: number, x1: number, y1: number, z = 0, faces?: readonly number[]) =>
  mesh([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 1, 2, 0, 2, 3], [0, 0, 1], faces);

const body = (m: ShadeMesh, color = "#3470aa", over: Partial<ShadeBody> = {}): ShadeBody => ({ mesh: m, color, ...over });

/** Looking down on a box of 10 x 10 mm with one point per mm. */
const request = (bodies: readonly ShadeBody[], size = 10, over: Partial<ShadeRequest> = {}): ShadeRequest => ({
  key: "k", basis: basisOf("top"), box: { minU: 0, maxU: 10, minV: 0, maxV: 10 }, columns: size, rows: size, bodies, ...over,
});

const pixel = (p: { rgb: Uint8Array; columns: number }, x: number, y: number): string => [0, 1, 2].map((c) => p.rgb[3 * (y * p.columns + x) + c]).join();
const filled = (p: { rgb: Uint8Array }): boolean[] => Array.from({ length: p.rgb.length / 3 }, (_, i) => p.rgb[3 * i] !== 255 || p.rgb[3 * i + 1] !== 255 || p.rgb[3 * i + 2] !== 255);

describe("the fill rule", () => {
  it("fills a square of two triangles completely, and no point beside it", () => {
    const p = shadePicture(request([body(square(2, 2, 8, 8))]));
    expect(filled(p).filter(Boolean)).toHaveLength(36);
  });

  it("gives every point of triangles that share edges to exactly one of them", () => {
    // A fan about a middle point, with corners that lie on middles of points as well as between them.
    const rim: [number, number, number][] = [[0.5, 0.5, 0], [5, 0.5, 0], [9.5, 0.5, 0], [9.5, 3.3, 0], [9.5, 9.5, 0], [4.5, 9.5, 0], [0.5, 9.5, 0], [0.5, 5.5, 0]];
    const middle: [number, number, number] = [4.5, 4.5, 0];
    const alone = rim.map((a, i) => filled(shadePicture(request([body(mesh([middle, a, rim[(i + 1) % rim.length]!], [0, 1, 2]))]))));
    const together = filled(shadePicture(request([body(mesh([middle, ...rim], rim.flatMap((_, i) => [0, i + 1, ((i + 1) % rim.length) + 1])))])));
    const times = together.map((_, at) => alone.filter((one) => one[at]).length);
    expect(Math.max(...times)).toBe(1);
    expect(times.map((t) => t === 1)).toEqual(together);
    // The rim runs through middles of points: of each pair of opposite sides one is in.
    expect(together.filter(Boolean)).toHaveLength(81);
  });

  it("draws nothing of a triangle that faces away", () => {
    const away = mesh([[2, 2, 0], [2, 8, 0], [8, 2, 0]], [0, 1, 2], [0, 0, -1]);
    expect(filled(shadePicture(request([body(away)]))).some(Boolean)).toBe(false);
  });
});

describe("which face is seen and how bright it is", () => {
  it("shows the nearer body, whatever the order", () => {
    const low = body(square(0, 0, 10, 10, 0), "#000000"), high = body(square(0, 0, 10, 10, 5), "#c86400");
    for (const bodies of [[low, high], [high, low]]) expect(pixel(shadePicture(request(bodies)), 4, 4)).toBe(pixel(shadePicture(request([high])), 0, 0));
  });

  it("gives flush faces to the first body, also when rounding puts one a hair in front", () => {
    const first = body(square(0, 0, 10, 10, 1), "#000000"), second = body(square(0, 0, 10, 10, 1.0000001), "#c86400");
    expect(pixel(shadePicture(request([first, second])), 4, 4)).toBe(pixel(shadePicture(request([first])), 0, 0));
  });

  it("colours a face of its own and leaves white only where nothing is", () => {
    const p = shadePicture(request([body(square(0, 0, 10, 10, 0, [0, 1]), "#ffffff", { faceColors: new Map([[1, "#c86400"]]) })]));
    expect(filled(p).every(Boolean)).toBe(true);
    expect(new Set(Array.from({ length: 100 }, (_, i) => pixel(p, i % 10, Math.floor(i / 10)))).size).toBe(2);
    expect(Math.max(...p.rgb)).toBeLessThanOrEqual(250);
  });

  it("is brightest on top and darkest on the right of the pictorial view", () => {
    const basis = basisOf("pictorial");
    const seen = (corners: readonly (readonly [number, number, number])[], normal: readonly [number, number, number]) => {
      const p = shadePicture({ key: "k", basis, box: { minU: -10, maxU: 10, minV: -10, maxV: 10 }, columns: 20, rows: 20, bodies: [body(mesh(corners, [0, 1, 2], normal), "#808080")] });
      return Math.min(...p.rgb);
    };
    const top = seen([[0, 0, 0], [5, 0, 0], [0, 5, 0]], [0, 0, 1]);
    const front = seen([[0, 0, 0], [5, 0, 0], [0, 0, 5]], [0, -1, 0]);
    const right = seen([[0, 0, 0], [0, 5, 0], [0, 0, 5]], [1, 0, 0]);
    expect(top).toBeGreaterThan(front);
    expect(front).toBeGreaterThan(right);
  });

  it("draws a body where it is placed", () => {
    const turn = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    const p = shadePicture(request([body(square(0, 0, 4, 2), "#3470aa", { place: { move: { x: 5, y: 3, z: 0 }, turn } })]));
    // A quarter turn about z and then moved: x from 3 to 5, y from 3 to 7 (rows from above: 3 to 6).
    const at = filled(p).flatMap((f, i) => (f ? [[i % 10, Math.floor(i / 10)]] : []));
    expect([Math.min(...at.map((a) => a[0]!)), Math.max(...at.map((a) => a[0]!)), Math.min(...at.map((a) => a[1]!)), Math.max(...at.map((a) => a[1]!))]).toEqual([3, 4, 3, 6]);
  });

  it("cuts off what lies beyond the picture and leaves out what is no place", () => {
    const beyond = shadePicture(request([body(square(-50, -50, 50, 50))]));
    expect(filled(beyond).every(Boolean)).toBe(true);
    const broken = shadePicture(request([body(mesh([[0, 0, 0], [Number.NaN, 0, 0], [0, 5, 0], [1e30, 0, 0]], [0, 1, 2, 0, 3, 2, 0, 9, 2]))]));
    expect(broken.skipped).toBe(3);
    expect(filled(broken).some(Boolean)).toBe(false);
  });

  it("gives the same bytes for the same request", () => {
    const bodies = [body(square(1, 1, 9, 7, 2)), body(square(0.3, 0.2, 6.6, 9.9, 1), "#c99c2e")];
    const a = shadePicture(request(bodies, 137)), b = shadePicture(request(bodies, 137));
    expect(Buffer.from(a.rgb).equals(Buffer.from(b.rgb))).toBe(true);
  });
});

describe("the limits", () => {
  const reason = (run: () => unknown): string => {
    try {
      run();
    } catch (error) {
      return (error as ShadeRefused).reason;
    }
    return "none";
  };
  const one = body(square(0, 0, 10, 10));

  it("refuses a picture that is too large, before anything is reserved", () => {
    expect(reason(() => shadePicture(request([one], 1, { columns: SHADE_LIMITS.side + 1 })))).toBe("tooMany");
    expect(reason(() => shadePicture(request([one], 3000)))).toBe("tooMany");
    expect(reason(() => shadePicture(request([one], 0)))).toBe("failed");
    expect(reason(() => shadePicture(request([one], 10, { box: { minU: 0, maxU: 0, minV: 0, maxV: 10 } })))).toBe("failed");
  });

  it("refuses too many triangles and too much work", () => {
    const limits = { ...SHADE_LIMITS, triangles: 3 };
    expect(reason(() => shadePicture(request([one, one]), limits))).toBe("tooMany");
    const over = Array.from({ length: 100 }, () => one);
    expect(reason(() => shadePicture(request(over), { ...SHADE_LIMITS, work: 500 }))).toBe("tooLong");
  });

  it("keeps the points of a view and of a sheet within their limits", () => {
    const [small] = shadeSizes([{ width: 25.4, height: 50.8 }]);
    expect(small).toEqual({ columns: 300, rows: 600 });
    const [wide] = shadeSizes([{ width: 2000, height: 100 }]);
    expect(wide!.columns).toBeLessThanOrEqual(4000);
    const four = shadeSizes(Array.from({ length: 8 }, () => ({ width: 500, height: 500 })));
    for (const s of four) expect(s.columns * s.rows).toBeLessThanOrEqual(SHADE_LIMITS.view);
    expect(four.reduce((sum, s) => sum + s.columns * s.rows, 0)).toBeLessThanOrEqual(SHADE_LIMITS.sheet);
  });
});
