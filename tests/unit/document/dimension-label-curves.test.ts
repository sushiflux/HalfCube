// The labels of the dimensions of arcs and ellipses (arcLength, majorRadius, minorRadius), and that an arc answers radius and diameter like
// the circle it lies on. The label is stored relative to the geometry (document/dimension-label.ts); a round trip must give the point back.
import { describe, expect, it } from "vitest";
import { geometryOf, labelPlacement, labelPosition, measuredSegment } from "../../../app/src/document/dimension-label.ts";
import type { SketchData } from "../../../app/src/document/types.ts";

const sketch: SketchData = {
  points: [
    { id: "pc", x: 10, y: 20 },
    { id: "ps", x: 15, y: 20 }, // start: angle 0, radius 5
    { id: "pe", x: 10, y: 25 }, // end: a quarter turn counter-clockwise
    { id: "ec", x: 50, y: 0 },
    { id: "em", x: 50, y: 10 }, // major end: straight up, major radius 10
    { id: "en", x: 46, y: 0 }, // minor end: a quarter turn counter-clockwise from the major end, radius 4
  ],
  lines: [],
  circles: [],
  arcs: [{ id: "r1", center: "pc", start: "ps", end: "pe", construction: false }],
  ellipses: [{ id: "e1", center: "ec", majorEnd: "em", minorEnd: "en", construction: false }],
  constraints: [],
};
const g = geometryOf(sketch);
/** A geometry that knows no arcs and no ellipses (a viewport scene before it is taught them). */
const blindOf = (full: typeof g): typeof g => ({ point: (r) => full.point(r), line: (r) => full.line(r), circle: (r) => full.circle(r) });

describe("an arc is a circle for the dimensions that measure a circle", () => {
  it("answers circle() with its centre and the radius |start - centre|", () => {
    expect(g.circle("r1")).toEqual({ c: [10, 20], r: 5 });
  });

  it("answers arc() with its start angle and its counter-clockwise sweep", () => {
    const arc = g.arc!("r1")!;
    expect(arc.c).toEqual([10, 20]);
    expect(arc.r).toBe(5);
    expect(arc.start).toBeCloseTo(0, 12);
    expect(arc.sweep).toBeCloseTo(Math.PI / 2, 12);
  });

  it("takes the long way round when the end lies clockwise of the start", () => {
    const long = geometryOf({ ...sketch, points: sketch.points.map((p) => (p.id === "pe" ? { ...p, x: 10, y: 15 } : p)) });
    expect(long.arc!("r1")!.sweep).toBeCloseTo((3 * Math.PI) / 2, 12);
  });

  it("places the label of a radius or diameter next to the arc as a multiple of its radius", () => {
    expect(labelPosition("radius", ["r1"], { x: 2, y: 0 }, g)).toEqual({ x: 20, y: 20 });
    const back = labelPlacement("diameter", ["r1"], { x: 20, y: 20 }, g);
    expect(back).toEqual({ x: 2, y: 0 });
  });

  it("measures a distance to an arc as to its whole circle (its rim)", () => {
    const rim = measuredSegment(["far", "r1"], geometryOf({ ...sketch, points: [...sketch.points, { id: "far", x: 30, y: 20 }] }))!;
    expect(rim.a).toEqual([30, 20]);
    expect(rim.b[0]).toBeCloseTo(15, 12);
    expect(rim.b[1]).toBeCloseTo(20, 12);
  });
});

describe("arcLength", () => {
  it("sits at a share of the arc's angle from the start, and radially outwards by y mm", () => {
    // Half way along the quarter arc (45 degrees), 3 mm outside it: radius 5 + 3 = 8.
    const at = labelPosition("arcLength", ["r1"], { x: 0.5, y: 3 }, g)!;
    expect(at.x).toBeCloseTo(10 + 8 * Math.cos(Math.PI / 4), 12);
    expect(at.y).toBeCloseTo(20 + 8 * Math.sin(Math.PI / 4), 12);
  });

  it("is 0 at the start and 1 at the end", () => {
    expect(labelPosition("arcLength", ["r1"], { x: 0, y: 0 }, g)!.x).toBeCloseTo(15, 12);
    const end = labelPosition("arcLength", ["r1"], { x: 1, y: 0 }, g)!;
    expect(end.x).toBeCloseTo(10, 12);
    expect(end.y).toBeCloseTo(25, 12);
  });

  it("gives the point back through the round trip, also beyond the ends and inside the arc", () => {
    for (const label of [{ x: 0.5, y: 3 }, { x: -0.2, y: 4 }, { x: 1.3, y: -2 }, { x: 0.9, y: 0.5 }]) {
      const at = labelPosition("arcLength", ["r1"], label, g)!;
      const back = labelPlacement("arcLength", ["r1"], at, g);
      expect(back.x).toBeCloseTo(label.x, 9);
      expect(back.y).toBeCloseTo(label.y, 9);
    }
  });

  it("cannot be placed on a geometry that knows no arcs: no position, and the middle (0, 0) as the stored label", () => {
    const blind = blindOf(g);
    expect(labelPosition("arcLength", ["r1"], { x: 0.5, y: 1 }, blind)).toBeNull();
    expect(labelPlacement("arcLength", ["r1"], { x: 1, y: 1 }, blind)).toEqual({ x: 0, y: 0 });
  });
});

describe("majorRadius and minorRadius", () => {
  it("know the ellipse: centre, major radius, direction of the major axis and minor radius", () => {
    const e = g.ellipse!("e1")!;
    expect(e.c).toEqual([50, 0]);
    expect(e.a).toBe(10);
    expect(e.angle).toBeCloseTo(Math.PI / 2, 12);
    expect(e.b).toBe(4);
  });

  it("place the label as multiples of the major radius, x along the major axis, y along the minor axis (towards the minor end)", () => {
    // The major axis points up, the minor axis (a quarter turn counter-clockwise) points left.
    const at = labelPosition("majorRadius", ["e1"], { x: 0.5, y: 0.25 }, g)!;
    expect(at.x).toBeCloseTo(50 - 2.5, 12);
    expect(at.y).toBeCloseTo(5, 12);
    const same = labelPosition("minorRadius", ["e1"], { x: 0.5, y: 0.25 }, g)!;
    expect(same).toEqual(at);
  });

  it("give the point back through the round trip", () => {
    for (const kind of ["majorRadius", "minorRadius"] as const) {
      for (const label of [{ x: 0.6, y: 0.1 }, { x: -1.2, y: 0.8 }, { x: 0, y: 0 }]) {
        const at = labelPosition(kind, ["e1"], label, g)!;
        const back = labelPlacement(kind, ["e1"], at, g);
        expect(back.x).toBeCloseTo(label.x, 9);
        expect(back.y).toBeCloseTo(label.y, 9);
      }
    }
  });

  it("without an ellipse: no position, the middle as the stored label", () => {
    const blind = blindOf(g);
    expect(labelPosition("majorRadius", ["e1"], { x: 1, y: 1 }, blind)).toBeNull();
    expect(labelPlacement("minorRadius", ["e1"], { x: 3, y: 4 }, blind)).toEqual({ x: 0, y: 0 });
  });
});
