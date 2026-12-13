// The snapping of a dragged dimension (screens/sketch/dimension-snap.ts): which dimensions are neighbours, the rows and spacings the number rests
// on, the lining up of numbers, the fixed pixel reach (never derived from the zoom), and the guides. Pure maths, no editor and no layer.
import { describe, expect, it } from "vitest";
import { geometryOf } from "../../../app/src/document/dimension-label.ts";
import type { SketchDimensionView } from "../../../app/src/model/index.ts";
import { DIMENSION_SNAP_PX, directionOf, GUIDE_REACH_PX, linearDimensions, snapLabel, type LinearDimension } from "../../../app/src/screens/sketch/dimension-snap.ts";

const dim = (id: string, label: [number, number], direction: [number, number] = [1, 0]): LinearDimension => ({ id, label, direction });
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));

describe("which dimensions snap and in which direction", () => {
  const sketch = {
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 30, y: 40 }, { id: "p3", x: 5, y: 5 }],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    circles: [{ id: "c1", center: "p3", radius: 4, construction: false }],
  } as unknown as Parameters<typeof geometryOf>[0];
  const g = geometryOf(sketch);
  const view = (over: Partial<SketchDimensionView>): SketchDimensionView => ({ id: "d1", kind: "distance", refs: ["l1"], value: { value: 50, unit: "mm" }, driving: true, label: { x: 1, y: 2 }, state: "ok", ...over });

  it("horizontal and vertical lengths run along u and v, a length along the line it measures", () => {
    expect(directionOf(view({ kind: "distanceX", refs: ["p1", "p2"] }), g)).toEqual([1, 0]);
    expect(directionOf(view({ kind: "distanceY", refs: ["p1", "p2"] }), g)).toEqual([0, 1]);
    near(directionOf(view({}), g)!, [0.6, 0.8]);
  });

  it("the other kinds have no direction and do not snap", () => {
    for (const kind of ["angle", "radius", "diameter", "arcLength", "majorRadius", "minorRadius", "offset"] as const) expect(directionOf(view({ kind, refs: ["c1"] }), g)).toBeNull();
  });

  it("a length that cannot be resolved or has no direction is left out of the neighbours", () => {
    expect(directionOf(view({ refs: ["gone"] }), g)).toBeNull();
    const all = linearDimensions([view({ id: "a" }), view({ id: "b", kind: "radius", refs: ["c1"] }), view({ id: "c", refs: ["gone"] }), view({ id: "d", kind: "distanceX", refs: ["p1", "p2"], label: { x: 7, y: 8 } })], g);
    expect(all.map((d) => d.id)).toEqual(["a", "d"]);
    expect(all[1]!.label).toEqual([7, 8]);
  });
});

describe("resting on the row of a neighbour", () => {
  const neighbours = [dim("n1", [60, -8])];

  it("moves the number onto the row of the neighbour and keeps its place along the line", () => {
    const s = snapLabel([1, 0], neighbours, [20, -8.5], 10);
    expect(s.across).toBe("row");
    near(s.at, [20, -8]);
  });

  it("the reach is a fixed number of pixels at every zoom: 7 px snap, 9 px do not, at 2 and at 80 px per mm", () => {
    for (const pxPerMm of [2, 10, 80]) {
      const row = (px: number) => snapLabel([1, 0], neighbours, [20, -8 + px / pxPerMm], pxPerMm);
      expect(DIMENSION_SNAP_PX).toBe(8);
      expect(row(7).across, `7 px at ${pxPerMm} px/mm`).toBe("row");
      expect(row(9).across, `9 px at ${pxPerMm} px/mm`).toBeNull();
      expect(row(9).at).toEqual([20, -8 + 9 / pxPerMm]);
    }
  });

  it("works along any direction: the row of a slanted dimension line is a slanted line", () => {
    const t = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)] as const;
    const n = [-t[1], t[0]] as const;
    const at = (along: number, across: number): [number, number] => [along * t[0] + across * n[0], along * t[1] + across * n[1]];
    const s = snapLabel(t, [dim("n1", at(40, 12), [-t[0], -t[1]])], at(5, 12.4), 10);
    expect(s.across).toBe("row");
    near(s.at, at(5, 12));
  });

  it("only parallel dimensions count", () => {
    const s = snapLabel([1, 0], [dim("v", [60, -8], [0, 1])], [20, -8.2], 10);
    expect(s.across).toBeNull();
    expect(s.guides).toEqual([]);
  });

  it("nothing in reach, no neighbours, a zero scale: the point comes back untouched", () => {
    expect(snapLabel([1, 0], [], [3, 4], 10)).toEqual({ at: [3, 4], across: null, along: false, guides: [] });
    expect(snapLabel([1, 0], neighbours, [3, 4], 10).at).toEqual([3, 4]);
    expect(snapLabel([1, 0], neighbours, [20, -8], 0).across).toBeNull();
  });

  it("the nearest of several rows wins", () => {
    const rows = [dim("a", [0, -8]), dim("b", [0, -9.2])];
    const s = snapLabel([1, 0], rows, [20, -9], 10);
    expect(s.across).toBe("row");
    near(s.at, [20, -9.2]);
  });

  it("a dashed guide runs along the row through the neighbour and the number, and a little beyond both", () => {
    const s = snapLabel([1, 0], neighbours, [20, -8.5], 10);
    expect(s.guides).toHaveLength(1);
    const [g] = s.guides;
    const pad = GUIDE_REACH_PX / 10;
    near(g!.a, [20 - pad, -8]);
    near(g!.b, [60 + pad, -8]);
  });
});

describe("equal spacing of rows", () => {
  const rows = [dim("a", [0, 10]), dim("b", [0, 20])];

  it("rests on the continuation of two rows (the next gap as wide as the one before) on either side", () => {
    expect(snapLabel([1, 0], rows, [30, 30.4], 10).across).toBe("spacing");
    near(snapLabel([1, 0], rows, [30, 30.4], 10).at, [30, 30]);
    near(snapLabel([1, 0], rows, [30, 0.3], 10).at, [30, 0]);
  });

  it("rests in the middle of the gap between two rows", () => {
    const s = snapLabel([1, 0], rows, [30, 14.6], 10);
    expect(s.across).toBe("spacing");
    near(s.at, [30, 15]);
  });

  it("draws the two rows and the new one", () => {
    const s = snapLabel([1, 0], rows, [30, 30.4], 10);
    expect(s.guides.map((g) => g.a[1]).sort((x, y) => x - y)).toEqual([10, 20, 30]);
  });

  it("a point on a row stays on that row, and one row alone has no spacing", () => {
    const three = [dim("a", [0, 0]), dim("b", [0, 10]), dim("c", [0, 20])];
    expect(snapLabel([1, 0], three, [30, 10.2], 10).across).toBe("row");
    expect(snapLabel([1, 0], [dim("a", [0, 10])], [30, 20], 10).across).toBeNull();
  });
});

describe("lining up with the numbers of the neighbours", () => {
  it("the number is moved along the line onto the number of a neighbour in another row, with a guide across", () => {
    const s = snapLabel([1, 0], [dim("n", [40, 25])], [40.5, 5], 10);
    expect(s.along).toBe(true);
    expect(s.across).toBeNull();
    near(s.at, [40, 5]);
    expect(s.guides).toHaveLength(1);
    const pad = GUIDE_REACH_PX / 10;
    near(s.guides[0]!.a, [40, 5 - pad]);
    near(s.guides[0]!.b, [40, 25 + pad]);
  });

  it("both at once: onto a row and onto a number of another row", () => {
    const s = snapLabel([1, 0], [dim("row", [80, -8]), dim("other", [40, 25])], [40.4, -8.3], 10);
    expect(s.across).toBe("row");
    expect(s.along).toBe(true);
    near(s.at, [40, -8]);
    expect(s.guides).toHaveLength(2);
  });

  it("a neighbour in the row the number rests on is not lined up with (they would lie on each other)", () => {
    const s = snapLabel([1, 0], [dim("n", [40, -8])], [40.4, -8.2], 10);
    expect(s.across).toBe("row");
    expect(s.along).toBe(false);
    near(s.at, [40.4, -8]);
  });

  it("is out of reach beyond the fixed pixel tolerance", () => {
    expect(snapLabel([1, 0], [dim("n", [40, 25])], [40.9, 5], 10).along).toBe(false);
    expect(snapLabel([1, 0], [dim("n", [40, 25])], [40.7, 5], 10).along).toBe(true);
  });
});
