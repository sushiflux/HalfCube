// Curvature comb of sketch curves, checked against the numbers the engine's own tests expect for the same shapes
// (engine/tests/unit/analysis_test.cpp, "analysis.edgeComb"): a circle of radius 5 with 40 teeth, and a line of 20 mm next to a
// circle of radius 2 with 33 teeth.
import { describe, expect, it } from "vitest";
import {
  MIN_CLOSED_INTERVALS,
  MIN_OPEN_INTERVALS,
  circleCurve,
  combTooth,
  curveOfSketch,
  intervalsFor,
  lineCurve,
  sampleComb,
  sampleSketchComb,
} from "../../../app/src/model/curvature-comb.ts";
import { drawnCurvesOf } from "../../../app/src/document/analysis-targets.ts";
import type { SketchData } from "../../../app/src/document/types.ts";

const sketch = (): SketchData => ({
  points: [
    { id: "p1", x: 0, y: 0 },
    { id: "p2", x: 20, y: 0 },
    { id: "pc", x: 10, y: 10 },
  ],
  lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
  circles: [{ id: "c1", center: "pc", radius: 2, construction: false }],
  constraints: [],
});

describe("a circle (engine test: radius 5, 40 teeth)", () => {
  const origin = { x: 0, y: 0 };
  const result = sampleComb([circleCurve("c1", origin, 5)], 40);
  const samples = result.curves[0]!.samples;

  it("has the engine's length, spacing and 41 samples that start and end at the same point", () => {
    expect(result.totalLength).toBeCloseTo(2 * Math.PI * 5, 9);
    expect(result.spacing).toBeCloseTo((2 * Math.PI * 5) / 40, 9);
    expect(result.curves[0]).toMatchObject({ curve: "c1", closed: true });
    expect(samples).toHaveLength(41);
    expect(samples[40]).toBe(samples[0]);
  });

  it("has constant curvature 0.2 and a unit direction to the centre at every sample", () => {
    samples.forEach((s) => {
      expect(s.curvature).toBeCloseTo(0.2, 12);
      expect(s.toCentre.x).toBeCloseTo(-s.point.x / 5, 12);
      expect(s.toCentre.y).toBeCloseTo(-s.point.y / 5, 12);
      expect(Math.hypot(s.toCentre.x, s.toCentre.y)).toBeCloseTo(1, 12);
      expect(Math.hypot(s.point.x, s.point.y)).toBeCloseTo(5, 12);
    });
  });

  it("is spaced evenly by arc length: neighbours are one chord of an even angular step apart", () => {
    const chords = samples.slice(1).map((s, i) => Math.hypot(s.point.x - samples[i]!.point.x, s.point.y - samples[i]!.point.y));
    expect(chords).toHaveLength(40);
    for (const chord of chords) expect(chord).toBeCloseTo(2 * 5 * Math.sin(Math.PI / 40), 9);
  });

  it("starts on the +u axis and runs counter-clockwise, like the circle edge of the engine", () => {
    expect(samples[0]!.point.x).toBeCloseTo(5, 12);
    expect(samples[0]!.point.y).toBeCloseTo(0, 12);
    expect(samples[10]!.point.x).toBeCloseTo(0, 9);
    expect(samples[10]!.point.y).toBeCloseTo(5, 9);
  });

  it("agrees with the engine for a circle that is not at the origin", () => {
    const moved = sampleComb([circleCurve("c1", { x: 10, y: -3 }, 5)], 40).curves[0]!.samples;
    expect(moved[0]!.point).toEqual({ x: 15, y: -3 });
    expect(moved[7]!.toCentre.x).toBeCloseTo((10 - moved[7]!.point.x) / 5, 12);
  });
});

describe("a line next to a circle (engine test: 20 mm line, radius 2, 33 teeth)", () => {
  const result = sampleSketchComb(sketch(), drawnCurvesOf(sketch()), 33);
  const total = 20 + 2 * Math.PI * 2;
  const [line, circle] = result.curves;

  it("uses one spacing for both and the engine's sample counts", () => {
    expect(result.totalLength).toBeCloseTo(total, 9);
    expect(result.spacing).toBeCloseTo(total / 33, 9);
    expect(line!.samples).toHaveLength(20 + 1); // round(20 / 0.987) = 20 intervals
    expect(circle!.samples).toHaveLength(13 + 1); // round(12.57 / 0.987) = 13 intervals
    expect(line).toMatchObject({ curve: "l1", closed: false });
    expect(circle).toMatchObject({ curve: "c1", closed: true });
    expect(result.missing).toEqual([]);
  });

  it("the line has no curvature and no direction, one sample per millimetre", () => {
    line!.samples.forEach((s, i) => {
      expect(s.curvature).toBe(0);
      expect(s.toCentre).toEqual({ x: 0, y: 0 });
      expect(s.point.x).toBeCloseTo(i, 9);
      expect(s.point.y).toBeCloseTo(0, 9);
    });
  });

  it("the circle has curvature 0.5", () => {
    circle!.samples.forEach((s) => expect(s.curvature).toBeCloseTo(0.5, 12));
  });
});

describe("the spacing rule", () => {
  it("gives an open curve at least 1 interval and a closed one at least 4", () => {
    expect(MIN_OPEN_INTERVALS).toBe(1);
    expect(MIN_CLOSED_INTERVALS).toBe(4);
    // A tiny circle next to a long line gets a spacing far above its circumference: still 4 intervals, 5 samples.
    const r = sampleComb([lineCurve("l", { x: 0, y: 0 }, { x: 1000, y: 0 }), circleCurve("c", { x: 0, y: 5 }, 0.5)], 10);
    expect(r.curves[0]!.samples).toHaveLength(10 + 1);
    expect(r.curves[1]!.samples).toHaveLength(4 + 1);
    // A short line under a long spacing: one interval, two samples.
    const s = sampleComb([lineCurve("l", { x: 0, y: 0 }, { x: 1, y: 0 }), lineCurve("m", { x: 0, y: 0 }, { x: 1000, y: 0 })], 10);
    expect(s.curves[0]!.samples).toHaveLength(2);
  });

  it("does not depend on the curvature: a tight and a wide circle of the same length get the same count", () => {
    expect(intervalsFor(30, true, 1)).toBe(30);
    expect(intervalsFor(30, false, 1)).toBe(30);
    expect(intervalsFor(30, true, 0)).toBe(4);
    expect(intervalsFor(30, false, 0)).toBe(1);
    expect(intervalsFor(0.4, false, 1)).toBe(1);
    expect(intervalsFor(2.5, false, 1)).toBe(3); // round half up, like std::round for positive numbers
  });

  it("copes with no curves, no teeth and zero-length curves", () => {
    expect(sampleComb([], 10)).toEqual({ spacing: 0, totalLength: 0, curves: [], missing: [] });
    const noTeeth = sampleComb([lineCurve("l", { x: 0, y: 0 }, { x: 4, y: 0 })], 0);
    expect(noTeeth.spacing).toBe(0);
    expect(noTeeth.curves[0]!.samples).toHaveLength(2);
    const dot = sampleComb([lineCurve("l", { x: 1, y: 1 }, { x: 1, y: 1 }), circleCurve("c", { x: 0, y: 0 }, 0)], 5);
    expect(dot.curves[0]!.samples.map((s) => s.point)).toEqual([{ x: 1, y: 1 }, { x: 1, y: 1 }]);
    expect(dot.curves[1]!.samples).toHaveLength(5);
    expect(dot.curves[1]!.samples.every((s) => s.curvature === 0 && s.toCentre.x === 0)).toBe(true);
  });
});

describe("taking curves from a sketch", () => {
  it("builds lines and circles from their points and says which curves it could not find", () => {
    expect(curveOfSketch(sketch(), { id: "l1", type: "line" })).toMatchObject({ id: "l1", closed: false, length: 20 });
    expect(curveOfSketch(sketch(), { id: "c1", type: "circle" })).toMatchObject({ id: "c1", closed: true });
    expect(curveOfSketch(sketch(), { id: "l9", type: "line" })).toBeUndefined();
    const broken = { ...sketch(), points: sketch().points.filter((p) => p.id !== "p2") };
    expect(curveOfSketch(broken, { id: "l1", type: "line" })).toBeUndefined();
    const r = sampleSketchComb(broken, [{ id: "l1", type: "line" }, { id: "c1", type: "circle" }, { id: "zz", type: "circle" }], 10);
    expect(r.missing).toEqual(["l1", "zz"]);
    expect(r.curves.map((c) => c.curve)).toEqual(["c1"]);
    // The spacing is worked out over the curves that are there.
    expect(r.spacing).toBeCloseTo((2 * Math.PI * 2) / 10, 9);
  });
});

describe("the teeth", () => {
  const sample = { point: { x: 5, y: 0 }, toCentre: { x: -1, y: 0 }, curvature: 0.2 };

  it("point away from the centre on the outside and towards it on the inside, as long as curvature times scale", () => {
    const out = combTooth(sample, 20, "outside");
    expect(out.base).toEqual({ x: 5, y: 0 });
    expect(out.tip.x).toBeCloseTo(9, 12);
    expect(out.tip.y).toBeCloseTo(0, 12);
    const inside = combTooth(sample, 20, "inside");
    expect(inside.tip.x).toBeCloseTo(1, 12);
  });

  it("have length 0 where the curve is straight", () => {
    const flat = { point: { x: 3, y: 4 }, toCentre: { x: 0, y: 0 }, curvature: 0 };
    expect(combTooth(flat, 100, "outside").tip).toEqual({ x: 3, y: 4 });
  });
});
