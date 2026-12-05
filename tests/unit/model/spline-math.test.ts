// The spline mathematics (model/spline-math.ts): the natural interpolation against the start poles of the solver,
// the knots, the evaluation with derivatives, the free ends and the refusals.
import { describe, expect, it } from "vitest";
import { chordKnots, controlKnots, evaluateSpline, expandKnots, fitMults, fitResidual, interpolateNatural, type SplineData, type Vec } from "../../../app/src/model/spline-math.ts";

const P = (x: number, y: number): Vec => ({ x, y });

/** The five fit points of the reference case. */
const SPIKE = [P(0, 0), P(20, 15), P(40, 0), P(60, 15), P(80, 0)];
/** Its start poles with natural ends, to four decimals. */
const SPIKE_POLES = [P(0, 0), P(6.6667, 8.5714), P(20, 25.7143), P(40, -12.8571), P(60, 25.7143), P(73.3333, 8.5714), P(80, 0)];

const fitSpline = (points: readonly Vec[], poles: readonly Vec[], knots = chordKnots(points)): SplineData => ({ degree: 3, poles, knots, mults: fitMults(points.length) });

describe("knots", () => {
  it("are the running chord lengths in mm", () => {
    expect(chordKnots(SPIKE)).toEqual([0, 25, 50, 75, 100]);
  });

  it("refuse two equal neighbours and name them", () => {
    expect(() => chordKnots([P(0, 0), P(0, 0), P(5, 5)])).toThrow(/Fit points 1 and 2/);
  });

  it("have the multiplicities 4, 1 ... 1, 4 for a fit point spline", () => {
    expect(fitMults(5)).toEqual([4, 1, 1, 1, 4]);
    expect(fitMults(2)).toEqual([4, 4]);
    expect(expandKnots([0, 25, 50, 75, 100], fitMults(5))).toHaveLength(11);
  });

  it("of a control point spline are uniform and clamped: degree 3 with 6 poles is 0 ... 3, 4 1 1 4", () => {
    expect(controlKnots(6, 3)).toEqual({ knots: [0, 1, 2, 3], mults: [4, 1, 1, 4] });
    // As many poles as degree + 1 is one Bezier piece.
    expect(controlKnots(4, 3)).toEqual({ knots: [0, 1], mults: [4, 4] });
    expect(controlKnots(3, 2)).toEqual({ knots: [0, 1], mults: [3, 3] });
  });

  it("of a control point spline refuse too few poles", () => {
    expect(() => controlKnots(3, 3)).toThrow(/at least 4 poles/);
  });
});

describe("the natural interpolation", () => {
  it("gives the start poles of the solver", () => {
    const poles = interpolateNatural(SPIKE);
    expect(poles).toHaveLength(7);
    poles.forEach((p, i) => {
      expect(p.x).toBeCloseTo(SPIKE_POLES[i]!.x, 3);
      expect(p.y).toBeCloseTo(SPIKE_POLES[i]!.y, 3);
    });
  });

  it("makes the spline pass through every fit point at its knot", () => {
    const poles = interpolateNatural(SPIKE);
    const spline = fitSpline(SPIKE, poles);
    expect(fitResidual(spline, SPIKE.map((point, knot) => ({ point, knot })))).toBeLessThan(1e-9);
  });

  it("has no bending at either end (second derivative zero)", () => {
    const spline = fitSpline(SPIKE, interpolateNatural(SPIKE));
    const [start, end] = [evaluateSpline(spline, 0, 2), evaluateSpline(spline, 100, 2)];
    expect(Math.hypot(start[2]!.x, start[2]!.y)).toBeLessThan(1e-9);
    expect(Math.hypot(end[2]!.x, end[2]!.y)).toBeLessThan(1e-9);
  });

  it("is C2 over the inner knots: the second derivative has no jump", () => {
    const spline = fitSpline(SPIKE, interpolateNatural(SPIKE));
    for (const knot of [25, 50, 75]) {
      const before = evaluateSpline(spline, knot - 1e-7, 2)[2]!;
      const after = evaluateSpline(spline, knot + 1e-7, 2)[2]!;
      expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1e-4);
    }
  });

  it("keeps the first and last pole on the first and last fit point", () => {
    const poles = interpolateNatural(SPIKE);
    expect(poles[0]).toEqual(SPIKE[0]);
    expect(poles[6]!.x).toBeCloseTo(80, 12);
    expect(poles[6]!.y).toBeCloseTo(0, 12);
  });

  it("makes two points a straight line with the poles a third apart", () => {
    const poles = interpolateNatural([P(0, 0), P(30, 0)]);
    expect(poles.map((p) => p.x)).toEqual([0, 10, 20, 30].map((x) => expect.closeTo(x, 9)));
    poles.forEach((p) => expect(p.y).toBeCloseTo(0, 12));
  });

  it("follows knots that are not the chord lengths", () => {
    const knots = [0, 1, 2, 3, 4];
    const spline = fitSpline(SPIKE, interpolateNatural(SPIKE, knots), knots);
    expect(fitResidual(spline, SPIKE.map((point, knot) => ({ point, knot })))).toBeLessThan(1e-9);
  });

  it("works for many points (the band stays a band)", () => {
    const points = Array.from({ length: 400 }, (_, i) => P(i * 3, Math.sin(i / 7) * 20));
    const poles = interpolateNatural(points);
    expect(poles).toHaveLength(402);
    expect(fitResidual(fitSpline(points, poles), points.map((point, knot) => ({ point, knot })))).toBeLessThan(1e-7);
  });

  it("holds the pole next to a free end where it is, and leaves the natural condition only at the other end", () => {
    const held = P(5, 3);
    const poles = interpolateNatural(SPIKE, undefined, { start: held });
    expect(poles[1]).toEqual(held);
    const spline = fitSpline(SPIKE, poles);
    expect(fitResidual(spline, SPIKE.map((point, knot) => ({ point, knot })))).toBeLessThan(1e-9);
    // The start is no longer natural, the end still is.
    expect(Math.hypot(...Object.values(evaluateSpline(spline, 0, 2)[2]!))).toBeGreaterThan(1e-3);
    expect(Math.hypot(...Object.values(evaluateSpline(spline, 100, 2)[2]!))).toBeLessThan(1e-9);
  });

  it("holds both neighbours when both ends are free", () => {
    const poles = interpolateNatural(SPIKE, undefined, { start: P(5, 3), end: P(75, 3) });
    expect(poles[1]).toEqual(P(5, 3));
    expect(poles[5]).toEqual(P(75, 3));
  });

  it("refuses fewer than two points, a wrong number of knots and knots that do not increase", () => {
    expect(() => interpolateNatural([P(0, 0)])).toThrow(/at least two/);
    expect(() => interpolateNatural(SPIKE, [0, 1, 2])).toThrow(/5 knots/);
    expect(() => interpolateNatural(SPIKE, [0, 1, 1, 2, 3])).toThrow(/increase strictly/);
  });
});

describe("evaluating a spline", () => {
  it("finds the end points of a clamped spline and its tangent there", () => {
    // A cubic Bezier piece.
    const bezier: SplineData = { degree: 3, poles: [P(0, 0), P(0, 10), P(10, 10), P(10, 0)], knots: [0, 1], mults: [4, 4] };
    const [a, da] = evaluateSpline(bezier, 0, 1);
    expect(a).toEqual(P(0, 0));
    expect(da).toEqual(P(0, 30));
    const [b] = evaluateSpline(bezier, 1, 0);
    expect(b!.x).toBeCloseTo(10, 12);
    expect(b!.y).toBeCloseTo(0, 12);
    const [m] = evaluateSpline(bezier, 0.5, 0);
    expect(m!.x).toBeCloseTo(5, 12);
    expect(m!.y).toBeCloseTo(7.5, 12);
  });

  it("takes a parameter outside the range at the nearest end", () => {
    const line: SplineData = { degree: 2, poles: [P(0, 0), P(5, 0), P(10, 0)], knots: [0, 1], mults: [3, 3] };
    expect(evaluateSpline(line, -5, 0)[0]).toEqual(P(0, 0));
    expect(evaluateSpline(line, 9, 0)[0]).toEqual(P(10, 0));
  });

  it("evaluates a rational quadratic: weights 1, 1 / 3 ... on a quarter circle", () => {
    // The quarter of the unit circle: poles (1,0) (1,1) (0,1), weights 1, sqrt(2)/2, 1.
    const quarter: SplineData = { degree: 2, poles: [P(1, 0), P(1, 1), P(0, 1)], knots: [0, 1], mults: [3, 3], weights: [1, Math.SQRT1_2, 1] };
    for (const u of [0, 0.2, 0.5, 0.8, 1]) {
      const [c, d1, d2] = evaluateSpline(quarter, u, 2);
      expect(Math.hypot(c!.x, c!.y)).toBeCloseTo(1, 12);
      // Curvature of the unit circle is 1.
      const k = Math.abs(d1!.x * d2!.y - d1!.y * d2!.x) / Math.hypot(d1!.x, d1!.y) ** 3;
      expect(k).toBeCloseTo(1, 9);
    }
  });
});
