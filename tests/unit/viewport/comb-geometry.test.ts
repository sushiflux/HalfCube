// The lines of a curvature comb from samples: the tooth of a sample, the envelope through the tips, a closed curve, and a sketch comb put on
// its plane. Also that the tooth length follows the curvature while the samples are spread evenly (never denser where it bends).
import { describe, expect, it } from "vitest";
import { combSegments, planarRuns, toothReach, type CombRun } from "../../../app/src/viewport/comb-geometry.ts";
import { originPlaneFrame } from "../../../app/src/viewport/geometry.ts";
import { circleCurve, lineCurve, sampleComb } from "../../../app/src/model/curvature-comb.ts";

const run = (points: number[], directions: number[], curvature: number[]): CombRun => ({ points, directions, curvature, start: 0, count: curvature.length });

describe("the tooth of a sample", () => {
  it("is curvature times the length scale, away from the centre on the outside and towards it on the inside", () => {
    expect(toothReach(0.1, 20, "outside")).toBe(-2);
    expect(toothReach(0.1, 20, "inside")).toBe(2);
    expect(toothReach(0, 20, "outside")).toBeCloseTo(0, 12);
  });

  it("goes from the point along the direction to the centre, and straight samples have no tooth", () => {
    // Three samples of a curve along x: straight, bending (centre above, +y), straight.
    const seg = combSegments([run([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 0, 0, 0, 1, 0, 0, 0, 0], [0, 0.5, 0])], 4, "outside", false);
    expect([...seg.teeth]).toEqual([1, 0, 0, 1, -2, 0]);
    expect(seg.envelope).toBeNull();
    const inside = combSegments([run([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 0, 0, 0, 1, 0, 0, 0, 0], [0, 0.5, 0])], 4, "inside", false);
    expect([...inside.teeth]).toEqual([1, 0, 0, 1, 2, 0]);
  });
});

describe("the envelope", () => {
  it("is the line through the tips in order, one segment fewer than samples, and follows the curve where it is straight", () => {
    const seg = combSegments([run([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 0, 0, 0, 1, 0, 0, 0, 0], [0, 0.5, 0])], 4, "outside", true);
    expect([...seg.envelope!]).toEqual([0, 0, 0, 1, -2, 0, 1, -2, 0, 2, 0, 0]);
  });

  it("does not join two curves, and a closed curve ends where it started", () => {
    const two: CombRun[] = [
      { points: [0, 0, 0, 1, 0, 0, 5, 5, 5, 6, 5, 5], directions: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], curvature: [1, 1, 1, 1], start: 0, count: 2 },
      { points: [0, 0, 0, 1, 0, 0, 5, 5, 5, 6, 5, 5], directions: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], curvature: [1, 1, 1, 1], start: 2, count: 2 },
    ];
    expect(combSegments(two, 1, "inside", true).envelope!.length / 6).toBe(2);
    const circle = sampleComb([circleCurve("c1", { x: 0, y: 0 }, 10)], 8);
    const runs = planarRuns([{ samples: circle.curves[0]!.samples }], originPlaneFrame("xy"));
    const seg = combSegments(runs, 20, "outside", true);
    const e = seg.envelope!;
    // The last tip is the first one again.
    expect([...e.slice(e.length - 3)].map((v) => +v.toFixed(5))).toEqual([...e.slice(0, 3)].map((v) => +v.toFixed(5)));
  });
});

describe("a comb on a sketch curve put on its plane", () => {
  it("lies in the plane of the sketch (the XZ plane: u along x, v along z) with the tooth pointing out of the circle", () => {
    const circle = sampleComb([circleCurve("c1", { x: 0, y: 0 }, 10)], 4);
    const runs = planarRuns([{ samples: circle.curves[0]!.samples }], originPlaneFrame("xz"));
    const seg = combSegments(runs, 20, "outside", false);
    // Four teeth of length 0.1 * 20 = 2 mm, all in y = 0, each on the outside of the circle of radius 10.
    expect(seg.teeth.length / 6).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < seg.teeth.length; i += 6) {
      const t = seg.teeth;
      expect(t[i + 1]).toBeCloseTo(0, 9);
      expect(t[i + 4]).toBeCloseTo(0, 9);
      expect(Math.hypot(t[i]!, t[i + 2]!)).toBeCloseTo(10, 6);
      expect(Math.hypot(t[i + 3]!, t[i + 5]!)).toBeCloseTo(12, 6);
    }
  });

  it("has teeth as long as the curvature says and as many as the density says, whatever the curve does", () => {
    // A line and a circle of the same length: the same number of samples each, the line without a tooth.
    const line = lineCurve("l1", { x: 0, y: 0 }, { x: 2 * Math.PI * 10, y: 0 });
    const circle = circleCurve("c1", { x: 0, y: 30 }, 10);
    const s = sampleComb([line, circle], 100);
    expect(s.curves[0]!.samples.length).toBeGreaterThan(40);
    expect(s.curves[0]!.samples.length - 1).toBe(s.curves[1]!.samples.length - 1);
    const runs = planarRuns(s.curves, originPlaneFrame("xy"));
    const seg = combSegments(runs, 20, "outside", false);
    // Only the circle's samples have a tooth.
    expect(seg.teeth.length / 6).toBe(s.curves[1]!.samples.length);
  });
});
