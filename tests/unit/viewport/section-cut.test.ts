// The cut of a section on plain meshes: the outline and its area against the formula, for holes, cavities, separate, nested and touching areas, and what is
// left of a body for picking.
import { describe, expect, it } from "vitest";
import { boundsOfPositions, cross, dot, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { fillOutline } from "../../../app/src/viewport/section-cap.ts";
import { CAP_FACE, cutBody, cutPoints, cutSegments, outlineOf, outlineSegments, planeAxes, sectionCuts, sideOfBounds, type CutPlane } from "../../../app/src/viewport/section-clip.ts";

type Loop = readonly (readonly [number, number])[];
const reversed = (l: Loop): Loop => [...l].reverse();
const square = (x: number, y: number, s: number): Loop => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const circle = (x: number, y: number, r: number, n: number, phase = 0.2): Loop => Array.from({ length: n }, (_, i) => [x + r * Math.cos(phase + (2 * Math.PI * i) / n), y + r * Math.sin(phase + (2 * Math.PI * i) / n)] as const);
const circleArea = (r: number, n: number): number => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);
const pieces = (loops: readonly Loop[], turn = 0): Float64Array => {
  const c = Math.cos(turn), s = Math.sin(turn);
  const at = ([x, y]: readonly [number, number]) => [x * c - y * s, x * s + y * c];
  return Float64Array.from(loops.flatMap((l) => l.flatMap((p, i) => [...at(p), ...at(l[(i + 1) % l.length]!)])));
};
/** The area of the triangles, each counted: overlapping triangles would show as too much. */
const area = (t: Float64Array): number => {
  let sum = 0;
  for (let i = 0; i < t.length; i += 6) sum += Math.abs((t[i + 2]! - t[i]!) * (t[i + 5]! - t[i + 1]!) - (t[i + 4]! - t[i]!) * (t[i + 3]! - t[i + 1]!)) / 2;
  return sum;
};
const covers = (t: Float64Array, x: number, y: number): boolean => {
  for (let i = 0; i < t.length; i += 6) {
    const side = (a: number, b: number) => (t[i + b]! - t[i + a]!) * (y - t[i + a + 1]!) - (t[i + b + 1]! - t[i + a + 1]!) * (x - t[i + a]!);
    const p = side(0, 2), q = side(2, 4), r = side(4, 0);
    if ((p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0)) return true;
  }
  return false;
};

describe("the area inside an outline", () => {
  const cases: [string, Loop[], number][] = [
    ["a square", [square(0, 0, 10)], 100],
    ["a circle", [circle(3, 4, 10, 60)], circleArea(10, 60)],
    ["a plate with two holes", [square(0, 0, 40), reversed(circle(10, 10, 5, 24)), reversed(square(25, 25, 8))], 1600 - circleArea(5, 24) - 64],
    ["an island in a hole", [square(0, 0, 40), reversed(square(5, 5, 30)), square(15, 15, 10)], 1600 - 900 + 100],
    ["two separate areas", [square(0, 0, 10), circle(40, 3, 6, 30)], 100 + circleArea(6, 30)],
    ["two areas that touch along a side", [square(0, 0, 10), square(10, 0, 10)], 200],
    ["two areas that touch in a corner", [square(0, 0, 10), square(10, 10, 10)], 200],
    ["a hole that touches the rim", [square(0, 0, 20), reversed([[10, 0], [15, 8], [5, 8]])], 400 - 40],
  ];
  for (const turn of [0, 0.37, Math.PI / 2, 2.1]) {
    it.each(cases)(`%s, turned by ${turn}`, (_, loops, want) => {
      expect(area(fillOutline(pieces(loops, turn))) / want).toBeCloseTo(1, 3);
      // The other way round (a mesh turned inside out) is the same area.
      expect(area(fillOutline(pieces(loops.map(reversed), turn))) / want).toBeCloseTo(1, 3);
    });
  }

  it("leaves holes open and fills islands", () => {
    const t = fillOutline(pieces([square(0, 0, 40), reversed(square(5, 5, 30)), square(15, 15, 10)]));
    expect(covers(t, 2, 20)).toBe(true);
    expect(covers(t, 10, 20)).toBe(false);
    expect(covers(t, 20, 20)).toBe(true);
    expect(covers(t, 41, 20)).toBe(false);
  });

  it("a gap in the outline leaves the height of the gap open, not the rest", () => {
    const open = pieces([square(0, 0, 10), circle(40, 5, 5, 40)]).slice(4); // the lower side of the square is horizontal and is not needed
    expect(area(fillOutline(open)) / (100 + circleArea(5, 40))).toBeCloseTo(1, 3);
    const side = pieces([square(0, 0, 10), square(30, 20, 10)]);
    const gone = Float64Array.from([...side.slice(0, 4), ...side.slice(8)]); // without the right side of the first square
    const t = fillOutline(gone);
    expect(covers(t, 35, 25)).toBe(true);
    for (const x of [-1, 5, 35, 45]) expect(covers(t, x, 5)).toBe(false);
  });

  it("nothing from nothing", () => {
    expect(fillOutline(new Float64Array(0))).toHaveLength(0);
    expect(fillOutline(Float64Array.from([0, 0, 10, 0, 10, 0, 0, 0]))).toHaveLength(0);
  });

  it("a plate with 400 holes", () => {
    const loops: Loop[] = [square(0, 0, 200)];
    for (let i = 0; i < 400; i++) loops.push(reversed(circle(5 + 10 * (i % 20), 5 + 10 * Math.floor(i / 20), 3, 36)));
    const want = 40000 - 400 * circleArea(3, 36);
    expect(area(fillOutline(pieces(loops, 0.37))) / want).toBeCloseTo(1, 2);
    expect(area(fillOutline(pieces(loops))) / want).toBeCloseTo(1, 2);
  });
});

/** Closed boxes as one mesh with a face number per side; every side has its own four corners, as a display mesh does. */
function boxes(...list: { min: Vec3; max: Vec3; inside?: boolean }[]) {
  const positions: number[] = [], indices: number[] = [], faceIds: number[] = [];
  const sides = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  list.forEach(({ min, max, inside }, b) =>
    sides.forEach((side, f) => {
      const base = positions.length / 3;
      for (const c of side) positions.push(c & 1 ? max[0] : min[0], c & 2 ? max[1] : min[1], c & 4 ? max[2] : min[2]);
      indices.push(...(inside ? [base, base + 2, base + 1, base, base + 3, base + 2] : [base, base + 1, base + 2, base, base + 2, base + 3]));
      faceIds.push(b * 6 + f, b * 6 + f);
    }),
  );
  const p = Float32Array.from(positions);
  return { positions: p, indices: Uint32Array.from(indices), faceIds: Uint32Array.from(faceIds), bounds: boundsOfPositions(p) };
}
const plane = (point: Vec3, normal: Vec3): CutPlane => ({ point, normal });
const fillArea = (m: ReturnType<typeof boxes>, p: CutPlane): number => area(outlineOf(m, m.bounds, p, true)?.fill ?? new Float64Array(0));

describe("the outline of a body", () => {
  it("the directions in the plane are right-handed with the normal, for every normal", () => {
    for (const n of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [0, -1, 0], [0.6, 0, 0.8], [0.48, 0.6, -0.64]] as Vec3[]) {
      const { u, v } = planeAxes(n);
      const w = cross(u, v);
      n.forEach((c, k) => expect(w[k]).toBeCloseTo(c, 12));
      expect(dot(u, n)).toBeCloseTo(0, 12);
    }
  });

  it("a box with a cavity and a box beside it", () => {
    const m = boxes({ min: [0, 0, 0], max: [20, 10, 10] }, { min: [2, 2, 2], max: [6, 8, 8], inside: true }, { min: [30, 0, 0], max: [40, 10, 5] });
    for (const s of [1, -1]) expect(fillArea(m, plane([0, 0, 3], [0, 0, s]))).toBeCloseTo(276, 1);
    expect(fillArea(m, plane([4, 0, 0], [1, 0, 0]))).toBeCloseTo(100 - 36, 1);
    expect(fillArea(m, plane([0, 0, 7], [0, 0, 1]))).toBeCloseTo(200 - 24, 1);
    const outline = outlineOf(m, m.bounds, plane([0, 0, 3], [0, 0, 1]), true)!;
    const { positions } = outlineSegments(outline);
    for (let i = 2; i < positions.length; i += 3) expect(positions[i]).toBeCloseTo(3, 5);
  });

  it("on a face: the material behind the plane closes it, a body in front of it leaves nothing", () => {
    const m = boxes({ min: [0, 0, 0], max: [10, 10, 10] });
    expect(fillArea(m, plane([0, 0, 10], [0, 0, 1]))).toBeCloseTo(100, 1);
    expect(fillArea(m, plane([0, 0, 0], [0, 0, 1]))).toBe(0);
    expect(fillArea(m, plane([0, 0, 10], [0, 0, -1]))).toBe(0);
    expect(fillArea(m, plane([0, 0, 0], [0, 0, -1]))).toBeCloseTo(100, 1);
    expect(fillArea(m, plane([0, 0, 10.001], [0, 0, 1]))).toBe(0);
    // A step: below the plane 20 wide, above it 10.
    const step = boxes({ min: [0, 0, 0], max: [20, 10, 5] }, { min: [0, 0, 5], max: [10, 10, 10] });
    expect(fillArea(step, plane([0, 0, 5], [0, 0, 1]))).toBeCloseTo(200, 1);
    expect(fillArea(step, plane([0, 0, 5], [0, 0, -1]))).toBeCloseTo(100, 1);
  });

  it("far from the origin and at a slant", () => {
    const m = boxes({ min: [5000, 3000, -200], max: [5010, 3010, -190] });
    expect(fillArea(m, plane([5005, 3005, -195], [Math.SQRT1_2, 0, Math.SQRT1_2]))).toBeCloseTo(100 * Math.SQRT2, 0);
  });

  it("a cut that is not closed has its outline and no area", () => {
    const m = boxes({ min: [0, 0, 0], max: [10, 10, 10] });
    const o = outlineOf(m, m.bounds, plane([0, 0, 5], [0, 0, 1]), false)!;
    expect(o.fill).toHaveLength(0);
    expect(o.pieces.length).toBeGreaterThan(0);
  });

  it("tells which side a box lies on", () => {
    const b = { min: [0, 0, 0] as Vec3, max: [10, 10, 10] as Vec3 };
    expect(sideOfBounds(b, plane([0, 0, 5], [0, 0, 1]), 1e-5)).toBe("cut");
    expect(sideOfBounds(b, plane([0, 0, 11], [0, 0, 1]), 1e-5)).toBe("shown");
    expect(sideOfBounds(b, plane([0, 0, 11], [0, 0, -1]), 1e-5)).toBe("hidden");
    expect(sideOfBounds(b, plane([0, 0, 0], [0, 0, 1]), 1e-5)).toBe("hidden");
  });
});

describe("which bodies a section cuts", () => {
  it("are the named ones; new ones that are not in the document yet too where the section takes them in, and never the ones it leaves alone", () => {
    const one = { bodies: ["a"] }, all = { bodies: ["a"], leaves: [] }, part = { bodies: ["a"], leaves: ["b"] };
    expect(["a", "b", "new"].map((id) => sectionCuts(one, id))).toEqual([true, false, false]);
    expect(["a", "b", "new"].map((id) => sectionCuts(all, id))).toEqual([true, true, true]);
    expect(["a", "b", "new"].map((id) => sectionCuts(part, id))).toEqual([true, false, true]);
  });
});

describe("what is left of a body for picking", () => {
  const m = boxes({ min: [0, 0, 0], max: [10, 10, 10] });
  const edges = { positions: Float32Array.from([0, 0, 0, 0, 0, 10, 0, 0, 10, 10, 0, 10, 0, 0, 0, 10, 0, 0]), distanceStart: Float32Array.from([0, 0, 0]), distanceEnd: Float32Array.from([10, 10, 10]), owners: Uint32Array.from([4, 5, 6]), segmentCount: 3 };
  const vertices = Float32Array.from([0, 0, 0, 0, 0, 10]);
  const p = plane([0, 0, 4], [0, 0, 1]);
  const left = cutBody(m, m.bounds, p, outlineOf(m, m.bounds, p, true));

  it("the mesh ends at the plane and is closed there, with the face each part comes from", () => {
    const bounds = boundsOfPositions(left.positions);
    expect(bounds.max[2]).toBeCloseTo(4, 4);
    expect(bounds.min[2]).toBe(0);
    expect(left.faceIds).toContain(CAP_FACE);
    expect([...new Set(left.faceIds)].sort((a, b) => a - b)).toEqual([CAP_FACE, 0, 2, 3, 4, 5]); // the cover (1) is gone
    let total = 0;
    left.faceIds.forEach((_, t) => {
      const c = [0, 1, 2].map((k) => left.positions.slice(left.indices[t * 3 + k]! * 3, left.indices[t * 3 + k]! * 3 + 3) as unknown as Vec3);
      total += Math.hypot(...cross(sub(c[1]!, c[0]!), sub(c[2]!, c[0]!))) / 2;
    });
    expect(total).toBeCloseTo(2 * 100 + 4 * 40, 1);
  });

  it("the edges end at the plane, the hidden ones are gone, the others keep their number", () => {
    const shown = cutSegments(edges, p, 1e-5);
    expect([...shown.owners]).toEqual([4, 6]);
    expect([...shown.positions.slice(0, 6)]).toEqual([0, 0, 0, 0, 0, 4]);
    expect(shown.distanceEnd[0]).toBe(4);
    expect(cutSegments(edges, plane([0, 0, 4], [0, 0, -1]), 1e-5).owners).toHaveLength(2);
    expect([...cutSegments(edges, plane([0, 0, 4], [0, 0, -1]), 1e-5).positions.slice(0, 6)]).toEqual([0, 0, 4, 0, 0, 10]);
  });

  it("a hidden corner has no place, the others keep their number", () => {
    const shown = cutPoints(vertices, p, 1e-5);
    expect([...shown.slice(0, 3)]).toEqual([0, 0, 0]);
    expect(shown[3]).toBeNaN();
  });

  it("a body on the hidden side leaves nothing, one that is not closed leaves no cap", () => {
    const gone = cutBody(m, m.bounds, plane([0, 0, 0], [0, 0, 1]), null);
    expect(gone.indices).toHaveLength(0);
    expect(cutBody(m, m.bounds, p, null).faceIds).not.toContain(CAP_FACE);
  });
});
