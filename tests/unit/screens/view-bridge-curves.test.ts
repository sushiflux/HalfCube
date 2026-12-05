// Finished sketches in the 3D view draw their arcs, ellipses, splines, conics and texts as well as lines and circles (screens/main/view-bridge.ts).
import { describe, expect, it } from "vitest";
import type { SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import { featureSketchData } from "../../../app/src/screens/main/view-bridge.ts";

const feature = (sketch: SketchData): SketchFeature => ({ id: "f1", type: "sketch", name: "Skizze1", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch });

describe("featureSketchData with curves besides lines and circles", () => {
  it("draws an arc counter-clockwise from its start to its end, as the angles of the viewport", () => {
    const data = featureSketchData(
      feature({
        points: [
          { id: "p1", x: 0, y: 0 },
          { id: "p2", x: 10, y: 0 },
          { id: "p3", x: 0, y: 10 },
          { id: "p4", x: 0, y: -10 },
        ],
        lines: [],
        circles: [],
        arcs: [
          { id: "r5", center: "p1", start: "p2", end: "p3", construction: false },
          { id: "r6", center: "p1", start: "p3", end: "p2", construction: true },
          { id: "r7", center: "p1", start: "p4", end: "p2", construction: false },
        ],
        constraints: [],
      }),
    );
    expect(data.entities.map((e) => [e.id, e.kind, e.geometry.type])).toEqual([[5, "bodyEdge", "arc"], [6, "construction", "arc"], [7, "bodyEdge", "arc"]]);
    const [first, second, third] = data.entities.map((e) => e.geometry as { start: number; end: number; radius: number });
    expect(first!.radius).toBeCloseTo(10, 12);
    expect([first!.start, first!.end]).toEqual([0, Math.PI / 2]);
    // From 90 degrees round through 180 and 270 back to 360: three quarters of a turn.
    expect(second!.start).toBeCloseTo(Math.PI / 2, 12);
    expect(second!.end - second!.start).toBeCloseTo((3 * Math.PI) / 2, 12);
    // From -90 degrees to 0.
    expect(third!.end - third!.start).toBeCloseTo(Math.PI / 2, 12);
  });

  it("draws an ellipse, a spline and a conic as polylines through the right places", () => {
    const data = featureSketchData(
      feature({
        points: [
          { id: "p1", x: 0, y: 0 },
          { id: "p2", x: 10, y: 0 },
          { id: "p3", x: 0, y: 5 },
          { id: "p4", x: 5, y: 5 },
          { id: "p5", x: 10, y: 0 },
          { id: "p6", x: 5, y: 10 },
        ],
        lines: [],
        circles: [],
        ellipses: [{ id: "e7", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }],
        splines: [{ id: "n8", degree: 2, poles: ["p1", "p4", "p5"], knots: [0, 1], mults: [3, 3], construction: false }],
        conics: [{ id: "o9", start: "p1", apex: "p6", end: "p5", rho: { value: 0.5 }, construction: false }],
        constraints: [],
      }),
    );
    expect(data.entities.map((e) => [e.id, e.geometry.type])).toEqual([[7, "polyline"], [8, "polyline"], [9, "polyline"]]);
    const [ellipse, spline, conic] = data.entities.map((e) => (e.geometry as { points: readonly (readonly [number, number])[] }).points);
    // The ellipse starts at the end of its major axis and passes the end of the minor one; the spline runs from its first to its last pole;
    // the conic from its start to its end.
    expect(ellipse![0]).toEqual([10, 0]);
    expect(ellipse!.some((p) => Math.abs(p[0]) < 1e-9 && Math.abs(p[1] - 5) < 1e-9)).toBe(true);
    expect(spline![0]).toEqual([0, 0]);
    expect(spline![spline!.length - 1]).toEqual([10, 0]);
    expect(conic![0]).toEqual([0, 0]);
    expect(conic![conic!.length - 1]).toEqual([10, 0]);
  });

  it("leaves out a curve whose points are not in the sketch", () => {
    const data = featureSketchData(
      feature({
        points: [{ id: "p1", x: 0, y: 0 }],
        lines: [],
        circles: [],
        arcs: [{ id: "r2", center: "p1", start: "p8", end: "p9", construction: false }],
        constraints: [],
      }),
    );
    expect(data.entities).toEqual([]);
  });

  it("draws a text as one closed polyline per outline, all under the id of the text, laid along its baseline", () => {
    // Two outlines in the text frame: a square (the letter) and a smaller one inside (its counter), the second with a curved side.
    const square = [0, 0, 0, 1, 10, 0, 1, 10, 10, 1, 0, 10, 1, 0, 0];
    const counter = [0, 2, 2, 1, 8, 2, 2, 8, 8, 5, 1, 2, 8, 1, 2, 2];
    const data = featureSketchData(
      feature({
        points: [
          { id: "p1", x: 5, y: 5 },
          { id: "p2", x: 5, y: 25 },
        ],
        lines: [],
        circles: [],
        texts: [
          { id: "t12", text: "A", font: "Geist", weight: 400, height: { value: 10, unit: "mm" }, anchor: "p1", direction: "p2", advance: 20, contours: [{ path: square }, { path: counter }], construction: false },
          { id: "t13", text: "A", font: "Geist", weight: 400, height: { value: 10, unit: "mm" }, anchor: "p1", direction: "p2", advance: 20, contours: [{ path: square }], construction: true },
        ],
        constraints: [],
      }),
    );
    expect(data.entities.map((e) => [e.id, e.kind, e.geometry.type])).toEqual([[12, "bodyEdge", "polyline"], [12, "bodyEdge", "polyline"], [13, "construction", "polyline"]]);
    const [letter, hole] = data.entities.map((e) => (e.geometry as { points: readonly (readonly [number, number])[] }).points);
    // The baseline runs from (5, 5) up to (5, 25), so x of the text frame goes up the sketch and y goes to the left: the corner (10, 0) is (5, 15), (0, 10) is (-5, 5).
    expect(letter).toEqual([[5, 5], [5, 15], [-5, 15], [-5, 5], [5, 5]]);
    // Closed: it ends where it starts, and the curved side is cut into more than one segment.
    expect(hole![hole!.length - 1]).toEqual(hole![0]);
    expect(hole!.length).toBeGreaterThan(5);
  });

  it("leaves out a text whose points are not in the sketch, and draws a text of no length along u", () => {
    const base = { text: "A", font: "Geist" as const, weight: 400, height: { value: 10, unit: "mm" as const }, advance: 20, contours: [{ path: [0, 0, 0, 1, 10, 0, 1, 10, 10, 1, 0, 0] }], construction: false };
    const data = featureSketchData(
      feature({
        points: [
          { id: "p1", x: 0, y: 0 },
          { id: "p2", x: 0, y: 0 },
        ],
        lines: [],
        circles: [],
        texts: [
          { id: "t5", anchor: "p1", direction: "p8", ...base },
          { id: "t6", anchor: "p1", direction: "p2", ...base },
        ],
        constraints: [],
      }),
    );
    expect(data.entities.map((e) => e.id)).toEqual([6]);
    expect((data.entities[0]!.geometry as { points: readonly (readonly [number, number])[] }).points[1]).toEqual([10, 0]);
  });
});
