import { describe, expect, it } from "vitest";
import type { DrawingSheetShape } from "../../../app/src/document/types.ts";
import type { FlatCurve } from "../../../app/src/drawing/curves.ts";
import { chainPreview, handSnap, pointAhead, previewAxes, previewTextSize } from "../../../app/src/screens/main/drawing/by-hand/geometry.ts";

const line: FlatCurve = { kind: "line", start: { x: 10, y: 10 }, end: { x: 50, y: 10 } };
const shape: DrawingSheetShape = { id: "z1", kind: "line", a: { x: 100, y: 100 }, b: { x: 120, y: 100 } };

describe("snapping by hand", () => {
  // 4 pixels per mm: 8 pixels reach 2 mm.
  it("takes the ends and middles of the views and of the shapes", () => {
    expect(handSnap({ x: 11, y: 11 }, [], [line], 4)).toEqual({ point: { x: 10, y: 10 }, on: "end" });
    expect(handSnap({ x: 31, y: 9 }, [], [line], 4)).toEqual({ point: { x: 30, y: 10 }, on: "middle" });
    expect(handSnap({ x: 101, y: 100 }, [shape], [line], 4)).toEqual({ point: { x: 100, y: 100 }, on: "end" });
  });

  it("falls back to the raster and then to the pointer", () => {
    expect(handSnap({ x: 76, y: 64.5 }, [], [line], 4)).toEqual({ point: { x: 75, y: 65 }, on: "grid" });
    expect(handSnap({ x: 77.5, y: 62.5 }, [], [line], 4).on).toBe("none");
  });

  it("leaves out the shape that is dragged", () => {
    expect(handSnap({ x: 101, y: 101 }, [shape], [], 4, "z1").on).toBe("grid");
  });
});

describe("keyboard", () => {
  const points = [{ x: 0, y: 0 }, { x: 10, y: 1 }, { x: 30, y: 0 }, { x: 10, y: 40 }];
  it("goes to the nearest point ahead", () => {
    expect(pointAhead(points, points[0]!, { x: 1, y: 0 })).toBe(points[1]);
    expect(pointAhead(points, points[1]!, { x: 0, y: 1 })).toBe(points[3]);
    expect(pointAhead(points, points[0]!, { x: -1, y: 0 })).toBeNull();
  });
});

describe("chain preview", () => {
  const view = { x: 10, y: 20, width: 80, height: 50 };
  // Drawn at 1:1, so a place of the paper is one of the model.
  const place = (x: number, y: number, u = x) => ({ x, y, at: { u, v: -y } });
  const points = [place(10, 70), place(90, 70), place(40, 20)];

  it("measures in the model where the view is shortened", () => {
    // The part is 1000 long and drawn 80 long; its other corner lies in the piece that is left out, so it is drawn at the break line.
    const shortened = [place(10, 70, 0), place(90, 70, 1000), place(50, 20, 400), place(50, 20, 600)];
    const row = { kind: "row", side: "below", row: 0 } as const;
    expect(chainPreview("chain", shortened, "horizontal", row, view).map((m) => m.length)).toEqual([400, 200, 400]);
    expect(chainPreview("baseline", shortened, "horizontal", row, view).map((m) => m.length)).toEqual([400, 600, 1000]);
    expect(chainPreview("chain", shortened, "horizontal", row, view).at(-1)!.to.x).toBe(90);
  });

  it("measures from each point to the next, on one line", () => {
    const made = chainPreview("chain", points, "horizontal", { kind: "row", side: "below", row: 0 }, view);
    expect(made.map((m) => m.length)).toEqual([30, 50]);
    expect(made.map((m) => m.from.y)).toEqual([80, 80]);
  });

  it("measures all from the first point, each a row further out, the shortest inside", () => {
    const made = chainPreview("baseline", points, "horizontal", { kind: "row", side: "below", row: 0 }, view);
    expect(made.map((m) => m.length)).toEqual([30, 80]);
    expect(made.map((m) => m.from.y)).toEqual([80, 87]);
  });

  it("stands left of the view and leaves out points at the same height", () => {
    const made = chainPreview("chain", points, "vertical", { kind: "line", side: "left", offset: 4 }, view);
    expect(made).toHaveLength(1);
    expect(made[0]!.from.x).toBe(6);
    expect(made[0]!.length).toBe(50);
  });

  it("offers only the directions in which the points differ", () => {
    expect(previewAxes(points)).toEqual(["horizontal", "vertical"]);
    expect(previewAxes([place(1, 2), place(5, 2)])).toEqual(["horizontal"]);
  });
});

describe("the numbers of the preview", () => {
  const font = { unitsPerEm: 1000, capHeight: 700 };
  it("are as large as on the paper while that can be read", () => {
    // 3.5 mm capitals are 5 mm type.
    for (const k of [2, 4, 12]) expect(previewTextSize(k, font)).toBeCloseTo(5);
  });
  it("are set larger on a sheet shown small, but never more than their row holds", () => {
    expect(previewTextSize(1.8, font)).toBeCloseTo(10 / 1.8);
    for (const k of [1.2, 0.5]) expect(previewTextSize(k, font)).toBeCloseTo(6);
  });
});
