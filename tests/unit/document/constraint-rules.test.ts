// The reading rules of the two constraints that join several elements, the engine's own (readConstraint in document.cpp): a polygon is
// a circle and a closed chain of its own lines in order, a curvature constraint joins two different curves that are not both lines. The document
// check (documentProblems) and the helpers the sketch editor uses say the same.
import { describe, expect, it } from "vitest";
import { bundleBreak, bundleProblems } from "../../../app/src/document/constraint-rules.ts";
import type { GeometricConstraint, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document } from "../../fixtures/engine/cases.ts";

/** A square of four lines l1..l4 over the points p1..p4 (closed chain), a circle c1 through them, a free line l9 and a free point. */
function square(extra: Partial<SketchData> = {}): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 10, y: 10 },
      { id: "p4", x: 0, y: 10 },
      { id: "p5", x: 5, y: 5 },
      { id: "p8", x: 20, y: 0 },
      { id: "p9", x: 30, y: 0 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p3", construction: false },
      { id: "l3", p1: "p3", p2: "p4", construction: false },
      { id: "l4", p1: "p4", p2: "p1", construction: false },
      { id: "l9", p1: "p8", p2: "p9", construction: false },
    ],
    circles: [{ id: "c1", center: "p5", radius: 7, construction: true }],
    constraints: [],
    ...extra,
  };
}

const polygon = (refs: string[]): GeometricConstraint => ({ id: "k1", kind: "polygon", refs });
const curvature = (refs: string[]): GeometricConstraint => ({ id: "k1", kind: "curvature", refs });
const withBundle = (c: GeometricConstraint, extra: Partial<SketchData> = {}): SketchData => square({ constraints: [c], ...extra });

describe("a polygon constraint", () => {
  it("is the circle and the sides in chain order; where the chain starts does not matter", () => {
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "l2", "l3", "l4"])).toBeNull();
    expect(bundleBreak(square(), "polygon", ["c1", "l3", "l4", "l1", "l2"])).toBeNull();
  });

  it("needs at least three lines (four references)", () => {
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "l2"])).toMatchObject({ code: "polygonChain" });
    expect(bundleBreak(square(), "polygon", ["c1"])).toMatchObject({ code: "polygonChain" });
    expect(bundleBreak(square(), "polygon", [])).toMatchObject({ code: "polygonChain" });
  });

  it("needs a circle first", () => {
    expect(bundleBreak(square(), "polygon", ["l1", "l2", "l3", "l4"])).toMatchObject({ code: "polygonCircle" });
    expect(bundleBreak(square(), "polygon", ["p5", "l1", "l2", "l3", "l4"])).toMatchObject({ code: "polygonCircle" });
  });

  it("needs a closed chain, in order, of own lines, each once", () => {
    // Out of order: l2 does not follow l1 when l3 comes next.
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "l3", "l2", "l4"])).toMatchObject({ code: "polygonChain", message: expect.stringContaining("no closed chain") });
    // Open: the last side does not end where the first starts.
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "l2", "l3"])).toMatchObject({ code: "polygonChain" });
    // A side twice, a line that is no part of the chain, a point instead of a line.
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "l2", "l1", "l4"])).toMatchObject({ code: "polygonChain", message: expect.stringContaining("a second time") });
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "l2", "l3", "l9"])).toMatchObject({ code: "polygonChain" });
    expect(bundleBreak(square(), "polygon", ["c1", "l1", "p2", "l3", "l4"])).toMatchObject({ code: "polygonChain", message: expect.stringContaining("not a line of the sketch") });
    // Fixed geometry is no side of a polygon.
    expect(bundleBreak(square(), "polygon", ["c1", "@axisU", "l2", "l3"])).toMatchObject({ code: "polygonChain" });
  });

  it("passes a corner only once (two loops through one point are no polygon)", () => {
    // Two triangles that share the point p2: the chain l1 l2 l3 l4 l5 l6 is closed but passes p2 twice.
    const eight = square({
      points: [
        { id: "p1", x: 0, y: 0 },
        { id: "p2", x: 10, y: 0 },
        { id: "p3", x: 10, y: 10 },
        { id: "p6", x: 20, y: 0 },
        { id: "p7", x: 20, y: -10 },
        { id: "p5", x: 5, y: 5 },
      ],
      lines: [
        { id: "l1", p1: "p2", p2: "p3", construction: false },
        { id: "l2", p1: "p3", p2: "p1", construction: false },
        { id: "l3", p1: "p1", p2: "p2", construction: false },
        { id: "l4", p1: "p2", p2: "p6", construction: false },
        { id: "l5", p1: "p6", p2: "p7", construction: false },
        { id: "l6", p1: "p7", p2: "p2", construction: false },
      ],
    });
    expect(bundleBreak(eight, "polygon", ["c1", "l1", "l2", "l3", "l4", "l5", "l6"])).toMatchObject({ code: "polygonChain", message: expect.stringContaining("each corner once") });
  });
});

describe("a curvature constraint", () => {
  const arcs = (): Partial<SketchData> => ({
    points: [...square().points, { id: "p11", x: 40, y: 5 }],
    arcs: [{ id: "r1", center: "p5", start: "p9", end: "p11", construction: false }],
  });

  it("joins two different curves, not two lines", () => {
    expect(bundleBreak(square(), "curvature", ["l1", "l9"])).toMatchObject({ code: "curvatureTwoLines" });
    expect(bundleBreak(square(), "curvature", ["c1", "c1"])).toMatchObject({ code: "curvatureSelf" });
    expect(bundleBreak(square(), "curvature", ["l1", "l1"])).toMatchObject({ code: "curvatureSelf" });
    expect(bundleBreak(square(), "curvature", ["l1"])).toMatchObject({ code: "curvatureNoJoint" });
    expect(bundleBreak(square(), "curvature", ["l1", "l2", "l3"])).toMatchObject({ code: "curvatureNoJoint" });
    expect(bundleBreak(square(), "curvature", ["p1", "l1"])).toMatchObject({ code: "curvatureNoJoint" });
  });

  it("leaves to the solver what the sketch decides (a line against an arc, no shared end point, a circle)", () => {
    expect(bundleBreak(square(arcs()), "curvature", ["l9", "r1"])).toBeNull();
    expect(bundleBreak(square(arcs()), "curvature", ["c1", "r1"])).toBeNull();
    expect(bundleBreak(square(arcs()), "curvature", ["l1", "r1"])).toBeNull();
  });

  it("does not judge a reference that is no element of the sketch (fixed or projected geometry: the engine leaves it out)", () => {
    expect(bundleBreak(square(arcs()), "curvature", ["@edge:e1", "r1"])).toBeNull();
    expect(bundleBreak(square(), "polygon", ["@edge:e1", "l1", "l2", "l3"])).toMatchObject({ code: "polygonChain" });
  });

  it("is not judged for any other kind", () => {
    expect(bundleBreak(square(), "tangent", ["l1", "l1"])).toBeNull();
  });
});

describe("the document check", () => {
  it("accepts a well-formed polygon constraint", () => {
    expect(documentProblems(document(withBundle(polygon(["c1", "l1", "l2", "l3", "l4"]))))).toEqual([]);
  });

  it("names the constraint, its kind and what is wrong, at its place in the document", () => {
    const doc = document(withBundle(polygon(["c1", "l1", "l3", "l2", "l4"])));
    const problems = documentProblems(doc);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^document\.timeline\[0\]\.sketch\.constraints\[0\] \(k1, polygon\): The polygon is no closed chain/);
    expect(bundleProblems(doc)).toEqual(problems);
    expect(documentProblems(document(withBundle(curvature(["l1", "l9"]))))[0]).toContain("(k1, curvature): Curvature joins two lines");
  });

  it("is checked only when the schema holds (a wrong kind is the schema's problem)", () => {
    const doc = document(withBundle({ id: "k1", kind: "polygonal" as "polygon", refs: ["c1", "l1"] }));
    const problems = documentProblems(doc);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((p) => !p.includes("closed chain"))).toBe(true);
  });
});
