// Marking what a shortened view leaves out: places in the picture become the pieces that stay.
import { describe, expect, it } from "vitest";
import { breakCount, leftOutOf, withStretch } from "../../../app/src/screens/main/drawing/views/breaks.ts";

const box = { minU: -100, maxU: 900, minV: 0, maxV: 50 };

describe("stretches a view leaves out", () => {
  it("leaves out one stretch, drawn in either direction", () => {
    const one = { axis: "horizontal", low: 300, high: 400 };
    expect(withStretch(undefined, "horizontal", box, 200, 500)).toEqual(one);
    expect(withStretch(undefined, "horizontal", box, 500, 200)).toEqual(one);
    expect(withStretch(undefined, "vertical", box, 10, 30)).toEqual({ axis: "vertical", low: 10, high: 20 });
  });
  it("adds a second one, before or behind the first", () => {
    const first = withStretch(undefined, "horizontal", box, 200, 300)!;
    expect(withStretch(first, "horizontal", box, 500, 600)).toEqual({ axis: "horizontal", low: 300, high: 300, keep: [{ from: 300, to: 500 }] });
    const both = withStretch(first, "horizontal", box, 0, 100)!;
    expect(both).toEqual({ axis: "horizontal", low: 100, high: 600, keep: [{ from: 100, to: 200 }] });
    expect(leftOutOf(both, box)).toEqual([{ from: 0, to: 100 }, { from: 200, to: 300 }]);
    expect(breakCount(both)).toBe(2);
  });
  it("makes one of stretches that touch", () => {
    const first = withStretch(undefined, "horizontal", box, 200, 300)!;
    expect(withStretch(first, "horizontal", box, 250, 400)).toEqual({ axis: "horizontal", low: 300, high: 500 });
    const two = withStretch(first, "horizontal", box, 500, 600)!;
    expect(withStretch(two, "horizontal", box, 300, 500)).toEqual({ axis: "horizontal", low: 300, high: 300 });
  });
  it("keeps something at both ends", () => {
    expect(withStretch(undefined, "horizontal", box, -100, 200)).toBeNull();
    expect(withStretch(undefined, "horizontal", box, 200, 950)).toBeNull();
  });
  it("starts anew in the other direction", () => {
    const first = withStretch(undefined, "horizontal", box, 200, 300)!;
    expect(withStretch(first, "vertical", box, 10, 20)).toEqual({ axis: "vertical", low: 10, high: 30 });
  });
  it("counts nothing for a whole view", () => {
    expect(breakCount(undefined)).toBe(0);
    expect(leftOutOf(undefined, box)).toEqual([]);
  });
});
