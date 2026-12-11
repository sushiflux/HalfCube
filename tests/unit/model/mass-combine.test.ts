// Putting bodies together (model/mass-combine.ts): the parallel axis theorem against closed-form integrals and hand formulas, the sign of the products,
// densities, parts that cannot be weighed, and the principal moments and axes, also when moments are equal.
import { describe, expect, it } from "vitest";
import type { InertiaTensor, Vec3 } from "../../../app/src/engine/generated/protocol.ts";
import { combineMass, isWeighable, momentAbout, principalAxes, type MassPart } from "../../../app/src/model/mass-combine.ts";

interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

/** A box as the engine would send it: its volume, its centre and its tensor about the centre at density 1 (the products of a box about its centre are zero). */
function boxPart(box: Box, density?: number): MassPart {
  const [a, b, c] = [0, 1, 2].map((k) => box.max[k]! - box.min[k]!) as [number, number, number];
  const volume = a * b * c;
  const centre: Vec3 = { x: (box.min[0] + box.max[0]) / 2, y: (box.min[1] + box.max[1]) / 2, z: (box.min[2] + box.max[2]) / 2 };
  const inertia: InertiaTensor = { xx: (volume * (b * b + c * c)) / 12, yy: (volume * (a * a + c * c)) / 12, zz: (volume * (a * a + b * b)) / 12, xy: 0, xz: 0, yz: 0 };
  return density === undefined ? { volume, centre, inertia } : { volume, centre, inertia, density };
}

/** ∫ (t - c)^n dt from lo to hi. */
const power = (lo: number, hi: number, c: number, n: number): number => ((hi - c) ** (n + 1) - (lo - c) ** (n + 1)) / (n + 1);

/**
 * The tensor of a union of boxes about the point `c`, straight from the definition: xx = ∫(y² + z²), xy = -∫xy, each integral of a box in closed form.
 * It never uses the parallel axis theorem, so it is an independent check of it.
 */
function tensorByIntegral(boxes: readonly Box[], c: Vec3): InertiaTensor {
  const t: InertiaTensor = { xx: 0, yy: 0, zz: 0, xy: 0, xz: 0, yz: 0 };
  for (const { min, max } of boxes) {
    const ix = [0, 1, 2].map((n) => power(min[0], max[0], c.x, n)) as [number, number, number];
    const iy = [0, 1, 2].map((n) => power(min[1], max[1], c.y, n)) as [number, number, number];
    const iz = [0, 1, 2].map((n) => power(min[2], max[2], c.z, n)) as [number, number, number];
    t.xx += ix[0] * (iy[2] * iz[0] + iy[0] * iz[2]);
    t.yy += iy[0] * (ix[2] * iz[0] + ix[0] * iz[2]);
    t.zz += iz[0] * (ix[2] * iy[0] + ix[0] * iy[2]);
    t.xy -= ix[1] * iy[1] * iz[0];
    t.xz -= ix[1] * iy[0] * iz[1];
    t.yz -= ix[0] * iy[1] * iz[1];
  }
  return t;
}

const close = (a: number, b: number, relative = 1e-12): void => {
  expect(Math.abs(a - b)).toBeLessThanOrEqual(relative * Math.max(1, Math.abs(a), Math.abs(b)));
};
const closeTensor = (a: InertiaTensor, b: InertiaTensor, relative = 1e-12): void => {
  for (const k of ["xx", "yy", "zz", "xy", "xz", "yz"] as const) close(a[k], b[k], relative);
};

describe("combining bodies", () => {
  it("returns a single body as it is", () => {
    const part = boxPart({ min: [1, 2, 3], max: [4, 6, 9] });
    const total = combineMass([part])!;
    expect(total.volume).toBe(part.volume);
    expect(total.weight).toBe(part.volume);
    expect(total.centre).toEqual(part.centre);
    expect(total.inertia).toEqual(part.inertia);
  });

  it("moves two unit cubes apart by the parallel axis theorem: I = 2 * (a^5/6 + m * d^2)", () => {
    // Cubes of edge 2 centred at x = -5 and x = +5: the centre is the origin, 8 mm³ each.
    const total = combineMass([boxPart({ min: [-6, -1, -1], max: [-4, 1, 1] }), boxPart({ min: [4, -1, -1], max: [6, 1, 1] })])!;
    expect(total.centre).toEqual({ x: 0, y: 0, z: 0 });
    const own = (8 * (4 + 4)) / 12;
    close(total.inertia.xx, 2 * own);
    close(total.inertia.yy, 2 * (own + 8 * 25));
    close(total.inertia.zz, 2 * (own + 8 * 25));
    expect([total.inertia.xy, total.inertia.xz, total.inertia.yz]).toEqual([0, 0, 0]);
  });

  it("is the same as the body made of them: an assembly of boxes against the integral about its centre", () => {
    const boxes: Box[] = [
      { min: [0, 0, 0], max: [4, 1, 2] },
      { min: [4, 0, 0], max: [5, 3, 2] },
      { min: [4, 3, 0], max: [8, 4, 1] },
      { min: [0, -2, 1], max: [1, 0, 6] },
    ];
    const total = combineMass(boxes.map((b) => boxPart(b)))!;
    const volume = boxes.reduce((v, b) => v + (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]), 0);
    close(total.volume, volume);
    // The centre from the first moments of the same boxes.
    const first = boxes.reduce((s, b) => {
      const v = (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
      return { x: s.x + (v * (b.min[0] + b.max[0])) / 2, y: s.y + (v * (b.min[1] + b.max[1])) / 2, z: s.z + (v * (b.min[2] + b.max[2])) / 2 };
    }, { x: 0, y: 0, z: 0 });
    close(total.centre.x, first.x / volume);
    close(total.centre.y, first.y / volume);
    close(total.centre.z, first.z / volume);
    closeTensor(total.inertia, tensorByIntegral(boxes, total.centre));
    // The assembly is lopsided enough for products that are not zero, so the signs are part of what was compared.
    expect(Math.abs(total.inertia.xy) + Math.abs(total.inertia.xz) + Math.abs(total.inertia.yz)).toBeGreaterThan(1);
  });

  it("gives the products the sign of the tensor: two cubes along a diagonal make xy negative, along the other diagonal positive", () => {
    // Cubes of edge 1 whose centres are (0.5, 0.5) and (1.5, 1.5): ∫xy > 0 about the centre (1, 1), so the entry -∫xy is negative: -(1 * 0.5 * 0.5) * 2.
    const along = combineMass([boxPart({ min: [0, 0, 0], max: [1, 1, 1] }), boxPart({ min: [1, 1, 0], max: [2, 2, 1] })])!;
    expect(along.inertia.xy).toBeCloseTo(-0.5, 12);
    const across = combineMass([boxPart({ min: [0, 1, 0], max: [1, 2, 1] }), boxPart({ min: [1, 0, 0], max: [2, 1, 1] })])!;
    expect(across.inertia.xy).toBeCloseTo(0.5, 12);
    // The other planes the same way.
    const inXz = combineMass([boxPart({ min: [0, 0, 0], max: [1, 1, 1] }), boxPart({ min: [1, 0, 1], max: [2, 1, 2] })])!;
    expect(inXz.inertia.xz).toBeCloseTo(-0.5, 12);
    const inYz = combineMass([boxPart({ min: [0, 0, 0], max: [1, 1, 1] }), boxPart({ min: [0, 1, 1], max: [1, 2, 2] })])!;
    expect(inYz.inertia.yz).toBeCloseTo(-0.5, 12);
    expect([along.inertia.xz, along.inertia.yz]).toEqual([0, 0]);
  });

  it("weighs with a density per part: a steel and a plastic cube of 10 mm, 20 mm apart (the values of the same assembly in g and mm)", () => {
    // Densities in g/mm³: steel 7.85e-3, plastic 1.24e-3. Cubes [0,10] and [20,30] on x.
    const steel = boxPart({ min: [0, 0, 0], max: [10, 10, 10] }, 7.85e-3);
    const plastic = boxPart({ min: [20, 0, 0], max: [30, 10, 10] }, 1.24e-3);
    const total = combineMass([steel, plastic])!;
    close(total.weight, 9.09);
    expect(total.volume).toBe(2000);
    close(total.centre.x, (7.85 * 5 + 1.24 * 25) / 9.09);
    expect(total.centre.x).toBeCloseTo(7.728272827283, 9);
    // The inertia about the y axis through the centre, by hand: each cube's own + m d².
    const cube = (100 * 1000) / 6 / 1000;
    const byHand = 7.85 * cube + 1.24 * cube + 7.85 * (5 - total.centre.x) ** 2 + 1.24 * (25 - total.centre.x) ** 2;
    close(total.inertia.yy, byHand * 1, 1e-12);
    expect(total.inertia.yy).toBeCloseTo(579.838833883, 6);
  });

  it("a part with density 2 counts as two equal parts at the same place", () => {
    const box: Box = { min: [0, 0, 0], max: [2, 3, 5] };
    const heavy = combineMass([boxPart(box, 2)])!;
    const twice = combineMass([boxPart(box), boxPart(box)])!;
    close(heavy.weight, twice.weight);
    expect(heavy.centre).toEqual(twice.centre);
    closeTensor(heavy.inertia, twice.inertia);
    expect(heavy.volume).toBe(30);
  });

  it("moves the centre towards the denser part", () => {
    const left = boxPart({ min: [0, 0, 0], max: [1, 1, 1] }, 1);
    const right = boxPart({ min: [2, 0, 0], max: [3, 1, 1] }, 3);
    expect(combineMass([left, right])!.centre.x).toBeCloseTo((0.5 + 3 * 2.5) / 4, 12);
    expect(combineMass([left, boxPart({ min: [2, 0, 0], max: [3, 1, 1] }, 1)])!.centre.x).toBeCloseTo(1.5, 12);
  });

  it("leaves out what cannot be weighed and gives nothing when nothing can", () => {
    const good = boxPart({ min: [0, 0, 0], max: [1, 1, 1] });
    const bad: MassPart[] = [
      { ...good, volume: 0 },
      { ...good, volume: -3 },
      { ...good, volume: Number.NaN },
      { ...good, centre: { x: Number.POSITIVE_INFINITY, y: 0, z: 0 } },
      { ...good, inertia: { ...good.inertia, xy: Number.NaN } },
      { ...good, density: 0 },
      { ...good, density: Number.NaN },
    ];
    for (const part of bad) expect(isWeighable(part)).toBe(false);
    expect(isWeighable(good)).toBe(true);
    expect(combineMass([])).toBeNull();
    expect(combineMass(bad)).toBeNull();
    expect(combineMass([...bad, good])).toEqual(combineMass([good]));
  });
});

/** A tensor turned about the z axis by `angle`: R I R^T. */
function rotatedAboutZ(t: InertiaTensor, angle: number): InertiaTensor {
  const c = Math.cos(angle), s = Math.sin(angle);
  const m = [[t.xx, t.xy, t.xz], [t.xy, t.yy, t.yz], [t.xz, t.yz, t.zz]];
  const r = [[c, -s, 0], [s, c, 0], [0, 0, 1]];
  const mul = (a: number[][], b: number[][]): number[][] => a.map((row, i) => b[0]!.map((_, j) => row.reduce((sum, _v, k) => sum + a[i]![k]! * b[k]![j]!, 0)));
  const transposed = r[0]!.map((_, j) => r.map((row) => row[j]!));
  const out = mul(mul(r, m), transposed);
  return { xx: out[0]![0]!, yy: out[1]![1]!, zz: out[2]![2]!, xy: out[0]![1]!, xz: out[0]![2]!, yz: out[1]![2]! };
}

const apply = (t: InertiaTensor, v: Vec3): Vec3 => ({ x: t.xx * v.x + t.xy * v.y + t.xz * v.z, y: t.xy * v.x + t.yy * v.y + t.yz * v.z, z: t.xz * v.x + t.yz * v.y + t.zz * v.z });
const dotOf = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const crossOf = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Every returned axis is a unit eigenvector of the tensor for its moment, the three are orthogonal and right-handed. */
function expectPrincipal(tensor: InertiaTensor, p: ReturnType<typeof principalAxes>): void {
  p.axes.forEach((axis, i) => {
    close(Math.hypot(axis.x, axis.y, axis.z), 1);
    const image = apply(tensor, axis);
    const scale = Math.max(1, Math.abs(p.moments[i]!));
    expect(Math.abs(image.x - p.moments[i]! * axis.x)).toBeLessThanOrEqual(1e-10 * scale);
    expect(Math.abs(image.y - p.moments[i]! * axis.y)).toBeLessThanOrEqual(1e-10 * scale);
    expect(Math.abs(image.z - p.moments[i]! * axis.z)).toBeLessThanOrEqual(1e-10 * scale);
  });
  expect(Math.abs(dotOf(p.axes[0], p.axes[1]))).toBeLessThan(1e-12);
  expect(Math.abs(dotOf(p.axes[0], p.axes[2]))).toBeLessThan(1e-12);
  expect(Math.abs(dotOf(p.axes[1], p.axes[2]))).toBeLessThan(1e-12);
  close(dotOf(crossOf(p.axes[0], p.axes[1]), p.axes[2]), 1);
  expect(p.moments[0]).toBeLessThanOrEqual(p.moments[1]);
  expect(p.moments[1]).toBeLessThanOrEqual(p.moments[2]);
}

describe("principal moments and axes", () => {
  it("a box has its three edge moments, smallest first, along its own axes", () => {
    const part = boxPart({ min: [0, 0, 0], max: [2, 3, 5] });
    const p = principalAxes(part.inertia);
    const v = 30;
    // About the long edge (z, 5) the box is thinnest: Izz = v (a² + b²)/12 is the smallest.
    const expected = [(v * (4 + 9)) / 12, (v * (4 + 25)) / 12, (v * (9 + 25)) / 12];
    p.moments.forEach((m, i) => close(m, expected[i]!));
    expect(p.symmetry).toBe("none");
    expect(p.axes[0]).toEqual({ x: 0, y: 0, z: 1 });
    expect(p.axes[1]).toEqual({ x: 0, y: 1, z: 0 });
    // The third axis completes a right-handed frame (z × y = -x), so it points the other way along x.
    expect(p.axes[2]).toEqual({ x: -1, y: 0, z: 0 });
    expectPrincipal(part.inertia, p);
  });

  it("a box turned about z has the same moments and axes turned with it", () => {
    const part = boxPart({ min: [-1, -2, -3], max: [1, 2, 3] });
    const angle = (30 * Math.PI) / 180;
    const turned = rotatedAboutZ(part.inertia, angle);
    // Turning gives a tensor with a product that is not zero.
    expect(Math.abs(turned.xy)).toBeGreaterThan(0.1);
    const p = principalAxes(turned);
    const plain = principalAxes(part.inertia);
    p.moments.forEach((m, i) => close(m, plain.moments[i]!));
    expectPrincipal(turned, p);
    // The axis of the smallest moment of the plain box is z (the 6 mm edge is the longest), the turned one is z as well; the next is x or y turned by 30°.
    const expectedFor = (axis: Vec3): Vec3 => ({ x: axis.x * Math.cos(angle) - axis.y * Math.sin(angle), y: axis.x * Math.sin(angle) + axis.y * Math.cos(angle), z: axis.z });
    plain.axes.forEach((axis, i) => {
      const want = expectedFor(axis);
      expect(Math.abs(Math.abs(dotOf(want, p.axes[i]!)) - 1)).toBeLessThan(1e-12);
    });
  });

  it("gives the same axes every time and points each along its largest component", () => {
    const turned = rotatedAboutZ(boxPart({ min: [0, 0, 0], max: [1, 4, 9] }).inertia, 1.1);
    const first = principalAxes(turned);
    expect(principalAxes(turned)).toEqual(first);
    for (const axis of first.axes.slice(0, 2)) {
      const big = [axis.x, axis.y, axis.z].reduce((m, c) => (Math.abs(c) > Math.abs(m) ? c : m), 0);
      expect(big).toBeGreaterThan(0);
    }
  });

  it("equal moments: a cube has three equal moments and gets the model axes, also when it is turned", () => {
    const cube = boxPart({ min: [0, 0, 0], max: [3, 3, 3] });
    const p = principalAxes(cube.inertia);
    expect(p.symmetry).toBe("all");
    expect(p.axes).toEqual([{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }]);
    const turned = rotatedAboutZ(cube.inertia, 0.7);
    const q = principalAxes(turned);
    expect(q.symmetry).toBe("all");
    expectPrincipal(turned, q);
    p.moments.forEach((m) => close(m, p.moments[0]));
  });

  it("equal moments: a square rod has two equal moments, a unique axis along the rod, and axes that are still orthonormal", () => {
    const rod = boxPart({ min: [-1, -1, -5], max: [1, 1, 5] });
    for (const angle of [0, 0.4, 1.3]) {
      const tilted = rotatedAboutZ(rod.inertia, angle);
      const p = principalAxes(tilted);
      expect(p.symmetry).toBe("two");
      expectPrincipal(tilted, p);
      // The unique moment is the one about the rod (z): the smallest here, its axis is z.
      expect(p.axes[0]).toEqual({ x: 0, y: 0, z: 1 });
      close(p.moments[1], p.moments[2]);
    }
    // A flat plate has the two equal moments as the larger ones; the unique axis is then the last.
    const plate = boxPart({ min: [-5, -5, -1], max: [5, 5, 1] });
    const q = principalAxes(rotatedAboutZ(plate.inertia, 0.9));
    expect(q.symmetry).toBe("two");
    expect(q.axes[2]).toEqual({ x: 0, y: 0, z: 1 });
    close(q.moments[0], q.moments[1]);
  });

  it("a tensor of an assembly with products has principal axes that are eigenvectors, and a moment about any line is the quadratic form", () => {
    const total = combineMass([boxPart({ min: [0, 0, 0], max: [4, 1, 2] }), boxPart({ min: [4, 0, 0], max: [5, 3, 2] }), boxPart({ min: [0, -2, 1], max: [1, 0, 6] })])!;
    expect(Math.abs(total.inertia.xy) + Math.abs(total.inertia.xz) + Math.abs(total.inertia.yz)).toBeGreaterThan(1);
    const p = principalAxes(total.inertia);
    expectPrincipal(total.inertia, p);
    p.axes.forEach((axis, i) => close(momentAbout(total.inertia, axis), p.moments[i]!));
    // About the model axes the quadratic form is the diagonal.
    close(momentAbout(total.inertia, { x: 5, y: 0, z: 0 }), total.inertia.xx);
    close(momentAbout(total.inertia, { x: 0, y: 0, z: -2 }), total.inertia.zz);
    // Never below the smallest principal moment or above the largest.
    const mid = momentAbout(total.inertia, { x: 1, y: 1, z: 1 });
    expect(mid).toBeGreaterThanOrEqual(p.moments[0] - 1e-9);
    expect(mid).toBeLessThanOrEqual(p.moments[2] + 1e-9);
    expect(momentAbout(total.inertia, { x: 0, y: 0, z: 0 })).toBeNaN();
  });

  it("the sum of the principal moments is the trace of the tensor, whatever the products", () => {
    const total = combineMass([boxPart({ min: [0, 0, 0], max: [4, 1, 2] }), boxPart({ min: [4, 0, 0], max: [5, 3, 2] }), boxPart({ min: [0, -2, 1], max: [1, 0, 6] })])!;
    const p = principalAxes(total.inertia);
    expect(p.moments[0] + p.moments[1] + p.moments[2]).toBeCloseTo(total.inertia.xx + total.inertia.yy + total.inertia.zz, 9);
  });
});
