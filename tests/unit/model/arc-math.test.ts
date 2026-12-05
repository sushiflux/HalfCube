// The geometry behind the arc, polygon and slot tools (model/arc-math.ts): the circle through three points, the arc that is tangent to a
// direction, the sweep that follows the pointer round a centre, regular polygons and the corner points of slots.
import { describe, expect, it } from "vitest";
import {
  arcThrough,
  ccwSweep,
  circleThrough,
  distanceToLine,
  footOnLine,
  isSideCount,
  MAX_ARC_RADIUS_MM,
  polygonAroundCircle,
  polygonInCircle,
  polygonOnEdge,
  slotAroundArc,
  slotStraight,
  SweepTracker,
  sweptArc,
  tangentArc,
  tangentArcShape,
  wrapTurn,
  type Pt,
} from "../../../app/src/model/arc-math.ts";

const d = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (x: number) => (x * Math.PI) / 180;

describe("circle through three points", () => {
  it("finds the centre and radius", () => {
    const c = circleThrough([0, 0], [10, 0], [5, 5])!;
    expect(c.center[0]).toBeCloseTo(5, 12);
    expect(c.center[1]).toBeCloseTo(0, 12);
    expect(c.radius).toBeCloseTo(5, 12);
  });

  it("is null for points on a line, for a repeated point and for a circle beyond the limit", () => {
    expect(circleThrough([0, 0], [5, 0], [10, 0])).toBeNull();
    expect(circleThrough([0, 0], [0, 0], [10, 3])).toBeNull();
    expect(circleThrough([0, 0], [1000, 0], [500, 0.001])).toBeNull();
    expect(MAX_ARC_RADIUS_MM).toBe(100_000);
  });
});

describe("arc through three points, stored counter-clockwise", () => {
  it("keeps the order of the points for a counter-clockwise arc", () => {
    // (10, 0) -> (0, 10) -> (-10, 0) turns left: counter-clockwise, a half circle from the first to the last point.
    const a = arcThrough([10, 0], [-10, 0], [0, 10])!;
    expect(a.startsAt).toBe("first");
    expect(a.sweep).toBeCloseTo(Math.PI, 12);
    expect(a.startAngle).toBeCloseTo(0, 12);
  });

  it("starts at the second point when the user went round clockwise", () => {
    const a = arcThrough([10, 0], [-10, 0], [0, -10])!;
    expect(a.startsAt).toBe("second");
    // From (-10, 0) counter-clockwise through (0, -10) to (10, 0).
    expect(ccwSweep(0, a.startAngle)).toBeCloseTo(Math.PI, 12);
    expect(a.sweep).toBeCloseTo(Math.PI, 12);
  });

  it("is null for three points on a line", () => {
    expect(arcThrough([0, 0], [10, 0], [5, 0])).toBeNull();
  });
});

describe("tangent arc", () => {
  it("leaves the start in the given direction, the centre on the side of the end", () => {
    const left = tangentArc([10, 0], [1, 0], [20, 10])!;
    expect(left.counterClockwise).toBe(true);
    expect(left.radius).toBeCloseTo(10, 12);
    expect(d(left.center, [10, 10])).toBeCloseTo(0, 12);
    const right = tangentArc([10, 0], [1, 0], [20, -10])!;
    expect(right.counterClockwise).toBe(false);
    expect(d(right.center, [10, -10])).toBeCloseTo(0, 12);
  });

  it("passes the end and is tangent at the start (the radius line is square to the direction)", () => {
    const a = tangentArc([3, 4], [0, 2], [-5, 9])!;
    expect(d(a.center, [-5, 9])).toBeCloseTo(a.radius, 10);
    expect(d(a.center, [3, 4])).toBeCloseTo(a.radius, 10);
    // The vector from the start to the centre is square to the direction (0, 1): it has no v part.
    expect(a.center[1] - 4).toBeCloseTo(0, 10);
  });

  it("can turn more than half a circle when the end lies behind the start", () => {
    const a = tangentArc([0, 0], [1, 0], [-2, 1])!;
    const shape = tangentArcShape([0, 0], [-2, 1], a);
    expect(shape.sweep).toBeGreaterThan(Math.PI);
  });

  it("is null when the end lies on the tangent line, for a zero direction and for a radius beyond the limit", () => {
    expect(tangentArc([0, 0], [1, 0], [5, 0])).toBeNull();
    expect(tangentArc([0, 0], [0, 0], [5, 5])).toBeNull();
    expect(tangentArc([0, 0], [1, 0], [1_000_000, 0.001])).toBeNull();
  });

  it("is stored from the end to the start when it runs clockwise", () => {
    const a = tangentArc([10, 0], [1, 0], [20, -10])!;
    const shape = tangentArcShape([10, 0], [20, -10], a);
    expect(shape.startsAt).toBe("second");
    expect(shape.sweep).toBeCloseTo(Math.PI / 2, 12);
  });
});

describe("the sweep that follows the pointer", () => {
  it("adds up turns, so an arc can pass half a turn in either direction", () => {
    const t = new SweepTracker();
    t.start(0);
    for (const a of [deg(90), deg(180), deg(270)]) t.follow(a);
    expect(t.sweep).toBeCloseTo(deg(270), 12);
    const u = new SweepTracker();
    u.start(0);
    for (const a of [deg(-90), deg(-180), deg(-270)]) u.follow(a);
    expect(u.sweep).toBeCloseTo(-deg(270), 12);
  });

  it("takes the short way between two readings and never reaches a full turn", () => {
    const t = new SweepTracker();
    t.start(deg(170));
    t.follow(deg(-170));
    expect(t.sweep).toBeCloseTo(deg(20), 12);
    for (let a = 0; a < 800; a += 30) t.follow(deg(a));
    expect(Math.abs(t.sweep)).toBeLessThan(2 * Math.PI);
  });

  it("wraps turns into (-pi, pi]", () => {
    expect(wrapTurn(deg(190))).toBeCloseTo(deg(-170), 12);
    expect(wrapTurn(deg(-190))).toBeCloseTo(deg(170), 12);
    expect(wrapTurn(Math.PI)).toBeCloseTo(Math.PI, 12);
  });

  it("stores a clockwise sweep from its end", () => {
    const a = sweptArc([0, 0], 5, deg(10), -deg(40));
    expect(a.startsAt).toBe("second");
    expect(a.startAngle).toBeCloseTo(deg(-30), 12);
    expect(a.sweep).toBeCloseTo(deg(40), 12);
    expect(sweptArc([0, 0], 5, deg(10), deg(40)).startsAt).toBe("first");
  });
});

describe("regular polygons", () => {
  it("puts the corners of an inner polygon on the circle, evenly, the first at the angle", () => {
    const p = polygonInCircle([1, 2], 10, deg(30), 6);
    expect(p.vertices).toHaveLength(6);
    p.vertices.forEach((v, i) => {
      expect(d(v, [1, 2])).toBeCloseTo(10, 10);
      expect(Math.atan2(v[1] - 2, v[0] - 1)).toBeCloseTo(wrapTurn(deg(30) + (i * Math.PI) / 3), 10);
    });
    expect(p.apothem).toBeCloseTo(10 * Math.cos(Math.PI / 6), 12);
  });

  it("makes the sides of an outer polygon touch the circle, the middle of one side at the angle", () => {
    const p = polygonAroundCircle([0, 0], 10, deg(90), 5);
    expect(p.circumRadius).toBeCloseTo(10 / Math.cos(Math.PI / 5), 10);
    // The middle of the side from the last corner to the first one is at 90 degrees, 10 away.
    const m: Pt = [(p.vertices[4]![0] + p.vertices[0]![0]) / 2, (p.vertices[4]![1] + p.vertices[0]![1]) / 2];
    expect(m[0]).toBeCloseTo(0, 10);
    expect(m[1]).toBeCloseTo(10, 10);
    for (let i = 0; i < 5; i++) expect(distanceToLine([0, 0], p.vertices[i]!, p.vertices[(i + 1) % 5]!)).toBeCloseTo(10, 10);
  });

  it("is regular: equal sides, equal corner distances", () => {
    for (const n of [3, 4, 7, 12]) {
      const p = polygonInCircle([0, 0], 8, 0.3, n);
      const side = 2 * 8 * Math.sin(Math.PI / n);
      for (let i = 0; i < n; i++) expect(d(p.vertices[i]!, p.vertices[(i + 1) % n]!)).toBeCloseTo(side, 10);
    }
  });

  it("builds on an edge with the polygon on its left, the edge as the first side", () => {
    const p = polygonOnEdge([0, 0], [10, 0], 4)!;
    expect(d(p.vertices[0]!, [0, 0])).toBeCloseTo(0, 10);
    expect(d(p.vertices[1]!, [10, 0])).toBeCloseTo(0, 10);
    expect(d(p.center, [5, 5])).toBeCloseTo(0, 10);
    expect(d(p.vertices[2]!, [10, 10])).toBeCloseTo(0, 10);
    expect(d(p.vertices[3]!, [0, 10])).toBeCloseTo(0, 10);
    // Reversed edge: the polygon is on the other side.
    expect(polygonOnEdge([10, 0], [0, 0], 4)!.center[1]).toBeCloseTo(-5, 10);
    expect(polygonOnEdge([1, 1], [1, 1], 5)).toBeNull();
  });

  it("accepts three to a hundred sides, whole numbers only", () => {
    expect([2, 3, 100, 101, 3.5].map(isSideCount)).toEqual([false, true, true, false, false]);
  });
});

describe("slot corner points", () => {
  it("puts the tangent points of a straight slot half a width to either side of the cap centres", () => {
    const s = slotStraight([0, 0], [20, 0], 4)!;
    expect(s.a).toEqual([0, 4]);
    expect(s.b).toEqual([0, -4]);
    expect(s.c).toEqual([20, -4]);
    expect(s.d).toEqual([20, 4]);
    expect(slotStraight([1, 1], [1, 1], 4)).toBeNull();
  });

  it("puts the corners of an arc slot on the outer and the inner circle, on the rays of the cap centres", () => {
    const s = slotAroundArc([0, 0], [10, 0], [0, 10], 2)!;
    expect(d(s.outer1, [12, 0])).toBeCloseTo(0, 12);
    expect(d(s.inner1, [8, 0])).toBeCloseTo(0, 12);
    expect(d(s.outer2, [0, 12])).toBeCloseTo(0, 12);
    expect(d(s.inner2, [0, 8])).toBeCloseTo(0, 12);
  });

  it("is null when the width is as large as the arc leaves room for", () => {
    expect(slotAroundArc([0, 0], [10, 0], [0, 10], 10)).toBeNull();
    expect(slotAroundArc([0, 0], [10, 0], [0, 10], 12)).toBeNull();
    expect(slotAroundArc([0, 0], [10, 0], [0, 10], 0)).toBeNull();
  });
});

describe("lines", () => {
  it("measures the distance to a line and finds the foot of the perpendicular", () => {
    expect(distanceToLine([3, 4], [0, 0], [10, 0])).toBeCloseTo(4, 12);
    expect(footOnLine([3, 4], [0, 0], [10, 0])).toEqual([3, 0]);
    expect(distanceToLine([3, 4], [0, 0], [0, 0])).toBeCloseTo(5, 12);
  });
});
