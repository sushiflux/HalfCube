// Free lines, rectangles and circles on the paper: their limits, moving and dragging them, and the fixed reach within which the pointer snaps.
import { describe, expect, it } from "vitest";
import type { DrawingSheetShape } from "../../../../app/src/document/types.ts";
import { GRID_MM, SNAP_PIXELS, dragShape, makeShape, moveShape, shapeHandles, shapeStroke, snapPoint, snapTargets } from "../../../../app/src/drawing/by-hand/shapes.ts";
import { LINE_WIDTHS } from "../../../../app/src/drawing/types.ts";
import { MAX_DRAWING_PAPER_MM } from "../../../../app/src/engine/generated/protocol.ts";

const line: DrawingSheetShape = { id: "z1", kind: "line", a: { x: 11, y: 12 }, b: { x: 31, y: 12 } };
const rectangle: DrawingSheetShape = { id: "z2", kind: "rectangle", a: { x: 100, y: 100 }, b: { x: 120, y: 140 } };
const circle: DrawingSheetShape = { id: "z3", kind: "circle", centre: { x: 200, y: 50 }, radius: 10 };

describe("a new shape", () => {
  it("is made between two clicks, rounded to hundredths", () => {
    expect(makeShape("line", { x: 1.004, y: 2 }, { x: 5, y: 2 })).toEqual({ kind: "line", a: { x: 1, y: 2 }, b: { x: 5, y: 2 } });
    expect(makeShape("rectangle", { x: 1, y: 2 }, { x: 5, y: 9 }, { wide: true, dashed: true })).toEqual({ kind: "rectangle", a: { x: 1, y: 2 }, b: { x: 5, y: 9 }, wide: true, dashed: true });
    expect(makeShape("circle", { x: 10, y: 10 }, { x: 13, y: 14 }, { wide: false })).toEqual({ kind: "circle", centre: { x: 10, y: 10 }, radius: 5 });
  });

  it("has a size and stays within what a document holds", () => {
    const p = { x: 10, y: 10 };
    expect(makeShape("line", p, p)).toBeNull();
    expect(makeShape("line", p, { x: 10.004, y: 10 })).toBeNull();
    expect(makeShape("line", p, { x: 10.01, y: 10 })).not.toBeNull();
    expect(makeShape("rectangle", p, { x: 30, y: 10 })).toBeNull();
    expect(makeShape("rectangle", p, { x: 10, y: 30 })).toBeNull();
    expect(makeShape("circle", p, p)).toBeNull();
    expect(makeShape("line", p, { x: MAX_DRAWING_PAPER_MM, y: 10 })).not.toBeNull();
    expect(makeShape("line", p, { x: MAX_DRAWING_PAPER_MM + 0.01, y: 10 })).toBeNull();
    expect(makeShape("circle", { x: 0, y: 0 }, { x: MAX_DRAWING_PAPER_MM, y: 0 })).not.toBeNull();
    expect(makeShape("circle", { x: -1000, y: 0 }, { x: 1001, y: 0 })).toBeNull();
  });
});

describe("a chosen shape", () => {
  it("is moved whole, and not out of the document", () => {
    expect(moveShape(line, { x: 1, y: -2 })).toEqual({ ...line, a: { x: 12, y: 10 }, b: { x: 32, y: 10 } });
    expect(moveShape(circle, { x: 1, y: 1 })).toEqual({ ...circle, centre: { x: 201, y: 51 } });
    expect(moveShape(line, { x: MAX_DRAWING_PAPER_MM, y: 0 })).toBeNull();
  });

  it("is dragged at its handles", () => {
    expect(shapeHandles(line)).toHaveLength(2);
    expect(shapeHandles(rectangle)).toEqual([{ x: 100, y: 100 }, { x: 120, y: 100 }, { x: 120, y: 140 }, { x: 100, y: 140 }]);
    expect(dragShape(line, 1, { x: 31, y: 40 })).toEqual({ ...line, b: { x: 31, y: 40 } });
    expect(dragShape(line, 0, { x: 31, y: 12 })).toBeNull();
    // The upper right corner keeps the lower left one where it is.
    expect(dragShape(rectangle, 1, { x: 130, y: 90 })).toEqual({ ...rectangle, a: { x: 100, y: 90 }, b: { x: 130, y: 140 } });
    expect(dragShape(rectangle, 3, { x: 90, y: 150 })).toEqual({ ...rectangle, a: { x: 90, y: 100 }, b: { x: 120, y: 150 } });
    expect(dragShape(rectangle, 2, { x: 100, y: 150 })).toBeNull();
    expect(dragShape(circle, 1, { x: 200, y: 75 })).toEqual({ ...circle, radius: 25 });
    expect(dragShape(circle, 0, { x: 90, y: 90 })).toEqual({ ...circle, centre: { x: 90, y: 90 } });
  });
});

describe("snapping", () => {
  const shapes = [line, rectangle, circle];

  it("reaches as many pixels at every zoom", () => {
    for (const perMm of [1, 4, 20]) {
      const reach = SNAP_PIXELS / perMm;
      expect(snapPoint({ x: 31 + reach * 0.99, y: 12 }, [line], perMm).on).toBe("end");
      expect(snapPoint({ x: 31 + reach * 1.01, y: 12 }, [line], perMm).point).not.toEqual({ x: 31, y: 12 });
    }
  });

  it("takes an end or a middle before the raster, and nothing when both are far", () => {
    expect(snapPoint({ x: 21, y: 12.5 }, shapes, 8)).toEqual({ point: { x: 21, y: 12 }, on: "middle" });
    expect(snapPoint({ x: 110.3, y: 120.2 }, shapes, 8)).toEqual({ point: { x: 110, y: 120 }, on: "middle" });
    // A point on the circle is neither its end nor its middle, but it lies on the raster.
    expect(snapPoint({ x: 210.2, y: 50 }, shapes, 8)).toEqual({ point: { x: 210, y: 50 }, on: "grid" });
    expect(snapPoint({ x: 4 * GRID_MM + 0.5, y: 3 * GRID_MM }, shapes, 8)).toEqual({ point: { x: 20, y: 15 }, on: "grid" });
    expect(snapPoint({ x: 62.4, y: 62.4 }, shapes, 8)).toEqual({ point: { x: 62.4, y: 62.4 }, on: "none" });
  });

  it("leaves out the shape that is being dragged", () => {
    expect(snapTargets(shapes, "z1").some((t) => t.point.y === 12)).toBe(false);
    expect(snapPoint({ x: 31.1, y: 12 }, shapes, 8, "z1").on).toBe("none");
  });
});

describe("on the sheet", () => {
  const owner = { kind: "frame" } as const;

  it("is a thin or a wide line, full or dashed", () => {
    expect(shapeStroke(owner, line)).toMatchObject({ width: LINE_WIDTHS.thin, curves: [{ kind: "line" }] });
    expect(shapeStroke(owner, line).dash).toBeUndefined();
    expect(shapeStroke(owner, { ...rectangle, wide: true, dashed: true })).toMatchObject({ width: LINE_WIDTHS.edge, dash: [2, 1.1] });
    expect(shapeStroke(owner, rectangle).curves).toHaveLength(4);
    expect(shapeStroke(owner, circle).curves).toEqual([{ kind: "circle", center: { x: 200, y: 50 }, radius: 10 }]);
  });
});
