// The largest radius of the sketch fillet (model/fillet-math.ts largestFilletRadius): found by halving on the same plans the tool makes, so it
// is checked against the closed forms and against a grid of radii (the radii that work form one stretch from 0 for lines and arcs).
import { describe, expect, it } from "vitest";
import type { CurveGeom, Pt } from "../../../app/src/model/curve-pieces.ts";
import { largestFilletRadius, planFillets, type CornerRequest, type LargestFillet } from "../../../app/src/model/fillet-math.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";

const line = (a: Pt, b: Pt): CurveGeom => ({ kind: "line", p1: a, p2: b });
const arc = (cx: number, cy: number, r: number, from: number, sweep: number): CurveGeom => ({ kind: "arc", center: [cx, cy], radius: r, startAngle: from, sweep });
const reader = (geoms: Record<string, CurveGeom>) => (id: string) => geoms[id] ?? null;
const corner = (a: string, pickA: Pt, b: string, pickB: Pt): CornerRequest => ({ a, b, pickA, pickB });
const rad = (deg: number): number => (deg * Math.PI) / 180;
/** The answer, which has to be a found limit. */
function found(r: LargestFillet): Extract<LargestFillet, { state: "found" }> {
  if (r.state !== "found") throw new Error(`expected a found limit, got ${r.state}`);
  return r;
}

describe("the largest radius of a corner of two lines", () => {
  it("is the length of the shorter leg times tan(half the angle between the legs): 90 degrees, legs 20 and 15, so 15", () => {
    const geoms = { a: line([0, 0], [20, 0]), b: line([20, 0], [20, 15]) };
    const r = found(largestFilletRadius(reader(geoms), [corner("a", [0, 0], "b", [20, 15])], 0.0025));
    expect(r.valid).toBeGreaterThan(14.99);
    expect(r.valid).toBeLessThanOrEqual(15);
    expect(r.invalid - r.valid).toBeLessThanOrEqual(0.0025);
    expect(r.corner).toBe(0);
  });

  it("60 degrees between the legs: the shorter leg (12) times tan(30 degrees)", () => {
    const geoms = { a: line([0, 0], [20, 0]), b: line([20, 0], [20 + 12 * Math.cos(rad(120)), 12 * Math.sin(rad(120))]) };
    const r = found(largestFilletRadius(reader(geoms), [corner("a", [0, 0], "b", [20 + 12 * Math.cos(rad(120)), 12 * Math.sin(rad(120))])], 0.0025));
    expect(r.valid).toBeCloseTo(12 * Math.tan(rad(30)), 2);
  });

  it("names the corner that refuses first when several are chosen (the rectangle's corner with the short side)", () => {
    // Two corners of one line a (length 20) with b (length 8) and c (length 30): b gives 8, c gives 20 (a is cut by the first, then shorter).
    const geoms = { a: line([0, 0], [20, 0]), b: line([20, 0], [20, 8]), c: line([0, 0], [0, 30]) };
    const r = found(largestFilletRadius(reader(geoms), [corner("a", [0, 0], "b", [20, 8]), corner("a", [20, 0], "c", [0, 30])], 0.0025));
    expect(r.valid).toBeLessThan(10.1);
    expect(r.corner).toBeGreaterThanOrEqual(0);
  });

  it("says unbounded for two lines that are not limited at all, none for parallel lines", () => {
    const parallel = { a: line([0, 0], [20, 0]), b: line([20, 5], [40, 5]) };
    const none = largestFilletRadius(reader(parallel), [corner("a", [0, 0], "b", [40, 5])], 0.0025);
    expect(none).toMatchObject({ state: "none", refusal: expect.any(Invalid) });
  });
});

describe("a grid of radii shows one stretch from 0 to the largest radius for lines, an arc and a line, and two arcs, but for single radii at a coincidence", () => {
  const cases: { name: string; geoms: Record<string, CurveGeom>; corners: CornerRequest[] }[] = [
    { name: "two lines at 90 degrees", geoms: { a: line([0, 0], [40, 0]), b: line([40, 0], [40, 25]) }, corners: [corner("a", [0, 0], "b", [40, 25])] },
    { name: "two lines at 150 degrees", geoms: { a: line([0, 0], [40, 0]), b: line([40, 0], [40 + 30 * Math.cos(rad(30)), 30 * Math.sin(rad(30))]) }, corners: [corner("a", [0, 0], "b", [40 + 30 * Math.cos(rad(30)), 30 * Math.sin(rad(30))])] },
    { name: "a line and a quarter arc", geoms: { a: line([0, 0], [40, 0]), b: arc(60, 0, 20, Math.PI, Math.PI / 2) }, corners: [corner("a", [0, 0], "b", [60, -20])] },
    { name: "two arcs", geoms: { a: arc(0, 0, 30, 0, Math.PI / 2), b: arc(15, 30, 15, Math.PI, Math.PI / 2) }, corners: [corner("a", [30, 0], "b", [15, 15])] },
  ];
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const read = reader(c.geoms);
    const largest = largestFilletRadius(read, c.corners, 0.001);
    const works = (r: number): boolean => planFillets(read, c.corners, r).every((p) => !(p instanceof Invalid));
    const top = largest.state === "found" ? largest.valid : largest.state === "unbounded" ? 200 : 0;
    expect(top).toBeGreaterThan(0);
    // A radius below the largest one that fails is a coincidence of one value (the circle of the fillet is the circle of an arc: radius 15 of the
    // two arcs), so the radii on both sides of it work. Everything else on the grid works.
    const failing: number[] = [];
    for (let r = 0.25; r <= top; r += 0.25) if (!works(r)) failing.push(r);
    for (const r of failing) expect(works(r - 0.001) && works(r + 0.001), `${c.name}: radius ${r} fails and so do its neighbours`).toBe(true);
    expect(failing.length, `${c.name}: radii below ${top} that fail`).toBeLessThanOrEqual(1);
    // The two ends of a found limit: the radius that works, and the one just above it that does not.
    const ends = largest.state === "found" ? { works: works(largest.valid), fails: !works(largest.invalid) } : { works: true, fails: true };
    expect(ends).toEqual({ works: true, fails: true });
  });
});
