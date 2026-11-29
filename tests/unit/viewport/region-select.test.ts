import { describe, expect, it } from "vitest";
import {
  dragMode, lassoMode, lassoRegion, paintRegion, rectRegion, segmentsIntersect, segmentTouchesRect, selectInRegion, signedArea,
  triangleTouchesRect, pointInPolygon, distSqPointSegment, candidateBounds, isSelected,
  type PaintRegion, type PolygonRegion, type RectRegion, type RegionCandidate,
} from "../../../app/src/viewport/region-select.ts";
import type { Vec2 } from "../../../app/src/viewport/types.ts";

// The frame used by most tests: x 0..100, y 0..100 (pixels, y down).
const FRAME_LTR = rectRegion([0, 0], [100, 100])!;
const FRAME_RTL = rectRegion([100, 0], [0, 100])!;

const tri = (id: string, ...xy: number[]): RegionCandidate => ({ id, triangles: xy });
const seg = (id: string, ...xy: number[]): RegionCandidate => ({ id, segments: xy });
const pt = (id: string, x: number, y: number): RegionCandidate => ({ id, points: [x, y] });

function ids(cands: RegionCandidate[], region: Parameters<typeof selectInRegion>[1]): string[] {
  return selectInRegion(cands, region);
}

describe("dragMode and lassoMode", () => {
  it("left to right is inside, right to left is touching, equal x counts as left to right", () => {
    expect(dragMode([0, 0], [10, 5])).toBe("inside");
    expect(dragMode([10, 0], [0, 5])).toBe("touching");
    expect(dragMode([5, 0], [5, 50])).toBe("inside");
    expect(dragMode([10, 50], [10, 0])).toBe("inside");
  });

  it("the vertical direction does not matter", () => {
    expect(dragMode([0, 100], [50, 0])).toBe("inside");
    expect(dragMode([50, 100], [0, 0])).toBe("touching");
  });

  it("clockwise on the screen (y down) is inside, counter-clockwise is touching", () => {
    // right, down, left, up: clockwise as seen on screen
    const cw: Vec2[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(signedArea(cw)).toBe(100);
    expect(lassoMode(cw)).toBe("inside");
    expect(lassoMode([...cw].reverse())).toBe("touching");
    expect(signedArea([...cw].reverse())).toBe(-100);
  });

  it("returns null for fewer than three points, a straight scribble and a tiny area", () => {
    expect(lassoMode([])).toBeNull();
    expect(lassoMode([[0, 0], [5, 5]])).toBeNull();
    expect(lassoMode([[0, 0], [5, 5], [10, 10]])).toBeNull();
    expect(lassoMode([[0, 0], [1, 0], [1, 0.5]])).toBeNull(); // area 0.25
    expect(lassoMode([[0, 0], [2, 0], [2, 1]])).toBe("inside"); // area 1 = the limit, still usable
  });

  it("a figure-eight with equal lobes cancels to no selection", () => {
    const eight: Vec2[] = [[0, 0], [10, 10], [10, 0], [0, 10]]; // bow tie, lobes of opposite orientation
    expect(lassoMode(eight)).toBeNull();
    expect(lassoRegion(eight)).toBeNull();
  });
});

describe("rectRegion", () => {
  it("normalises the corners and derives the mode from the direction", () => {
    expect(rectRegion([100, 100], [0, 0])).toMatchObject({ minX: 0, minY: 0, maxX: 100, maxY: 100, mode: "touching" });
    expect(rectRegion([0, 100], [100, 0])).toMatchObject({ minX: 0, minY: 0, maxX: 100, maxY: 100, mode: "inside" });
  });

  it("a zero-size drag has no region", () => {
    expect(rectRegion([5, 5], [5, 5])).toBeNull();
    expect(rectRegion([5, 5], [5, 80])).toBeNull();
    expect(rectRegion([5, 5], [80, 5])).toBeNull();
  });

  it("rejects non-finite input", () => {
    expect(rectRegion([Number.NaN, 0], [10, 10])).toBeNull();
    expect(rectRegion([0, 0], [Infinity, 10])).toBeNull();
  });
});

describe("frame left to right: only what is fully inside", () => {
  it("selects fully enclosed triangles, segments and points", () => {
    const cands = [tri("t", 10, 10, 50, 10, 10, 50), seg("s", 20, 20, 80, 80), pt("p", 50, 50)];
    expect(ids(cands, FRAME_LTR)).toEqual(["t", "s", "p"]);
  });

  it("does not select what only touches or crosses", () => {
    const cands = [
      tri("cross", 50, 50, 150, 50, 50, 90),
      seg("through", -50, 50, 150, 50), // crosses the frame, no end inside
      pt("out", 101, 50),
      tri("outside", 200, 200, 300, 200, 200, 300),
    ];
    expect(ids(cands, FRAME_LTR)).toEqual([]);
  });

  it("a candidate is inside only when ALL its parts are", () => {
    const body: RegionCandidate = { id: "b", triangles: [10, 10, 20, 10, 10, 20], segments: [30, 30, 40, 40, 200, 200, 210, 210] };
    expect(ids([body], FRAME_LTR)).toEqual([]);
    expect(ids([{ ...body, segments: [30, 30, 40, 40] }], FRAME_LTR)).toEqual(["b"]);
  });

  it("counts the frame border as inside", () => {
    expect(ids([seg("edge", 0, 0, 100, 0), pt("corner", 100, 100), tri("t", 0, 0, 100, 0, 0, 100)], FRAME_LTR)).toEqual(["edge", "corner", "t"]);
    expect(ids([pt("just", 100.0001, 50)], FRAME_LTR)).toEqual([]);
  });

  it("a huge triangle containing the whole frame is not inside", () => {
    expect(ids([tri("huge", -1000, -1000, 5000, -1000, -1000, 5000)], FRAME_LTR)).toEqual([]);
  });

  it("a candidate without parts or with empty arrays is never selected", () => {
    expect(ids([{ id: "none" }, { id: "empty", triangles: [], segments: new Float32Array(0), points: [] }], FRAME_LTR)).toEqual([]);
    expect(ids([{ id: "none" }, { id: "empty", triangles: [] }], FRAME_RTL)).toEqual([]);
  });

  it("works with typed arrays and keeps the candidate order", () => {
    const a: RegionCandidate = { id: "a", triangles: new Float32Array([1, 1, 2, 1, 1, 2]) };
    const b: RegionCandidate = { id: "b", points: new Float32Array([500, 500]) };
    const c: RegionCandidate = { id: "c", segments: new Float32Array([3, 3, 4, 4]) };
    expect(ids([c, b, a], FRAME_LTR)).toEqual(["c", "a"]);
  });

  it("uses a given bounds field instead of scanning", () => {
    const c: RegionCandidate = { id: "x", points: [500, 500], bounds: { minX: 1, minY: 1, maxX: 2, maxY: 2 } };
    expect(candidateBounds(c)).toEqual({ minX: 1, minY: 1, maxX: 2, maxY: 2 });
    expect(isSelected(c, FRAME_LTR)).toBe(true);
  });
});

describe("frame right to left: also what it touches", () => {
  it("selects fully inside and partly inside parts", () => {
    const cands = [
      tri("in", 10, 10, 20, 10, 10, 20),
      tri("cross", 50, 50, 150, 50, 50, 90),
      seg("through", -50, 50, 150, 50),
      pt("p", 99, 1),
    ];
    expect(ids(cands, FRAME_RTL)).toEqual(["in", "cross", "through", "p"]);
  });

  it("selects a huge triangle that contains the whole frame", () => {
    expect(ids([tri("huge", -1000, -1000, 5000, -1000, -1000, 5000)], FRAME_RTL)).toEqual(["huge"]);
  });

  it("selects a triangle whose bounding box overlaps the frame but whose body misses it", () => {
    // The hypotenuse passes through the frame's bounding area corner region but outside the frame.
    // Box overlap, shape miss: the hypotenuse (80,-60)-(160,20) lies on y = x - 140, the frame is on its other side.
    const diag = tri("diag", 80, -60, 160, 20, 160, -60);
    expect(ids([diag], FRAME_RTL)).toEqual([]);
    const touch = tri("touch", 80, -20, 120, 20, 120, -20); // hypotenuse crosses (100, 0)
    expect(ids([touch], FRAME_RTL)).toEqual(["touch"]);
  });

  it("touching on the border or at one corner counts", () => {
    const cands = [
      seg("onEdge", 100, -50, 100, 50), // lies on the right border
      seg("endOnEdge", 100, 50, 300, 50), // ends exactly on the border
      pt("corner", 0, 0),
      tri("cornerTri", 100, 100, 200, 100, 100, 200), // shares only the corner (100,100)
      tri("edgeTri", 100, 20, 200, 20, 100, 80), // shares a part of the right border
    ];
    expect(ids(cands, FRAME_RTL)).toEqual(["onEdge", "endOnEdge", "corner", "cornerTri", "edgeTri"]);
  });

  it("does not select what is just outside", () => {
    const cands = [pt("p", 100.5, 50), seg("s", 101, -10, 101, 110), tri("t", 101, 0, 200, 0, 101, 100)];
    expect(ids(cands, FRAME_RTL)).toEqual([]);
  });

  it("selects a segment that crosses the frame without any end inside", () => {
    expect(ids([seg("diag", -10, 50, 50, -10 + 120)], FRAME_RTL)).toEqual(["diag"]); // enters on the left, leaves at the bottom
    expect(ids([seg("corner-miss", 90, -20, 120, 10)], FRAME_RTL)).toEqual([]); // passes the corner (100,0)? at x=100 y=-10
  });

  it("a candidate is selected when any single part touches", () => {
    const body: RegionCandidate = { id: "b", triangles: [500, 500, 600, 500, 500, 600], points: [50, 50] };
    expect(ids([body], FRAME_RTL)).toEqual(["b"]);
  });

  it("handles collapsed triangles like segments or points", () => {
    expect(ids([tri("line", -50, 50, 150, 50, 20, 50)], FRAME_RTL)).toEqual(["line"]);
    expect(ids([tri("lineMiss", -50, 150, 150, 150, 20, 150)], FRAME_RTL)).toEqual([]);
    expect(ids([tri("dot", 50, 50, 50, 50, 50, 50)], FRAME_RTL)).toEqual(["dot"]);
    expect(ids([tri("dotOut", 150, 50, 150, 50, 150, 50)], FRAME_RTL)).toEqual([]);
    // A collapsed triangle whose line is parallel to a frame edge and above it.
    expect(ids([tri("above", 0, -1, 100, -1, 50, -1)], FRAME_RTL)).toEqual([]);
  });

  it("works for a frame dragged right to left and bottom to top", () => {
    const r = rectRegion([100, 100], [0, 0])!;
    expect(r.mode).toBe("touching");
    expect(ids([seg("s", -10, 50, 10, 50)], r)).toEqual(["s"]);
  });
});

describe("primitive helpers", () => {
  it("segmentsIntersect covers crossing, touching, collinear overlap and misses", () => {
    expect(segmentsIntersect(0, 0, 10, 10, 0, 10, 10, 0)).toBe(true);
    expect(segmentsIntersect(0, 0, 10, 0, 10, 0, 20, 5)).toBe(true); // shared end
    expect(segmentsIntersect(0, 0, 10, 0, 5, 0, 15, 0)).toBe(true); // collinear overlap
    expect(segmentsIntersect(0, 0, 10, 0, 11, 0, 15, 0)).toBe(false); // collinear gap
    expect(segmentsIntersect(0, 0, 10, 0, 5, 1, 5, 9)).toBe(false);
    expect(segmentsIntersect(5, 0, 5, 0, 0, 0, 10, 0)).toBe(true); // zero-length on a segment
  });

  it("segmentTouchesRect and triangleTouchesRect agree on simple cases", () => {
    const r = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(segmentTouchesRect(-5, 5, 15, 5, r)).toBe(true);
    expect(segmentTouchesRect(-5, 12, 12, -5, r)).toBe(true); // diagonal cutting the corner
    expect(segmentTouchesRect(-5, 16, 16, -5, r)).toBe(true); // line x + y = 11 still cuts the corner region
    expect(segmentTouchesRect(-5, 26, 26, -5, r)).toBe(false); // line x + y = 21 misses (the rectangle reaches 20)
    expect(triangleTouchesRect(-5, -5, 30, -5, -5, 30, r)).toBe(true); // rectangle inside the triangle
    expect(triangleTouchesRect(11, 0, 20, 0, 11, 10, r)).toBe(false);
  });

  it("pointInPolygon and distSqPointSegment basics", () => {
    const xs = [0, 10, 10, 0];
    const ys = [0, 0, 10, 10];
    expect(pointInPolygon(5, 5, xs, ys)).toBe(true);
    expect(pointInPolygon(10, 5, xs, ys)).toBe(true);
    expect(pointInPolygon(11, 5, xs, ys)).toBe(false);
    expect(pointInPolygon(10.0000001, 5, xs, ys, 1e-6)).toBe(true);
    expect(distSqPointSegment(5, 3, 0, 0, 10, 0)).toBe(9);
    expect(distSqPointSegment(-3, 4, 0, 0, 10, 0)).toBe(25);
    expect(distSqPointSegment(3, 4, 0, 0, 0, 0)).toBe(25);
  });
});

describe("rectangle test against triangles, brute force", () => {
  it("agrees with a sampled reference on random triangles", () => {
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const r = { minX: 20, minY: 20, maxX: 60, maxY: 50 };
    let hits = 0;
    for (let n = 0; n < 400; n++) {
      const v = Array.from({ length: 6 }, () => Math.round(rnd() * 100));
      const got = triangleTouchesRect(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, r);
      const want = referenceTriangleRect(v, r);
      expect(`${JSON.stringify(v)} ${got}`).toBe(`${JSON.stringify(v)} ${want}`);
      if (got) hits++;
    }
    expect(hits).toBeGreaterThan(50);
    expect(hits).toBeLessThan(350);
  });
});

/** Reference: triangle and rectangle share a point when a vertex is in the other shape or any edges intersect. */
function referenceTriangleRect(v: number[], r: { minX: number; minY: number; maxX: number; maxY: number }): boolean {
  const T: Vec2[] = [[v[0]!, v[1]!], [v[2]!, v[3]!], [v[4]!, v[5]!]];
  const R: Vec2[] = [[r.minX, r.minY], [r.maxX, r.minY], [r.maxX, r.maxY], [r.minX, r.maxY]];
  if (T.some((p) => p[0] >= r.minX && p[0] <= r.maxX && p[1] >= r.minY && p[1] <= r.maxY)) return true;
  const area = (T[1]![0] - T[0]![0]) * (T[2]![1] - T[0]![1]) - (T[1]![1] - T[0]![1]) * (T[2]![0] - T[0]![0]);
  if (area !== 0) {
    for (const c of R) {
      const s = [0, 1, 2].map((i) => {
        const a = T[i]!;
        const b = T[(i + 1) % 3]!;
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      });
      if (!(s.some((x) => x < 0) && s.some((x) => x > 0))) return true;
    }
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) {
      const a = T[i]!;
      const b = T[(i + 1) % 3]!;
      const c = R[j]!;
      const d = R[(j + 1) % 4]!;
      if (segmentsIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) return true;
    }
  }
  return false;
}

// --- lasso ---------------------------------------------------------------------------------------------------------

/** Clockwise square 0..100 (right, down, left, up on screen). */
const SQUARE_CW: Vec2[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
const SQUARE_CCW: Vec2[] = [...SQUARE_CW].reverse();
/** A "U" shape (concave), clockwise: the notch is the area x 40..60, y 0..70. */
const U_CW: Vec2[] = [[0, 0], [40, 0], [40, 70], [60, 70], [60, 0], [100, 0], [100, 100], [0, 100]];

function lasso(points: Vec2[]): PolygonRegion {
  const r = lassoRegion(points);
  if (!r) throw new Error("no lasso");
  return r;
}

describe("lasso clockwise: only what is fully enclosed", () => {
  it("matches the frame results for a square", () => {
    const region = lasso(SQUARE_CW);
    expect(region.mode).toBe("inside");
    const cands = [
      tri("in", 10, 10, 50, 10, 10, 50),
      tri("cross", 50, 50, 150, 50, 50, 90),
      seg("through", -50, 50, 150, 50),
      pt("p", 50, 50),
      pt("out", 150, 50),
      tri("huge", -1000, -1000, 5000, -1000, -1000, 5000),
    ];
    expect(ids(cands, region)).toEqual(["in", "p"]);
  });

  it("counts the lasso border as inside", () => {
    const region = lasso(SQUARE_CW);
    expect(ids([seg("edge", 0, 0, 100, 0), pt("corner", 100, 100), pt("onEdge", 50, 100)], region)).toEqual(["edge", "corner", "onEdge"]);
  });

  it("rejects a segment whose ends are inside but that crosses a concave notch", () => {
    const region = lasso(U_CW);
    expect(ids([seg("across", 20, 30, 80, 30)], region)).toEqual([]); // passes through the notch (x 40..60, y < 70)
    expect(ids([seg("below", 20, 80, 80, 80)], region)).toEqual(["below"]); // under the notch
    expect(ids([seg("armL", 10, 10, 30, 60)], region)).toEqual(["armL"]);
  });

  it("rejects a triangle that spans the notch although all three vertices are inside", () => {
    const region = lasso(U_CW);
    expect(ids([tri("span", 20, 20, 80, 20, 50, 90)], region)).toEqual([]);
    expect(ids([tri("ok", 10, 10, 30, 10, 20, 90)], region)).toEqual(["ok"]);
  });

  it("a segment that merely grazes a notch corner from inside stays inside", () => {
    const region = lasso(U_CW);
    // Runs along y = 70 through the notch's bottom edge (the border edge 40,70 - 60,70): on the border, so inside.
    expect(ids([seg("graze", 20, 70, 80, 70)], region)).toEqual(["graze"]);
  });

  it("a candidate whose bounds exceed the lasso bounds is rejected without a detailed test", () => {
    expect(ids([pt("p", 101, 1), seg("s", 1, 1, 1, 101)], lasso(SQUARE_CW))).toEqual([]);
  });

  it("a triangle that encloses a hole of a self-intersecting lasso is not inside", () => {
    // Outer square with an inner counter-wound loop: even-odd hole 40..60 around (50,50), joined by a thin bridge.
    const withHole: Vec2[] = [
      [0, 0], [100, 0], [100, 100], [0, 100], [0, 55], [40, 55], [40, 40], [60, 40], [60, 60], [40, 60], [40, 55], [0, 55],
    ];
    // total orientation: clockwise outer minus a small loop, still positive
    const region = lassoRegion(withHole);
    expect(region?.mode).toBe("inside");
    // A triangle around the hole whose edges stay in the region, with border vertices strictly inside it.
    expect(ids([tri("around", 5, 5, 95, 5, 50, 95)], region!)).toEqual([]);
    expect(ids([tri("clear", 5, 5, 30, 5, 5, 30)], region!)).toEqual(["clear"]);
  });
});

describe("lasso counter-clockwise: also what it touches", () => {
  it("selects crossing parts and a region fully inside a large triangle", () => {
    const region = lasso(SQUARE_CCW);
    expect(region.mode).toBe("touching");
    const cands = [
      tri("in", 10, 10, 50, 10, 10, 50),
      tri("cross", 50, 50, 150, 50, 50, 90),
      seg("through", -50, 50, 150, 50),
      tri("huge", -1000, -1000, 5000, -1000, -1000, 5000),
      pt("out", 150, 50),
      seg("segOut", 120, 0, 120, 100),
      tri("triOut", 200, 200, 300, 200, 200, 300),
    ];
    expect(ids(cands, region)).toEqual(["in", "cross", "through", "huge"]);
  });

  it("does not select what lies in a concave notch", () => {
    const region = lasso([...U_CW].reverse());
    expect(region.mode).toBe("touching");
    expect(ids([pt("notch", 50, 30), seg("inNotch", 45, 10, 55, 60), tri("notchTri", 42, 5, 58, 5, 50, 60)], region)).toEqual([]);
    expect(ids([seg("entersArm", 30, 30, 45, 30)], region)).toEqual(["entersArm"]);
    expect(ids([seg("bridges", 20, 30, 80, 30)], region)).toEqual(["bridges"]);
  });

  it("selects a part that touches only a lasso corner", () => {
    const region = lasso(SQUARE_CCW);
    expect(ids([pt("corner", 0, 0), seg("end", 100, 100, 200, 200), tri("t", 100, 0, 200, 0, 200, -100)], region)).toEqual(["corner", "end", "t"]);
  });

  it("a thin triangle crossing the lasso with no vertex inside is selected", () => {
    const region = lasso(SQUARE_CCW);
    expect(ids([tri("thin", -50, 49, 150, 50, -50, 51)], region)).toEqual(["thin"]);
  });

  it("a triangle just outside a diagonal lasso is not selected even if boxes overlap", () => {
    const diamond: Vec2[] = [[50, 0], [0, 50], [50, 100], [100, 50]]; // counter-clockwise on screen
    const region = lasso(diamond);
    expect(region.mode).toBe("touching");
    expect(ids([tri("corner", 0, 0, 20, 0, 0, 20)], region)).toEqual([]); // box overlaps, shape misses
    expect(ids([tri("onto", 0, 0, 60, 0, 0, 60)], region)).toEqual(["onto"]); // no vertex in the diamond, hypotenuse x + y = 60 cuts it
  });
});

describe("self-intersecting lasso (even-odd containment, orientation from total area)", () => {
  // A bow tie whose clockwise left lobe is bigger than the counter-clockwise right lobe: total area is positive.
  const BOW: Vec2[] = [[0, 0], [60, 40], [60, 0], [0, 40]]; // lobes of equal size: cancels (see lassoMode test)
  const LOOP: Vec2[] = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 20], [50, 20], [50, 60], [20, 60], [20, 20], [0, 20]];

  it("orientation comes from the total signed area", () => {
    expect(lassoMode(BOW)).toBeNull();
    const region = lassoRegion(LOOP);
    expect(region).not.toBeNull();
    expect(Math.sign(signedArea(LOOP))).toBe(region!.mode === "inside" ? 1 : -1);
  });

  it("the inner loop is a hole under even-odd", () => {
    const region = lassoRegion([...LOOP].reverse())!; // counter-clockwise: touching
    expect(region.mode).toBe("touching");
    // (35,40) lies in the inner loop (x 20..50, y 20..60) that is covered an even number of times
    expect(pointInPolygon(35, 40, region.xs, region.ys)).toBe(false);
    expect(pointInPolygon(70, 40, region.xs, region.ys)).toBe(true);
    expect(ids([pt("hole", 35, 40), pt("solid", 70, 40)], region)).toEqual(["solid"]);
    // A segment lying completely in the hole misses, one reaching out of it touches.
    expect(ids([seg("holeSeg", 25, 30, 45, 50)], region)).toEqual([]);
    expect(ids([seg("reach", 35, 40, 70, 40)], region)).toEqual(["reach"]);
  });
});

describe("lassoRegion input", () => {
  it("rejects non-finite points", () => {
    expect(lassoRegion([[0, 0], [10, Number.NaN], [10, 10], [0, 10]])).toBeNull();
  });

  it("keeps duplicate consecutive points harmless", () => {
    const region = lassoRegion([[0, 0], [0, 0], [100, 0], [100, 0], [100, 100], [0, 100]])!;
    expect(region.mode).toBe("inside");
    expect(ids([pt("p", 50, 50)], region)).toEqual(["p"]);
  });
});

// --- paint ---------------------------------------------------------------------------------------------------------

describe("paint stroke", () => {
  const stroke = (points: Vec2[], radius: number): PaintRegion => paintRegion(points, radius)!;

  it("selects every part within the radius of the stroke, never needs the whole candidate inside", () => {
    const region = stroke([[0, 50], [100, 50]], 5);
    const cands = [
      pt("near", 50, 54),
      pt("far", 50, 56),
      seg("crossing", 30, 0, 30, 100),
      seg("parallelClose", 0, 45, 100, 45),
      seg("parallelFar", 0, 40, 100, 40),
      tri("under", 40, 40, 60, 40, 50, 60),
    ];
    expect(ids(cands, region)).toEqual(["near", "crossing", "parallelClose", "under"]);
  });

  it("distance exactly equal to the radius touches, a bit more does not", () => {
    const region = stroke([[0, 0], [100, 0]], 10);
    expect(ids([pt("on", 50, 10), pt("over", 50, 10.001)], region)).toEqual(["on"]);
    expect(ids([seg("on", 0, 10, 100, 10), seg("over", 0, 11, 100, 11)], region)).toEqual(["on"]);
    expect(ids([tri("on", 0, 10, 100, 10, 50, 40), tri("over", 0, 10.5, 100, 10.5, 50, 40)], region)).toEqual(["on"]);
  });

  it("round caps: a point beyond the end is measured to the end point", () => {
    const region = stroke([[0, 0], [100, 0]], 10);
    expect(ids([pt("cap", 106, 8)], region)).toEqual(["cap"]); // distance 10
    expect(ids([pt("outsideCap", 108, 8)], region)).toEqual([]); // distance > 10 although inside the box of the swept area
    expect(ids([pt("before", -10, 0), pt("tooFar", -10.5, 0)], region)).toEqual(["before"]);
  });

  it("a single point is a dab and a radius of 0 only selects what the line passes through", () => {
    expect(ids([pt("a", 3, 4), pt("b", 3, 4.1)], stroke([[0, 0]], 5))).toEqual(["a"]);
    const thin = stroke([[0, 50], [100, 50]], 0);
    expect(ids([pt("on", 50, 50), pt("off", 50, 50.01), seg("x", 50, 0, 50, 100)], thin)).toEqual(["on", "x"]);
    expect(stroke([[0, 0]], -5).radius).toBe(0);
  });

  it("a stroke inside a large triangle (not near any triangle border) touches it", () => {
    const region = stroke([[40, 40], [60, 60]], 1);
    expect(ids([tri("big", -1000, -1000, 5000, -1000, -1000, 5000)], region)).toEqual(["big"]);
  });

  it("a stroke that bends around a corner follows the polyline, not its bounding box", () => {
    const region = stroke([[0, 0], [100, 0], [100, 100]], 3);
    expect(ids([pt("inBoxOnly", 20, 80), pt("onSecondLeg", 100, 70), pt("onFirstLeg", 20, 2)], region)).toEqual(["onSecondLeg", "onFirstLeg"]);
  });

  it("a thin triangle crossing the stroke with no vertex near it is selected", () => {
    const region = stroke([[50, 0], [50, 100]], 1);
    expect(ids([tri("thin", 0, 49, 100, 50, 0, 51)], region)).toEqual(["thin"]);
  });

  it("returns null without points or with a non-finite radius or point", () => {
    expect(paintRegion([], 5)).toBeNull();
    expect(paintRegion([[0, 0]], Number.NaN)).toBeNull();
    expect(paintRegion([[Number.NaN, 0]], 5)).toBeNull();
  });

  it("an empty candidate list gives an empty result", () => {
    expect(selectInRegion([], stroke([[0, 0]], 5))).toEqual([]);
    expect(selectInRegion([], FRAME_LTR)).toEqual([]);
    expect(selectInRegion([], lasso(SQUARE_CW))).toEqual([]);
  });
});

// --- scale ---------------------------------------------------------------------------------------------------------

describe("many candidates", () => {
  /** 2 000 candidates in a 50 x 40 grid, 100 triangles each (200 000 triangles); candidate k sits in cell (k % 50, k / 50). */
  function grid(): RegionCandidate<number>[] {
    const out: RegionCandidate<number>[] = [];
    for (let k = 0; k < 2000; k++) {
      const ox = (k % 50) * 20;
      const oy = Math.floor(k / 50) * 20;
      const t = new Float32Array(600);
      for (let i = 0; i < 100; i++) {
        const x = ox + (i % 10) * 1.5 + 1;
        const y = oy + Math.floor(i / 10) * 1.5 + 1;
        t.set([x, y, x + 1, y, x, y + 1], i * 6);
      }
      out.push({ id: k, triangles: t });
    }
    return out;
  }

  it("selects the expected candidates of a large scene for frame and lasso", () => {
    const cands = grid();
    // Cells are 20 px wide; candidate triangles span about 1..16 px inside each cell.
    const frame: RectRegion = rectRegion([0, 0], [105, 65])!; // cells x 0..4, y 0..2 fully inside
    const inside = selectInRegion(cands, frame);
    expect(inside).toHaveLength(15);
    expect(inside.every((k) => k % 50 < 5 && k / 50 < 3)).toBe(true);
    // Column 5 (x 101..115.5) and row 3 (y 61..75.5) are only partly covered: touched, not inside.
    const crossing = selectInRegion(cands, rectRegion([105, 65], [0, 0])!);
    expect(crossing).toHaveLength(6 * 4);
    const poly = selectInRegion(cands, lasso([[0, 0], [105, 0], [105, 65], [0, 65]]));
    expect(poly).toEqual(inside);
  });
});
