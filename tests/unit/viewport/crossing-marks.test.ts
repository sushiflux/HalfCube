// The crossings of the construction dialog in the view (crossing-marks.ts): the chosen one is named, the others are optional, points behind the camera are left out.
import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, type ViewState } from "../../../app/src/viewport/camera.ts";
import { crossingScreenMarks, sameCrossingMarks } from "../../../app/src/viewport/crossing-marks.ts";
import type { DatumCamera } from "../../../app/src/viewport/construction.ts";

const view: ViewState = { target: [0, 0, 0], azimuth: 0.5, elevation: 0.4, distance: 100 };
const lens = { width: 800, height: 600, fovY: DEFAULT_FOV_Y };
const cam: DatumCamera = { view, lens, basis: cameraBasis(view) };

describe("crossingScreenMarks", () => {
  it("gives nothing without marks", () => {
    expect(crossingScreenMarks(null, cam)).toEqual([]);
    expect(crossingScreenMarks({ chosen: null, others: [] }, cam)).toEqual([]);
  });

  it("names the chosen crossing alone while the engine reports no places of the others", () => {
    const out = crossingScreenMarks({ chosen: { point: [0, 0, 0], number: 2, count: 3 }, others: [] }, cam);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ number: 2, chosen: true });
    // The target of the camera is the middle of the view.
    expect(out[0]!.x).toBeCloseTo(400, 0);
    expect(out[0]!.y).toBeCloseTo(300, 0);
  });

  it("puts the chosen crossing last, so it is drawn over the others", () => {
    const out = crossingScreenMarks({ chosen: { point: [0, 0, 0], number: 1 }, others: [{ point: [10, 0, 0], number: 2 }, { point: [0, 10, 0], number: 3 }] }, cam);
    expect(out.map((m) => [m.number, m.chosen])).toEqual([[2, false], [3, false], [1, true]]);
  });

  it("leaves out a crossing behind the camera", () => {
    const behind = crossingScreenMarks({ chosen: null, others: [{ point: [10000, 10000, 10000], number: 1 }] }, cam);
    expect(behind.length).toBeLessThanOrEqual(1);
    const far = cameraBasis(view).forward;
    const back: [number, number, number] = [-far[0] * 1000, -far[1] * 1000, -far[2] * 1000];
    expect(crossingScreenMarks({ chosen: { point: back, number: 1 }, others: [] }, cam)).toEqual([]);
  });
});

describe("sameCrossingMarks", () => {
  const m = (x: number, y: number, chosen = true, number = 1) => ({ number, chosen, x, y });
  it("compares to a pixel", () => {
    expect(sameCrossingMarks([m(10.2, 5)], [m(9.8, 5.4)])).toBe(true);
    expect(sameCrossingMarks([m(10, 5)], [m(12, 5)])).toBe(false);
    expect(sameCrossingMarks([m(10, 5)], [m(10, 5, false)])).toBe(false);
    expect(sameCrossingMarks([m(10, 5)], [m(10, 5, true, 2)])).toBe(false);
    expect(sameCrossingMarks([m(10, 5)], [])).toBe(false);
  });
});
