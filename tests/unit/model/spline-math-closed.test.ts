// The mathematics of closed splines (model/spline-math.ts): the closed interpolation passes through its points and is smooth at the place where it
// closes, and the evaluation agrees with the one the cut tools and the view use.
import { describe, expect, it } from "vitest";
import { curveGeometry, derivativesAt } from "../../../app/src/model/curve-pieces.ts";
import { closedControlDegree, closedControlKnots, closedKnots, closedMults, evaluateSpline, fitResidual, interpolateClosed, type SplineData, type Vec } from "../../../app/src/model/spline-math.ts";
import { tessellateSpline } from "../../../app/src/viewport/sketch/curves.ts";

const LOOP: Vec[] = [{ x: 0, y: 0 }, { x: 40, y: -6 }, { x: 55, y: 30 }, { x: 20, y: 42 }, { x: -8, y: 25 }];

const closedFit = (points: Vec[]): SplineData => {
  const knots = closedKnots(points);
  return { degree: 3, poles: interpolateClosed(points, knots), knots, mults: closedMults(points.length), periodic: true };
};

/** Direction (unit) and signed curvature on both sides of the seam, read from the first and the last span. */
function atSeam(data: SplineData) {
  const [lo, hi] = [data.knots[0]!, data.knots[data.knots.length - 1]!];
  return [evaluateSpline(data, lo), evaluateSpline(data, hi)].map(([p, d1, d2]) => {
    const speed = Math.hypot(d1!.x, d1!.y);
    return { p: p!, dir: { x: d1!.x / speed, y: d1!.y / speed }, curvature: (d1!.x * d2!.y - d1!.y * d2!.x) / speed ** 3 };
  }) as [{ p: Vec; dir: Vec; curvature: number }, { p: Vec; dir: Vec; curvature: number }];
}

describe("a closed spline through points", () => {
  it.each([3, 4, 5])("passes through each of %i points and back to the first", (n) => {
    const points = LOOP.slice(0, n);
    const data = closedFit(points);
    expect(data.poles).toHaveLength(n);
    expect(fitResidual(data, [...points, points[0]!].map((point, knot) => ({ point, knot })))).toBeLessThan(1e-9);
  });

  it.each([3, 5])("has the same place, direction and curvature on both sides of the seam (%i points)", (n) => {
    const [start, end] = atSeam(closedFit(LOOP.slice(0, n)));
    expect(Math.hypot(start.p.x - end.p.x, start.p.y - end.p.y)).toBeLessThan(1e-9);
    expect(Math.hypot(start.dir.x - end.dir.x, start.dir.y - end.dir.y)).toBeLessThan(1e-9);
    expect(Math.abs(start.curvature)).toBeGreaterThan(1e-3);
    expect(start.curvature).toBeCloseTo(end.curvature, 9);
  });

  it("comes out the same curve whichever point it starts at", () => {
    const a = closedFit(LOOP);
    const b = closedFit([...LOOP.slice(2), ...LOOP.slice(0, 2)]);
    const round = a.knots[5]!;
    const offset = a.knots[2]!;
    for (let i = 0; i < 20; i += 1) {
      const u = (round * i) / 20;
      const [p, q] = [evaluateSpline(a, offset + u, 0)[0]!, evaluateSpline(b, u, 0)[0]!];
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-9);
    }
  });

  it("refuses two points and neighbours on one place, the last and the first included", () => {
    expect(() => interpolateClosed(LOOP.slice(0, 2))).toThrow(RangeError);
    expect(() => closedKnots([...LOOP, LOOP[0]!])).toThrow(RangeError);
  });
});

describe("a closed spline over control points", () => {
  it.each([3, 4, 5])("is smooth at the seam with %i points", (n) => {
    const data: SplineData = { degree: closedControlDegree(n), poles: LOOP.slice(0, n), ...closedControlKnots(n), periodic: true };
    const [start, end] = atSeam(data);
    expect(Math.hypot(start.p.x - end.p.x, start.p.y - end.p.y)).toBeLessThan(1e-9);
    expect(start.curvature).toBeCloseTo(end.curvature, 9);
  });

  it("has at most one degree per point", () => {
    expect([closedControlDegree(3, 5), closedControlDegree(4, 5), closedControlDegree(9, 5), closedControlDegree(9)]).toEqual([3, 4, 5, 3]);
  });
});

describe("one curve for everyone who reads it", () => {
  it("the evaluation, the cut tools and the view draw the same curve, also with a multiple first knot", () => {
    const specs: SplineData[] = [closedFit(LOOP), { degree: 3, poles: LOOP, knots: [0, 1, 3, 4], mults: [2, 1, 2, 2], periodic: true }];
    for (const data of specs) {
      const points = data.poles.map((p, i) => ({ id: `p${i}`, ...p }));
      const geom = curveGeometry({ points, lines: [], circles: [], splines: [{ id: "n1", degree: data.degree, poles: points.map((p) => p.id), knots: data.knots, mults: data.mults, periodic: true }] }, "n1")!;
      const [lo, hi] = [data.knots[0]!, data.knots[data.knots.length - 1]!];
      for (let i = 0; i <= 24; i += 1) {
        const u = lo + ((hi - lo) * i) / 24;
        const mine = evaluateSpline(data, u, 1);
        const [p, d] = derivativesAt(geom, u);
        expect(Math.hypot(mine[0]!.x - p[0], mine[0]!.y - p[1])).toBeLessThan(1e-9);
        // At the seam of the second curve the direction jumps in size (a double knot), and each side may be taken.
        expect(i % 24 === 0 ? 0 : Math.hypot(mine[1]!.x - d[0], mine[1]!.y - d[1])).toBeLessThan(1e-6);
      }
      const drawn = tessellateSpline({ degree: data.degree, poles: data.poles.map((p) => [p.x, p.y] as const), knots: data.knots, mults: data.mults, periodic: true });
      const start = evaluateSpline(data, lo, 0)[0]!;
      expect(Math.hypot(drawn[0]![0] - start.x, drawn[0]![1] - start.y)).toBeLessThan(1e-9);
    }
  });

  it("goes on round and round outside its range", () => {
    const data = closedFit(LOOP);
    const round = data.knots[5]!;
    const [a, b, c] = [7, 7 + round, 7 - round].map((u) => evaluateSpline(data, u, 0)[0]!);
    for (const p of [b!, c!]) expect(Math.hypot(p.x - a!.x, p.y - a!.y)).toBeLessThan(1e-9);
  });
});
