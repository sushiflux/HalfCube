// The circles that touch two or three curves (model/tangent-circles.ts). The reference numbers are those the OCCT solvers (GccAna through
// Geom2dGcc) gave for the same set-ups in a reference case, so the closed form here is held against an independent
// implementation: the same circles, the same count, and the residual of every answer is checked against the curves again.
import { describe, expect, it } from "vitest";
import { distanceToTarget, nearestTangentCircle, tangentCircles, tangentTargetOf, type P, type TangentCircle, type TangentTarget } from "../../../app/src/model/tangent-circles.ts";

const line = (a: P, b: P): TangentTarget => ({ kind: "line", a, b });
const circle = (cx: number, cy: number, radius: number): TangentTarget => ({ kind: "circle", center: [cx, cy], radius });

/** A reference triangle (0,0) (100,0) (30,80). */
const l1 = line([0, 0], [100, 0]);
const l2 = line([100, 0], [30, 80]);
const l3 = line([30, 80], [0, 0]);

const has = (found: readonly TangentCircle[], x: number, y: number, r: number): boolean =>
  found.some((c) => Math.abs(c.center[0] - x) < 1e-3 && Math.abs(c.center[1] - y) < 1e-3 && Math.abs(c.radius - r) < 1e-3);

/** How far the circle is from touching the target (mm): the distance of its touch point from both the target and the circle's rim. */
function residual(c: TangentCircle, t: TangentTarget, touch: P): number {
  const onRim = Math.abs(Math.hypot(touch[0] - c.center[0], touch[1] - c.center[1]) - c.radius);
  if (t.kind === "line") {
    const d = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);
    const offLine = Math.abs(((t.b[0] - t.a[0]) * (touch[1] - t.a[1]) - (t.b[1] - t.a[1]) * (touch[0] - t.a[0])) / d);
    return Math.max(onRim, offLine);
  }
  const offCircle = Math.abs(Math.hypot(touch[0] - t.center[0], touch[1] - t.center[1]) - t.radius);
  return Math.max(onRim, offCircle);
}

describe("three lines (a reference triangle)", () => {
  const found = tangentCircles([l1, l2, l3]);

  it("gives the incircle and the three excircles, like OCCT", () => {
    expect(found).toHaveLength(4);
    expect(has(found, 39.5693, 27.4215, 27.4215)).toBe(true); // incircle
    expect(has(found, 60.4307, -87.2015, 87.2015)).toBe(true);
    expect(has(found, 145.8707, 101.0885, 101.0885)).toBe(true);
    expect(has(found, -45.8707, 66.1915, 66.1915)).toBe(true);
  });

  it("is sorted by radius, smallest first, and every touch point lies on its line and on the circle", () => {
    expect(found.map((c) => c.radius)).toEqual([...found.map((c) => c.radius)].sort((a, b) => a - b));
    for (const c of found) {
      expect(c.touch).toHaveLength(3);
      c.touch.forEach((p, i) => expect(residual(c, [l1, l2, l3][i]!, p)).toBeLessThan(1e-9));
    }
  });

  it("picks the circle whose touch points are nearest to the clicks: the incircle for clicks inside the triangle's sides", () => {
    // Click points near the incircle's touch points (reference: (40,2) (60,30) (12,30)).
    const near = nearestTangentCircle(found, [[40, 2], [60, 30], [12, 30]]);
    expect(near!.radius).toBeCloseTo(27.4215, 3);
    // Clicks far out on the extensions pick an excircle instead.
    const far = nearestTangentCircle(found, [[60, 0], [100 + 20, -5], [-10, -20]]);
    expect(far).not.toBeNull();
    expect(far!.radius).not.toBeCloseTo(27.4215, 1);
  });
});

describe("a line and two circles", () => {
  const c1 = circle(20, 30, 10);
  const c2 = circle(70, 35, 15);
  const found = tangentCircles([l1, c1, c2]);

  it("finds the circles OCCT found (seven), and every answer touches all three", () => {
    for (const [x, y, r] of [
      [43.6068, 16.966, 16.966],
      [-403.6068, 2253.034, 2253.034],
      [181.6441, 336.6104, 336.6104],
      [58.3559, 28.3896, 28.3896],
      [32.6135, 23.9775, 23.9775],
      [-59.2802, 177.1336, 177.1336],
      [47, 38.225, 38.225],
    ] as const) {
      expect(has(found, x, y, r), `circle (${x}, ${y}) r ${r}`).toBe(true);
    }
    expect(found).toHaveLength(7);
    for (const c of found) c.touch.forEach((p, i) => expect(residual(c, [l1, c1, c2][i]!, p)).toBeLessThan(1e-6));
  });
});

describe("three circles", () => {
  const targets = [circle(0, 0, 10), circle(50, 0, 15), circle(20, 40, 8)];
  const found = tangentCircles(targets);

  it("gives all eight circles of Apollonius, like OCCT", () => {
    expect(found).toHaveLength(8);
    for (const [x, y, r] of [
      [27.6813, 9.6437, 39.3131],
      [42.4335, 21.0484, 37.3671],
      [8.0376, 19.86, 31.4248],
      [27.5598, -5.4741, 38.0982],
      [21.4503, 25.0734, 22.9969],
      [38.2793, 7.7633, 29.0586],
      [11.5312, 8.6875, 24.4375],
      [22.0672, 15.2578, 16.8284],
    ] as const) {
      expect(has(found, x, y, r), `circle (${x}, ${y}) r ${r}`).toBe(true);
    }
    for (const c of found) c.touch.forEach((p, i) => expect(residual(c, targets[i]!, p)).toBeLessThan(1e-6));
  });
});

describe("two curves and a radius", () => {
  it("two lines, r 10: the four circles of the four angles", () => {
    const found = tangentCircles([l1, l3], 10);
    expect(found).toHaveLength(4);
    for (const [x, y] of [[14.43, 10], [-6.93, 10], [6.93, -10], [-14.43, -10]] as const) expect(has(found, x, y, 10)).toBe(true);
  });

  it("a line and a circle, r 8: two circles, one on each side of the circle", () => {
    const found = tangentCircles([l1, circle(50, 20, 12)], 8);
    expect(found).toHaveLength(2);
    expect(has(found, 66, 8, 8)).toBe(true);
    expect(has(found, 34, 8, 8)).toBe(true);
  });

  it("two circles, r 15: two circles", () => {
    const found = tangentCircles([circle(0, 0, 10), circle(40, 0, 10)], 15);
    expect(found).toHaveLength(2);
    expect(has(found, 20, 15, 15)).toBe(true);
    expect(has(found, 20, -15, 15)).toBe(true);
  });

  it("nothing when the radius cannot reach: a circle too small to span two far apart lines, two circles too far apart", () => {
    expect(tangentCircles([line([0, 0], [10, 0]), line([0, 20], [10, 20])], 3)).toEqual([]);
    expect(tangentCircles([circle(0, 0, 1), circle(100, 0, 1)], 10)).toEqual([]);
  });

  it("two parallel lines at twice the radius have a whole row of circles: no single answer, so none is made up", () => {
    expect(tangentCircles([line([0, 0], [10, 0]), line([0, 20], [10, 20])], 10)).toEqual([]);
  });

  it("an inside touch: a circle that hugs a bigger circle from within", () => {
    const found = tangentCircles([circle(0, 0, 10), line([-50, 0], [50, 0])], 4);
    // Inside the big circle and above the line: centre at height 4, distance 6 from the middle.
    expect(has(found, Math.sqrt(36 - 16), 4, 4)).toBe(true);
    expect(has(found, -Math.sqrt(36 - 16), 4, 4)).toBe(true);
  });
});

describe("arcs", () => {
  // A quarter arc of the circle around the origin with r 10, from 0 to 90 degrees (the upper right).
  const arc: TangentTarget = { kind: "arc", center: [0, 0], radius: 10, from: 0, to: Math.PI / 2 };

  it("keeps only the circles that touch the arc itself", () => {
    const axis = line([-50, 0], [50, 0]);
    const asCircle = tangentCircles([circle(0, 0, 10), axis], 4);
    const onArc = tangentCircles([arc, axis], 4);
    expect(asCircle.length).toBeGreaterThan(onArc.length);
    // The circle touching the full circle at its upper left is no answer for the quarter arc, the one at the upper right is.
    expect(onArc.every((c) => c.touch[0]![0] >= -1e-9 && c.touch[0]![1] >= -1e-9)).toBe(true);
    expect(onArc.length).toBeGreaterThan(0);
  });

  it("an arc that wraps over the angle of -pi/pi works like a circle there", () => {
    const wrapped: TangentTarget = { kind: "arc", center: [0, 0], radius: 10, from: Math.PI * 0.75, to: -Math.PI * 0.75 };
    const found = tangentCircles([wrapped, line([-50, 0], [50, 0])], 4);
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) expect(c.touch[0]![0]).toBeLessThan(0);
  });
});

describe("what is refused", () => {
  it("a wrong number of curves, a radius where none is needed, no radius where one is, and degenerate curves", () => {
    expect(() => tangentCircles([l1])).toThrow(RangeError);
    expect(() => tangentCircles([l1, l2, l3, circle(1, 1, 1)])).toThrow(RangeError);
    expect(() => tangentCircles([l1, l2, l3], 5)).toThrow(/radius is not needed/);
    expect(() => tangentCircles([l1, l2])).toThrow(/need the radius/);
    expect(() => tangentCircles([l1, l2], 0)).toThrow(RangeError);
    expect(() => tangentCircles([line([1, 1], [1, 1]), l2], 5)).toThrow(/two different points/);
    expect(() => tangentCircles([circle(0, 0, 0), l2], 5)).toThrow(/radius greater than 0/);
  });
});

describe("the targets of a sketch", () => {
  const source = {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 5, y: 5 },
      { id: "p4", x: 15, y: 5 },
      { id: "p5", x: 5, y: 10 },
      { id: "p6", x: 7, y: 7 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2" },
      { id: "l2", p1: "p1", p2: "p1" },
    ],
    circles: [{ id: "c1", center: "p3", radius: 5 }],
    arcs: [{ id: "r1", center: "p3", start: "p4", end: "p5" }],
  };

  it("reads a line, a circle and an arc", () => {
    expect(tangentTargetOf(source, "l1")).toEqual({ kind: "line", a: [0, 0], b: [10, 0] });
    expect(tangentTargetOf(source, "c1")).toEqual({ kind: "circle", center: [5, 5], radius: 5 });
    expect(tangentTargetOf(source, "r1")).toEqual({ kind: "arc", center: [5, 5], radius: 10, from: 0, to: Math.PI / 2 });
  });

  it("answers null for a point, an unknown id and a line of zero length", () => {
    expect(tangentTargetOf(source, "p6")).toBeNull();
    expect(tangentTargetOf(source, "nope")).toBeNull();
    expect(tangentTargetOf(source, "l2")).toBeNull();
  });
});

describe("nearestTangentCircle", () => {
  it("is null for no circle, and takes the smaller of two equally near", () => {
    expect(nearestTangentCircle([], [[0, 0]])).toBeNull();
    const a: TangentCircle = { center: [0, 0], radius: 5, touch: [[1, 0]] };
    const b: TangentCircle = { center: [0, 0], radius: 3, touch: [[-1, 0]] };
    expect(nearestTangentCircle([a, b], [[0, 0]])!.radius).toBe(3);
  });

  it("reads clicks as points or as {x, y}", () => {
    const a: TangentCircle = { center: [0, 0], radius: 5, touch: [[1, 0]] };
    const b: TangentCircle = { center: [0, 0], radius: 3, touch: [[10, 0]] };
    expect(nearestTangentCircle([a, b], [{ x: 9, y: 0 }])).toBe(b);
    expect(nearestTangentCircle([a, b], [[2, 0]])).toBe(a);
  });
});

describe("distanceToTarget", () => {
  it("is the distance from the whole line, and from the rim of a circle or of the circle of an arc", () => {
    expect(distanceToTarget(l1, [40, 7])).toBe(7);
    expect(distanceToTarget(l1, [500, -3])).toBe(3);
    expect(distanceToTarget(circle(0, 0, 10), [13, 0])).toBe(3);
    expect(distanceToTarget(circle(0, 0, 10), [4, 0])).toBe(6);
    expect(distanceToTarget({ kind: "arc", center: [0, 0], radius: 10, from: 0, to: 1 }, [-13, 0])).toBe(3);
  });
});
