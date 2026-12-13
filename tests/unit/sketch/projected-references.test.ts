// Projected arcs, ellipses, elliptical arcs and splines as references of constraints and dimensions: which ones the engine takes as fixed
// curves of its solver (model/projected-references.ts mirrors engine/src/model/document.cpp, FixedCurves), and that the constraint and
// dimension tools offer exactly those (a tangent line to a projected arc, a concentric circle, a point on a projected ellipse or spline, a
// tangent at the end of a projected spline, the radius of a projected arc as a reference dimension).
import { describe, expect, it } from "vitest";
import { geometryOf } from "../../../app/src/document/dimension-label.ts";
import type { ProjectedGeometry } from "../../../app/src/engine/generated/protocol.ts";
import type { SketchView } from "../../../app/src/model/index.ts";
import { isProjectedReferenceCurve, projectedReferenceKind, withProjectedEnds } from "../../../app/src/model/projected-references.ts";
import { shareEndPoint } from "../../../app/src/model/sketch-joints.ts";
import { judgePick, makeConstraint, refOfHit, refOfId, type Ref } from "../../../app/src/screens/sketch/constraint-tool.ts";
import { measureDimension } from "../../../app/src/screens/sketch/measure.ts";
import { rectangleView } from "../viewport/sketch-fixtures.ts";

// The projected geometry of the engine test (engine/tests/unit/sketch_projected_curves_test.cpp): an arc, an ellipse, an elliptical arc,
// a cubic spline, and next to them a rational spline and an ellipse whose radii nearly meet (both kept out of the solver).
const projected: ProjectedGeometry = {
  points: [
    { id: "@center:A", x: 0, y: 0 },
    { id: "@center:E", x: 40, y: 0 },
    { id: "@center:F", x: 0, y: -40 },
    { id: "@center:R", x: 80, y: 0 },
    { id: "@vertex:a1", x: 10, y: 0 },
    { id: "@vertex:a2", x: 0, y: 10 },
    { id: "@vertex:f1", x: 3, y: -40 },
    { id: "@vertex:f2", x: 0, y: -34 },
    { id: "@vertex:n1", x: 40, y: -40 },
    { id: "@vertex:n2", x: 60, y: -40 },
  ],
  lines: [],
  circles: [],
  arcs: [{ id: "@edge:A", center: "@center:A", start: "@vertex:a1", end: "@vertex:a2", radius: 10 }],
  ellipses: [
    { id: "@edge:E", center: "@center:E", majorAxis: { x: 1, y: 0 }, majorRadius: 8, minorRadius: 4 },
    { id: "@edge:R", center: "@center:R", majorAxis: { x: 1, y: 0 }, majorRadius: 8, minorRadius: 8 - 1e-7 },
  ],
  ellipseArcs: [{ id: "@edge:F", center: "@center:F", start: "@vertex:f1", end: "@vertex:f2", majorAxis: { x: 0, y: 1 }, majorRadius: 6, minorRadius: 3 }],
  splines: [
    {
      id: "@edge:N",
      degree: 3,
      poles: [{ x: 40, y: -40 }, { x: 45, y: -30 }, { x: 55, y: -30 }, { x: 60, y: -40 }],
      knots: [0, 1],
      mults: [4, 4],
      start: "@vertex:n1",
      end: "@vertex:n2",
    },
    {
      id: "@edge:W",
      degree: 3,
      poles: [{ x: 40, y: -40 }, { x: 45, y: -30 }, { x: 55, y: -30 }, { x: 60, y: -40 }],
      weights: [1, 2, 2, 1],
      knots: [0, 1],
      mults: [4, 4],
      start: "@vertex:n1",
      end: "@vertex:n2",
    },
  ],
};

/** The rectangle view (lines l1 ... l4 between p1 ... p4) on a face with the projected geometry above, plus a circle c1 around p5. */
function faceView(): SketchView {
  const base = rectangleView({ withDimensions: false });
  return {
    ...base,
    points: [...base.points, { id: "p5", x: 3, y: 2, state: "under" }],
    circles: [{ id: "c1", center: "p5", radius: 4, construction: false, state: "under" }],
    projected,
  };
}

describe("which projected curves are references", () => {
  it("points, arcs, ellipses, elliptical arcs and splines the solver takes; not a rational spline or an ellipse that is nearly a circle", () => {
    expect(projectedReferenceKind(projected, "@vertex:a1")).toBe("point");
    expect(projectedReferenceKind(projected, "@edge:A")).toBe("arc");
    expect(projectedReferenceKind(projected, "@edge:E")).toBe("ellipse");
    expect(projectedReferenceKind(projected, "@edge:F")).toBe("ellipseArc");
    expect(projectedReferenceKind(projected, "@edge:N")).toBe("spline");
    expect(projectedReferenceKind(projected, "@edge:W")).toBeNull();
    expect(projectedReferenceKind(projected, "@edge:R")).toBeNull();
    expect(projectedReferenceKind(projected, "@edge:gone")).toBeNull();
    expect(projectedReferenceKind(null, "@edge:A")).toBeNull();
    expect(isProjectedReferenceCurve(projected, "@edge:A")).toBe(true);
    expect(isProjectedReferenceCurve(projected, "@vertex:a1")).toBe(false);
  });

  it("a spline of degree 7 or with a multiplicity that does not fit its poles stays out", () => {
    const spline = projected.splines![0]!;
    const g = (over: object): ProjectedGeometry => ({ ...projected, splines: [{ ...spline, ...over }] });
    expect(projectedReferenceKind(g({ degree: 7, mults: [8, 8], poles: Array(8).fill({ x: 0, y: 0 }) }), "@edge:N")).toBeNull();
    expect(projectedReferenceKind(g({ mults: [4, 3] }), "@edge:N")).toBeNull();
    expect(projectedReferenceKind(g({ weights: [1, 1, 1, 1] }), "@edge:N")).toBe("spline");
  });
});

describe("the constraint and dimension tools take projected curves", () => {
  const view = faceView();
  const hit = (kind: "arc" | "ellipse" | "ellipseArc" | "spline", id: string) => ({ kind, id, u: 0, v: 0 }) as const;
  const line: Ref = { id: "l3", kind: "line" };

  it("a hit on a projected arc, ellipse, elliptical arc or spline is a reference; a rational spline is none", () => {
    expect(refOfHit(hit("arc", "@edge:A"), view)).toEqual({ id: "@edge:A", kind: "arc" });
    expect(refOfHit(hit("ellipse", "@edge:E"), view)).toEqual({ id: "@edge:E", kind: "ellipse" });
    expect(refOfHit(hit("ellipseArc", "@edge:F"), view)).toEqual({ id: "@edge:F", kind: "ellipseArc" });
    expect(refOfHit(hit("spline", "@edge:N"), view)).toEqual({ id: "@edge:N", kind: "spline" });
    expect(refOfHit(hit("spline", "@edge:W"), view)).toBeNull();
    expect(refOfHit(hit("ellipse", "@edge:R"), view)).toBeNull();
    // Without the view only a projected arc is known to be one.
    expect(refOfHit(hit("arc", "@edge:A"))).toEqual({ id: "@edge:A", kind: "arc" });
    expect(refOfHit(hit("spline", "@edge:N"))).toBeNull();
    expect(refOfId("@edge:A", view)).toEqual({ id: "@edge:A", kind: "arc" });
    expect(refOfId("@edge:N", view)).toEqual({ id: "@edge:N", kind: "spline" });
    expect(refOfId("@edge:W", view)).toBeNull();
  });

  it("tangent line to a projected arc, concentric and equal circle, point on a projected ellipse and spline", () => {
    const arc: Ref = { id: "@edge:A", kind: "arc" };
    const circle: Ref = { id: "c1", kind: "circle" };
    expect(makeConstraint("tangent", [line, arc], view)).toEqual({ kind: "tangent", refs: ["l3", "@edge:A"] });
    expect(makeConstraint("concentric", [circle, arc], view)).toEqual({ kind: "concentric", refs: ["c1", "@edge:A"] });
    expect(makeConstraint("equal", [circle, arc], view)).toEqual({ kind: "equal", refs: ["c1", "@edge:A"] });
    expect(makeConstraint("pointOnCurve", [{ id: "p5", kind: "point" }, { id: "@edge:E", kind: "ellipse" }], view)).toEqual({ kind: "pointOnCurve", refs: ["p5", "@edge:E"] });
    expect(makeConstraint("coincident", [{ id: "p5", kind: "point" }, { id: "@edge:N", kind: "spline" }], view)).toEqual({ kind: "pointOnCurve", refs: ["p5", "@edge:N"] });
    expect(makeConstraint("tangent", [line, { id: "@edge:E", kind: "ellipse" }], view)).toEqual({ kind: "tangent", refs: ["l3", "@edge:E"] });
    // Projected geometry alone says nothing about the sketch.
    expect(judgePick("concentric", [arc], { id: "@edge:E", kind: "ellipse" }, view)).toBe("fixedConstraint");
  });

  it("a tangent at the end of a projected spline needs the joint, as between two own curves", () => {
    const spline: Ref = { id: "@edge:N", kind: "spline" };
    expect(judgePick("tangent", [line], spline, view)).toBe("tangentNoJoint");
    const joined: SketchView = { ...view, constraints: [...view.constraints, { id: "k9", kind: "coincident", refs: ["p3", "@vertex:n1"], state: "ok" }] };
    expect(shareEndPoint(withProjectedEnds(joined, joined.projected), "l3", "@edge:N")).toBe(true);
    expect(judgePick("tangent", [line], spline, joined)).toBe(true);
  });

  it("the radius, diameter and arc length of a projected arc and the radii of a projected ellipse are measured", () => {
    expect(measureDimension(view, "radius", ["@edge:A"])).toBeCloseTo(10, 12);
    expect(measureDimension(view, "diameter", ["@edge:A"])).toBeCloseTo(20, 12);
    expect(measureDimension(view, "arcLength", ["@edge:A"])).toBeCloseTo(5 * Math.PI, 12);
    expect(measureDimension(view, "majorRadius", ["@edge:E"])).toBeCloseTo(8, 12);
    expect(measureDimension(view, "minorRadius", ["@edge:F"])).toBeCloseTo(3, 12);
    expect(geometryOf({ ...view, projected }).arc?.("@edge:A")).toMatchObject({ c: [0, 0], r: 10 });
  });
});
