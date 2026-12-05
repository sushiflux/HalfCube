// The curvature comb on the curves that are no lines and circles: arc, ellipse, B-spline and conic curve (model/curvature-comb.ts). The
// numbers are the ones the curves have in closed form: the radius of a circle, a/b^2 at the end of the major axis of an ellipse, the end
// curvature of a cubic Bezier curve, the quarter circle as a rational quadratic.
import { describe, expect, it } from "vitest";
import { arcCurve, circleCurve, conicCurve, curveOfSketch, ellipseCurve, sampleComb, sampleSketchComb, splineCurve } from "../../../app/src/model/curvature-comb.ts";
import { chordKnots, fitMults, interpolateNatural } from "../../../app/src/model/spline-math.ts";
import type { SketchData } from "../../../app/src/document/types.ts";

const O = { x: 0, y: 0 };

describe("an arc", () => {
  it("is a quarter circle of radius 5: length, curvature, direction to the centre, counter-clockwise from the start", () => {
    const curve = arcCurve("r1", O, { x: 5, y: 0 }, { x: 0, y: 5 });
    expect(curve.closed).toBe(false);
    expect(curve.length).toBeCloseTo((Math.PI / 2) * 5, 9);
    const start = curve.sampleAt(0);
    expect(start.point.x).toBeCloseTo(5, 12);
    expect(start.curvature).toBeCloseTo(0.2, 12);
    expect(start.toCentre.x).toBeCloseTo(-1, 12);
    const end = curve.sampleAt(curve.length);
    expect(end.point.x).toBeCloseTo(0, 9);
    expect(end.point.y).toBeCloseTo(5, 9);
  });

  it("takes the long way round when the end lies clockwise of the start", () => {
    expect(arcCurve("r1", O, { x: 0, y: 5 }, { x: 5, y: 0 }).length).toBeCloseTo((3 * Math.PI) / 2 * 5, 9);
  });

  it("has the samples of the same comb rule as a circle with the same radius", () => {
    const arc = sampleComb([arcCurve("r1", O, { x: 5, y: 0 }, { x: -5, y: 0 })], 20);
    const circle = sampleComb([circleCurve("c1", O, 5)], 40);
    // Half of the circle with half of the teeth: the same spacing, the same points.
    expect(arc.spacing).toBeCloseTo(circle.spacing, 9);
    arc.curves[0]!.samples.forEach((s, i) => {
      expect(s.point.x).toBeCloseTo(circle.curves[0]!.samples[i]!.point.x, 6);
      expect(s.point.y).toBeCloseTo(circle.curves[0]!.samples[i]!.point.y, 6);
    });
  });
});

describe("an ellipse", () => {
  const e = ellipseCurve("e1", O, { x: 10, y: 0 }, { x: 0, y: 4 });

  it("is closed and has the length the formula of Ramanujan gives (46.02 mm for 10 and 4)", () => {
    expect(e.closed).toBe(true);
    expect(e.length).toBeCloseTo(Math.PI * (3 * 14 - Math.sqrt(34 * 22)), 1);
  });

  it("starts at the end of the major axis with the curvature a / b^2 towards the centre, and has b / a^2 at the minor axis", () => {
    const start = e.sampleAt(0);
    expect(start.point).toEqual({ x: 10, y: 0 });
    expect(start.curvature).toBeCloseTo(10 / 16, 12);
    expect(start.toCentre.x).toBeCloseTo(-1, 12);
    expect(start.toCentre.y).toBeCloseTo(0, 12);
    const quarter = e.sampleAt(e.length / 4);
    expect(quarter.point.x).toBeCloseTo(0, 6);
    expect(quarter.point.y).toBeCloseTo(4, 6);
    expect(quarter.curvature).toBeCloseTo(4 / 100, 6);
    expect(quarter.toCentre.y).toBeCloseTo(-1, 6);
  });

  it("runs counter-clockwise: a quarter of the way round it is on the minor axis, not the lower one", () => {
    expect(e.sampleAt(e.length / 4).point.y).toBeGreaterThan(0);
  });

  it("with a radius ratio near 1 is the circle: curvature 1 / r everywhere", () => {
    const near = ellipseCurve("e2", O, { x: 5, y: 0 }, { x: 0, y: 4.99999 });
    expect(near.length).toBeCloseTo(2 * Math.PI * 5, 3);
    for (const f of [0, 0.13, 0.5, 0.77]) expect(near.sampleAt(near.length * f).curvature).toBeCloseTo(0.2, 4);
  });

  it("follows the turn of its major axis", () => {
    const turned = ellipseCurve("e3", { x: 1, y: 2 }, { x: 1, y: 12 }, { x: -3, y: 2 });
    expect(turned.length).toBeCloseTo(e.length, 6);
    const start = turned.sampleAt(0);
    expect(start.point).toEqual({ x: 1, y: 12 });
    expect(start.toCentre.x).toBeCloseTo(0, 9);
    expect(start.toCentre.y).toBeCloseTo(-1, 9);
    // A quarter turn counter-clockwise from the major end is on the left.
    expect(turned.sampleAt(turned.length / 4).point.x).toBeCloseTo(-3, 6);
  });

  it("ends a comb with a copy of its first sample, like a circle", () => {
    const result = sampleComb([e], 40);
    const samples = result.curves[0]!.samples;
    expect(samples[samples.length - 1]).toBe(samples[0]);
    expect(samples.length).toBeGreaterThanOrEqual(5);
  });
});

describe("a spline", () => {
  it("is a cubic Bezier curve here: its end curvature is (2/3) |P1 x P2| / |P1|^3 and it bends towards the inside", () => {
    const curve = splineCurve("n1", { degree: 3, poles: [O, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }], knots: [0, 1], mults: [4, 4] });
    const start = curve.sampleAt(0);
    expect(start.curvature).toBeCloseTo((2 / 3) * (100 / 1000), 12);
    // The curve leaves upwards and turns right: the centre of curvature is on the right.
    expect(start.toCentre.x).toBeCloseTo(1, 12);
    expect(start.toCentre.y).toBeCloseTo(0, 12);
    expect(curve.closed).toBe(false);
    expect(curve.sampleAt(curve.length).point.x).toBeCloseTo(10, 6);
  });

  it("through collinear fit points is straight: no curvature, no direction", () => {
    const points = [O, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }];
    const knots = chordKnots(points);
    const curve = splineCurve("n1", { degree: 3, poles: interpolateNatural(points, knots), knots, mults: fitMults(4) });
    expect(curve.length).toBeCloseTo(30, 9);
    for (const f of [0, 0.3, 0.5, 1]) expect(curve.sampleAt(30 * f)).toMatchObject({ curvature: 0, toCentre: { x: 0, y: 0 } });
  });

  it("samples are even by arc length although the parameter runs unevenly (poles far apart at one end)", () => {
    const curve = splineCurve("n1", { degree: 2, poles: [O, { x: 1, y: 0 }, { x: 10, y: 0 }], knots: [0, 1], mults: [3, 3] });
    expect(curve.length).toBeCloseTo(10, 9);
    for (const f of [0.1, 0.25, 0.5, 0.9]) expect(curve.sampleAt(10 * f).point.x).toBeCloseTo(10 * f, 4);
  });

  it("has the natural ends: no bending at the first and the last sample of a fit point spline", () => {
    const points = [O, { x: 20, y: 15 }, { x: 40, y: 0 }, { x: 60, y: 15 }, { x: 80, y: 0 }];
    const knots = chordKnots(points);
    const curve = splineCurve("n1", { degree: 3, poles: interpolateNatural(points, knots), knots, mults: fitMults(5) });
    expect(curve.sampleAt(0).curvature).toBeLessThan(1e-9);
    expect(curve.sampleAt(curve.length).curvature).toBeLessThan(1e-9);
    // It bends in the middle, and the points are where the fit points are.
    expect(curve.sampleAt(curve.length / 2).curvature).toBeGreaterThan(0.01);
    expect(curve.sampleAt(0).point).toEqual(O);
  });

  it("is spaced by one rule with the other curves of a comb", () => {
    const circle = circleCurve("c1", O, 5);
    const spline = splineCurve("n1", { degree: 2, poles: [O, { x: 5, y: 5 }, { x: 10, y: 0 }], knots: [0, 1], mults: [3, 3] });
    const result = sampleComb([circle, spline], 40);
    expect(result.spacing).toBeCloseTo((circle.length + spline.length) / 40, 9);
    expect(result.curves[1]!.samples.length).toBeGreaterThan(2);
  });
});

describe("a conic curve", () => {
  it("with rho = sqrt(2)/2 / (1 + sqrt(2)/2) is the quarter of the unit circle: length pi / 2, curvature 1", () => {
    const rho = Math.SQRT1_2 / (1 + Math.SQRT1_2);
    const curve = conicCurve("o1", { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, rho);
    expect(curve.length).toBeCloseTo(Math.PI / 2, 9);
    for (const f of [0, 0.3, 0.5, 1]) {
      const s = curve.sampleAt(curve.length * f);
      expect(Math.hypot(s.point.x, s.point.y)).toBeCloseTo(1, 9);
      expect(s.curvature).toBeCloseTo(1, 7);
      expect(s.toCentre.x).toBeCloseTo(-s.point.x, 7);
      expect(s.toCentre.y).toBeCloseTo(-s.point.y, 7);
    }
  });

  it("with rho 0.5 is a parabola: the curve passes through the middle between chord middle and apex", () => {
    const curve = conicCurve("o1", O, { x: 5, y: 10 }, { x: 10, y: 0 }, 0.5);
    // The chord middle is (5, 0), the apex (5, 10): the curve is at (5, 5) at the parameter 0.5.
    const nearTop = Array.from({ length: 101 }, (_, i) => curve.sampleAt((curve.length * i) / 100)).reduce((best, s) => (s.point.y > best.point.y ? s : best));
    expect(nearTop.point.y).toBeCloseTo(5, 2);
    expect(nearTop.point.x).toBeCloseTo(5, 1);
  });

  it("a larger rho comes closer to the apex", () => {
    const top = (rho: number) => {
      const c = conicCurve("o1", O, { x: 5, y: 10 }, { x: 10, y: 0 }, rho);
      return Math.max(...Array.from({ length: 101 }, (_, i) => c.sampleAt((c.length * i) / 100).point.y));
    };
    expect(top(0.2)).toBeLessThan(top(0.5));
    expect(top(0.5)).toBeLessThan(top(0.8));
  });
});

describe("curves of a sketch", () => {
  const sketch = (): SketchData => ({
    points: [
      { id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 0, y: 4 },
      { id: "p4", x: 20, y: 0 }, { id: "p5", x: 25, y: 10 }, { id: "p6", x: 30, y: 0 },
      { id: "p7", x: 40, y: 0 }, { id: "p8", x: 45, y: 10 }, { id: "p9", x: 50, y: 0 },
      { id: "p10", x: 60, y: 0 }, { id: "p11", x: 60, y: 5 }, { id: "p12", x: 55, y: 0 },
    ],
    lines: [],
    circles: [],
    ellipses: [{ id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }],
    splines: [{ id: "n1", degree: 2, poles: ["p4", "p5", "p6"], knots: [0, 1], mults: [3, 3], construction: false }],
    conics: [{ id: "o1", start: "p7", apex: "p8", end: "p9", rho: { value: 0.5 }, construction: false }],
    arcs: [{ id: "r1", center: "p10", start: "p11", end: "p12", construction: false }],
    constraints: [],
  });

  it("has a comb curve for every kind, in the order asked", () => {
    const result = sampleSketchComb(sketch(), [{ id: "e1", type: "ellipse" }, { id: "n1", type: "spline" }, { id: "o1", type: "conic" }, { id: "r1", type: "arc" }], 40);
    expect(result.missing).toEqual([]);
    expect(result.curves.map((c) => [c.curve, c.closed])).toEqual([["e1", true], ["n1", false], ["o1", false], ["r1", false]]);
    expect(result.totalLength).toBeCloseTo(result.curves.reduce((sum, c) => sum + c.length, 0), 12);
  });

  it("names a curve the sketch does not have, one with a missing point, a closed spline and a kind without a comb in missing", () => {
    const s = sketch();
    s.splines = [...s.splines!, { id: "n2", degree: 2, poles: ["p4", "p5", "p6"], knots: [0, 1], mults: [3, 3], periodic: true, construction: false }, { id: "n3", degree: 2, poles: ["p4", "p5", "gone"], knots: [0, 1], mults: [3, 3], construction: false }];
    const result = sampleSketchComb(s, [{ id: "n2", type: "spline" }, { id: "n3", type: "spline" }, { id: "x9", type: "ellipse" }, { id: "t1", type: "text" as never }, { id: "e1", type: "ellipse" }], 20);
    expect(result.missing).toEqual(["n2", "n3", "x9", "t1"]);
    expect(result.curves.map((c) => c.curve)).toEqual(["e1"]);
  });

  it("curveOfSketch answers undefined for a line the sketch does not have, as before", () => {
    expect(curveOfSketch(sketch(), { id: "l9", type: "line" })).toBeUndefined();
  });
});
