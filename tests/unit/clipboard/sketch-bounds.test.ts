// The anchor of pasted sketch elements (E121): the centre of the rectangle around them. Exact for points, lines, circles, arcs and ellipses.
import { describe, expect, it } from "vitest";
import { rectCentre, sketchSelectionRect } from "../../../app/src/clipboard/sketch-bounds.ts";
import type { SketchView } from "../../../app/src/model/index.ts";

/** A sketch with a rectangle (lines l1..l4 over p1..p4: 0..40 x 0..20), a circle (centre p5 at 100, 50, radius 10) and a quarter arc (centre p6, 200, 0). */
function sketch(): SketchView {
  const pt = (id: string, x: number, y: number) => ({ id, x, y });
  return {
    sketchId: "f1",
    points: [pt("p1", 0, 0), pt("p2", 40, 0), pt("p3", 40, 20), pt("p4", 0, 20), pt("p5", 100, 50), pt("p6", 200, 0), pt("p7", 210, 0), pt("p8", 200, 10), pt("p9", 300, 300), pt("p10", 330, 300), pt("p11", 300, 310)],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p3", construction: false },
      { id: "l3", p1: "p3", p2: "p4", construction: false },
      { id: "l4", p1: "p4", p2: "p1", construction: false },
    ],
    circles: [{ id: "c1", center: "p5", radius: 10, construction: false }],
    // Counter-clockwise from (210, 0) to (200, 10) around (200, 0): the quarter in the upper right.
    arcs: [{ id: "a1", center: "p6", start: "p7", end: "p8", construction: false }],
    // An ellipse around (300, 300): major radius 30 along X, minor radius 10.
    ellipses: [{ id: "e1", center: "p9", majorEnd: "p10", minorEnd: "p11", construction: false }],
    ellipseArcs: [],
    splines: [],
    conics: [],
    texts: [],
    patterns: [],
    constraints: [],
    dimensions: [],
  } as unknown as SketchView;
}

describe("the rectangle around what is copied", () => {
  it("is the corner to corner box of lines and its centre is the anchor", () => {
    const r = sketchSelectionRect(sketch(), ["l1", "l2", "l3", "l4"])!;
    expect(r.rect).toEqual({ min: [0, 0], max: [40, 20] });
    expect(rectCentre(r.rect)).toEqual([20, 10]);
  });

  it("holds a circle by its radius, not by its centre point", () => {
    const r = sketchSelectionRect(sketch(), ["c1"])!;
    expect(r.rect).toEqual({ min: [90, 40], max: [110, 60] });
    expect(rectCentre(r.rect)).toEqual([100, 50]);
  });

  it("holds an arc by what it sweeps: the quarter arc spans its two ends, the centre is not part of it", () => {
    const r = sketchSelectionRect(sketch(), ["a1"])!;
    expect(r.rect.min[0]).toBeCloseTo(200, 9);
    expect(r.rect.min[1]).toBeCloseTo(0, 9);
    expect(r.rect.max[0]).toBeCloseTo(210, 9);
    expect(r.rect.max[1]).toBeCloseTo(10, 9);
  });

  it("holds an ellipse by its two radii", () => {
    const r = sketchSelectionRect(sketch(), ["e1"])!;
    expect(r.rect.min[0]).toBeCloseTo(270, 9);
    expect(r.rect.max[0]).toBeCloseTo(330, 9);
    expect(r.rect.min[1]).toBeCloseTo(290, 9);
    expect(r.rect.max[1]).toBeCloseTo(310, 9);
  });

  it("joins several elements into one rectangle, and a loose point counts as itself", () => {
    const r = sketchSelectionRect(sketch(), ["l1", "c1", "p6"])!;
    expect(r.rect).toEqual({ min: [0, 0], max: [200, 60] });
  });

  it("is the same for what a point of a chosen curve stands for: choosing a circle's centre point and the circle gives the circle's rectangle", () => {
    const r = sketchSelectionRect(sketch(), ["c1", "p5"])!;
    expect(r.rect).toEqual({ min: [90, 40], max: [110, 60] });
  });

  it("refuses an empty choice with the copy tool's own refusal", () => {
    expect(() => sketchSelectionRect(sketch(), [])).toThrow(/Nothing is chosen/);
  });
});
