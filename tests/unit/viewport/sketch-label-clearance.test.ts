// Where the number of a dimension is drawn (viewport/sketch/label-clearance.ts): the stored label (sketch mm) kept a text box and a gap away from the
// geometry it measures, measured in SCREEN PIXELS, so that zoomed out the numbers do not lie on their geometry; zoomed in nothing changes. Also the
// graphics of the layer built from it, and the rows of the snapping of a dragged number, which are the rows as they are drawn.
import { describe, expect, it } from "vitest";
import { geometryOf } from "../../../app/src/document/dimension-label.ts";
import type { SketchDimensionView } from "../../../app/src/model/editors.ts";
import { linearDimensions, snapLabel } from "../../../app/src/screens/sketch/dimension-snap.ts";
import { dimensionGraphic } from "../../../app/src/viewport/sketch/dimensions.ts";
import { ANGLE_MIN_RADIUS_PX, clearOf, displayedLabel, LABEL_GAP_PX, labelClearancePx } from "../../../app/src/viewport/sketch/label-clearance.ts";
import { LABEL_HALF_HEIGHT_PX, LABEL_HALF_WIDTH_PX } from "../../../app/src/viewport/sketch/pick.ts";
import { buildScene } from "../../../app/src/viewport/sketch/scene.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const view = rectangleView({ x0: 0, y0: 0, x1: 200, y1: 120 });
const g = geometryOf(view);
const dim = (kind: string, refs: string[], label: { x: number; y: number }, extra: object = {}) =>
  ({ id: "d1", kind, refs, value: { value: 1, unit: "mm" }, driving: true, label, state: "ok", ...extra }) as unknown as SketchDimensionView;

/** The pixel distance of a point of the sketch from the line y = 0 (the bottom edge of the rectangle), at `px` pixels per mm. */
const pxAbove = (label: readonly [number, number], px: number): number => label[1] * px;

describe("how far the centre of a number must stand off, in pixels", () => {
  it("is the half height of the box plus the gap above a horizontal line, the half width plus the gap beside a vertical one", () => {
    expect(labelClearancePx([0, 1])).toBe(LABEL_HALF_HEIGHT_PX + LABEL_GAP_PX);
    expect(labelClearancePx([0, -1])).toBe(LABEL_HALF_HEIGHT_PX + LABEL_GAP_PX);
    expect(labelClearancePx([1, 0])).toBe(LABEL_HALF_WIDTH_PX + LABEL_GAP_PX);
    expect(labelClearancePx([5, 0])).toBe(LABEL_HALF_WIDTH_PX + LABEL_GAP_PX); // a direction need not be a unit vector
    const diagonal = labelClearancePx([1, 1]);
    expect(diagonal).toBeGreaterThan(labelClearancePx([0, 1]));
    expect(diagonal).toBeLessThan(labelClearancePx([1, 0]));
  });
});

describe("clearOf: out of the intervals around the anchors, to the nearest place", () => {
  it("leaves a value that is outside as it is", () => {
    expect(clearOf(7, [0], 5)).toBe(7);
    expect(clearOf(-5, [0], 5)).toBe(-5); // on the edge: outside
  });
  it("keeps the side a value is on", () => {
    expect(clearOf(2, [0], 5)).toBe(5);
    expect(clearOf(-2, [0], 5)).toBe(-5);
  });
  it("sends a value exactly on the anchor to the positive side", () => {
    expect(clearOf(0, [0], 5)).toBe(5);
  });
  it("goes outside both anchors when they are closer than two margins and the value is between them", () => {
    expect(clearOf(4, [0, 6], 5)).toBe(11);
    expect(clearOf(2, [0, 6], 5)).toBe(-5);
  });
  it("stays between anchors that are far apart, next to the nearer one", () => {
    expect(clearOf(3, [0, 100], 5)).toBe(5);
    expect(clearOf(98, [0, 100], 5)).toBe(95);
  });
  it("does nothing without a margin", () => {
    expect(clearOf(0, [0], 0)).toBe(0);
  });
});

describe("a length beside a line: the placement math at several zooms", () => {
  // The bottom edge l1 runs from (0, 0) to (200, 0); its number was put 6 mm above it (what the shape tools and the commands store).
  const stored = { x: 100, y: 6 };
  const d = dim("distance", ["l1"], stored);
  const need = LABEL_HALF_HEIGHT_PX + LABEL_GAP_PX;

  it("is as stored when zoomed in far enough that 6 mm is more than the clearance", () => {
    for (const px of [3.1, 4, 8, 20, 100]) expect(displayedLabel(d, g, 1 / px)).toEqual([100, 6]);
  });

  it("keeps the number a fixed number of pixels off the line however far the view is zoomed out", () => {
    for (const px of [2, 1, 0.5, 0.2, 0.05, 0.01]) {
      const shown = displayedLabel(d, g, 1 / px);
      expect(pxAbove(shown, px)).toBeCloseTo(need, 9);
      expect(shown[0]).toBe(100); // along the line it is not moved
    }
  });

  it("keeps the side the number was put on (below stays below, exactly on the line goes above)", () => {
    expect(pxAbove(displayedLabel(dim("distance", ["l1"], { x: 100, y: -2 }), g, 1 / 0.1), 0.1)).toBeCloseTo(-need, 9);
    expect(pxAbove(displayedLabel(dim("distance", ["l1"], { x: 100, y: 0 }), g, 1 / 0.1), 0.1)).toBeCloseTo(need, 9);
  });

  it("does not pull a number that is further away in, at any zoom", () => {
    for (const px of [0.05, 0.5, 5]) expect(displayedLabel(dim("distance", ["l1"], { x: 100, y: 5000 }), g, 1 / px)).toEqual([100, 5000]);
  });

  it("is idempotent: a displayed place is displayed as it is", () => {
    const once = displayedLabel(d, g, 10);
    expect(displayedLabel({ ...d, label: { x: once[0], y: once[1] } }, g, 10)).toEqual(once);
  });

  it("gives more room beside a vertical line than above a horizontal one", () => {
    // The right edge l2 runs up from (200, 0) to (200, 120); its number 6 mm to the right.
    const side = displayedLabel(dim("distance", ["l2"], { x: 206, y: 60 }), g, 1 / 0.1);
    expect((side[0] - 200) * 0.1).toBeCloseTo(LABEL_HALF_WIDTH_PX + LABEL_GAP_PX, 9);
    expect(side[1]).toBe(60);
  });

  it("leaves an unresolved dimension and a degenerate zoom alone", () => {
    expect(displayedLabel(dim("distance", ["gone"], stored), g, 10)).toEqual([100, 6]);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(displayedLabel(d, g, bad)).toEqual([100, 6]);
  });
});

describe("horizontal and vertical lengths between two points", () => {
  it("keeps the dimension line a text box away from both points (distanceX: in v)", () => {
    // p1 (0, 0) and p2 (200, 0): the line at v = 6.
    const shown = displayedLabel(dim("distanceX", ["p1", "p2"], { x: 100, y: 6 }), g, 1 / 0.1);
    expect(shown[0]).toBe(100);
    expect(shown[1] * 0.1).toBeCloseTo(LABEL_HALF_HEIGHT_PX + LABEL_GAP_PX, 9);
  });
  it("keeps it a text width away from both points (distanceY: in u)", () => {
    const shown = displayedLabel(dim("distanceY", ["p2", "p3"], { x: 206, y: 60 }), g, 1 / 0.1);
    expect(shown[1]).toBe(60);
    expect((shown[0] - 200) * 0.1).toBeCloseTo(LABEL_HALF_WIDTH_PX + LABEL_GAP_PX, 9);
  });
  it("is unchanged when zoomed in", () => {
    expect(displayedLabel(dim("distanceX", ["p1", "p2"], { x: 100, y: 6 }), g, 1 / 20)).toEqual([100, 6]);
  });
});

describe("angles, circles, arcs and ellipses", () => {
  const circle = geometryOf({
    points: [{ id: "c", x: 0, y: 0 }, { id: "a", x: 20, y: 0 }, { id: "b", x: 0, y: 20 }, { id: "e1", x: 50, y: 0 }, { id: "e2", x: 0, y: 30 }],
    lines: [{ id: "x1", p1: "c", p2: "a" }, { id: "x2", p1: "c", p2: "b" }],
    circles: [{ id: "k1", center: "c", radius: 20 }],
    arcs: [{ id: "r1", center: "c", start: "a", end: "b" }],
    ellipses: [{ id: "el", center: "c", majorEnd: "e1", minorEnd: "e2" }],
  } as unknown as Parameters<typeof geometryOf>[0]);
  const at = (kind: string, refs: string[], x: number, y: number, mmPerPx: number) => displayedLabel(dim(kind, refs, { x, y }), circle, mmPerPx);

  it("an angle: the number is at least ANGLE_MIN_RADIUS_PX (or its box) from the vertex, and unchanged when it is further", () => {
    const shown = at("angle", ["x1", "x2"], 4, 4, 0.5);
    expect(Math.hypot(...shown) / 0.5).toBeGreaterThanOrEqual(ANGLE_MIN_RADIUS_PX - 1e-9);
    expect(shown[0]).toBeCloseTo(shown[1], 9); // on the same ray, direction kept
    expect(at("angle", ["x1", "x2"], 40, 40, 0.5)).toEqual([40, 40]);
    // On the vertex itself: along the bisector.
    const onVertex = at("angle", ["x1", "x2"], 0, 0, 0.5);
    expect(onVertex[0]).toBeCloseTo(onVertex[1], 9);
    expect(onVertex[0]).toBeGreaterThan(0);
  });

  it("a diameter or a radius outside the rim stands off the rim by the clearance, inside the rim it is left", () => {
    const shown = at("diameter", ["k1"], 20 + 6, 0, 5); // 5 mm per pixel: zoomed far out
    expect(shown[0]).toBeCloseTo(20 + labelClearancePx([1, 0]) * 5, 9);
    expect(at("radius", ["k1"], 5, 5, 5)).toEqual([5, 5]);
    expect(at("radius", ["k1"], 20 + 40, 0, 0.1)).toEqual([60, 0]);
  });

  it("the length of an arc stands off the arc by the clearance, inside only when the arc is big enough", () => {
    const far = at("arcLength", ["r1"], Math.SQRT1_2 * 26, Math.SQRT1_2 * 26, 0.5);
    expect(Math.hypot(...far) - 20).toBeCloseTo(labelClearancePx([1, 1]) * 0.5, 9);
    // 6 mm inside a small arc (at 0.5 mm per px 20 mm is 40 px) goes outside, a bigger one keeps the inside.
    const inside = at("arcLength", ["r1"], Math.SQRT1_2 * 14, Math.SQRT1_2 * 14, 0.5);
    expect(Math.hypot(...inside)).toBeGreaterThan(20);
    expect(Math.hypot(...at("arcLength", ["r1"], Math.SQRT1_2 * 14, Math.SQRT1_2 * 14, 0.05))).toBeCloseTo(14, 9);
  });

  it("an ellipse radius stands off the end of its semi-axis, between the centre and the end it is left", () => {
    const shown = at("majorRadius", ["el"], 50 + 10, 0, 0.5);
    expect(shown[0]).toBeCloseTo(50 + labelClearancePx([1, 0]) * 0.5, 9);
    expect(at("majorRadius", ["el"], 25, 0, 0.5)).toEqual([25, 0]);
    expect(at("minorRadius", ["el"], 0, 30 + 8, 0.5)[1]).toBeCloseTo(30 + labelClearancePx([0, 1]) * 0.5, 9);
  });
});

describe("the graphics of the layer and the snapping use the place that is drawn", () => {
  const scene = buildScene(view);
  const stored = dim("distance", ["l1"], { x: 100, y: 6 });

  it("draws the number, the dimension line and the extension lines at the displayed place, at every zoom", () => {
    for (const px of [20, 5, 1, 0.1]) {
      const mm = 1 / px;
      const graphic = dimensionGraphic(stored, scene, mm)!;
      expect(graphic.label).toEqual(displayedLabel(stored, geometryOf(view), mm));
      // The dimension line passes through the number.
      const line = graphic.segments.find((s) => s[0][1] === s[1][1] && Math.abs(s[0][1] - graphic.label[1]) < 1e-9);
      expect(line).toBeDefined();
    }
  });

  it("keeps the stored place when zoomed in (the same graphic as before)", () => {
    expect(dimensionGraphic(stored, scene, 0.05)!.label).toEqual([100, 6]);
  });

  it("the number of an angle sits on the arc that is drawn", () => {
    const graphic = dimensionGraphic(dim("angle", ["l1", "l2"], { x: 190, y: 1 }), scene, 2)!;
    // The graphic of an angle has its arc on the radius of the label (at least ANGLE_MIN_RADIUS_PX).
    const radius = Math.hypot(graphic.label[0] - 200, graphic.label[1]);
    for (const s of graphic.segments) if (Math.abs(Math.hypot(s[0][0] - 200, s[0][1]) - radius) < 1e-6) return;
    expect.fail("no arc segment on the radius of the number");
  });

  it("the rows a dragged number snaps to are the rows as drawn, so the snap reaches the same fixed pixels at every zoom", () => {
    const neighbour = dim("distance", ["l3"], { x: 100, y: 120 + 6 }); // 6 mm above the top edge
    const d2 = { ...neighbour, id: "d2" };
    for (const px of [10, 0.1]) {
      const mm = 1 / px;
      const [n] = linearDimensions([d2], g, mm);
      const drawn = displayedLabel(d2, g, mm);
      expect(n!.label).toEqual(drawn);
      // A pointer 5 px beside that row snaps onto the drawn row, whatever the zoom.
      const target: [number, number] = [drawn[0] + 40 * mm, drawn[1] + 5 * mm];
      const snap = snapLabel([1, 0], [n!], target, px);
      expect(snap.across).toBe("row");
      expect(snap.at[1]).toBeCloseTo(drawn[1], 9);
    }
    // Without the scale the stored place is used (the callers that know no zoom).
    expect(linearDimensions([d2], g)[0]!.label).toEqual([100, 126]);
  });
});

describe("between a point and a line, or two lines: along the dimension line, away from the line", () => {
  const parallel = geometryOf({
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 60, y: 0 }, { id: "p3", x: 0, y: 10 }, { id: "p4", x: 60, y: 10 }, { id: "q", x: 0, y: 120 }],
    lines: [{ id: "l1", p1: "p1", p2: "p2" }, { id: "l2", p1: "p3", p2: "p4" }],
    circles: [],
  } as unknown as Parameters<typeof geometryOf>[0]);
  const at = (kind: string, refs: string[], x: number, y: number, mmPerPx: number) => displayedLabel(dim(kind, refs, { x, y }), parallel, mmPerPx);

  it("a point and a line: the number keeps the pixel clearance from the line along the measured segment", () => {
    // The point q (0, 120) and its foot (0, 0) on l1: the number was put at height 60, 6 mm beside the segment.
    expect(at("distance", ["q", "l1"], 6, 60, 0.1)).toEqual([6, 60]); // 18 px = 1.8 mm: room enough
    const far = at("distance", ["q", "l1"], 6, 60, 5); // 18 px = 90 mm: it stays that far from the line
    expect(far[0]).toBe(6);
    expect(far[1]).toBeCloseTo(90, 9);
  });

  it("two lines: a number in a wide gap stays, in a gap that is too narrow for it goes out beyond the lines", () => {
    expect(at("distance", ["l1", "l2"], 36, 5, 0.25)).toEqual([36, 5]); // 40 px between the lines: room for the number
    const narrow = at("offset", ["l1", "l2"], 36, 5, 2); // 5 px between the lines
    expect(narrow[0]).toBe(36);
    expect(Math.abs(narrow[1] - 5)).toBeGreaterThan(30);
    const outside = narrow[1] > 10 ? narrow[1] - 10 : -narrow[1];
    expect(outside / 2).toBeGreaterThanOrEqual(LABEL_HALF_HEIGHT_PX + LABEL_GAP_PX - 1e-9);
  });
});
