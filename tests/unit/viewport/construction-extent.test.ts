// How large construction planes and axes are drawn: a plane on a face sits centred on it and is 8 mm larger on every side, other
// planes and axes cover the bodies, and without bodies they keep the fixed size picking always had.
import { describe, expect, it } from "vitest";
import { axisSpanAround, cornersOfBoxes, DATUM_DEFAULT_HALF_MM, DATUM_MARGIN_MM, DATUM_MIN_HALF_MM, facePoints, planeRectAround } from "../../../app/src/viewport/construction-extent.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

const X: Vec3 = [1, 0, 0], Y: Vec3 = [0, 1, 0];

describe("planeRectAround", () => {
  it("centres on the points and is 8 mm larger than them on every side", () => {
    const r = planeRectAround([0, 0, 5], X, Y, [[10, 20, 5], [90, 60, 5]]);
    expect(r.centre).toEqual([50, 40, 5]);
    expect(r.halfWidth).toBe(40 + DATUM_MARGIN_MM);
    expect(r.halfHeight).toBe(20 + DATUM_MARGIN_MM);
  });

  it("centres a plane that lies above the face on the face (the points are projected onto the plane)", () => {
    const r = planeRectAround([0, 0, 24], X, Y, [[0, 0, 0], [100, 70, 0]]);
    expect(r.centre).toEqual([50, 35, 24]);
    expect(r.halfWidth).toBe(58);
    expect(r.halfHeight).toBe(43);
  });

  it("is never smaller than the minimum, however small the face", () => {
    const r = planeRectAround([0, 0, 0], X, Y, [[1, 1, 0], [2, 2, 0]]);
    expect(r.halfWidth).toBe(DATUM_MIN_HALF_MM);
    expect(r.halfHeight).toBe(DATUM_MIN_HALF_MM);
  });

  it("works along the plane's own axes, not the world's", () => {
    const r = planeRectAround([0, 0, 0], [0, 1, 0], [0, 0, 1], [[7, 0, 0], [7, 40, 10]]);
    expect(r.centre).toEqual([0, 20, 5]);
    expect(r.halfWidth).toBe(20 + DATUM_MARGIN_MM);
    expect(r.halfHeight).toBe(5 + DATUM_MARGIN_MM);
  });

  it("takes the fixed size around the origin when there are no points", () => {
    expect(planeRectAround([3, 4, 5], X, Y, [])).toEqual({ centre: [3, 4, 5], halfWidth: DATUM_DEFAULT_HALF_MM, halfHeight: DATUM_DEFAULT_HALF_MM });
  });
});

describe("axisSpanAround", () => {
  it("runs over the points with the margin and always shows its own origin", () => {
    const s = axisSpanAround([50, 0, 0], [0, 0, 1], [[50, 0, 0], [50, 0, 80]]);
    expect(s.from).toEqual([50, 0, -DATUM_MIN_HALF_MM]);
    expect(s.to).toEqual([50, 0, 80 + DATUM_MARGIN_MM]);
  });

  it("reaches back past the origin to a body behind it, and on to the body in front", () => {
    const s = axisSpanAround([0, 0, 0], [1, 0, 0], [[-100, 0, 0], [20, 0, 0]]);
    expect(s.from).toEqual([-100 - DATUM_MARGIN_MM, 0, 0]);
    expect(s.to).toEqual([20 + DATUM_MARGIN_MM, 0, 0]);
  });

  it("has the fixed size with no points", () => {
    const s = axisSpanAround([0, 0, 0], [0, 1, 0], []);
    expect(s).toEqual({ from: [0, -DATUM_DEFAULT_HALF_MM, 0], to: [0, DATUM_DEFAULT_HALF_MM, 0] });
  });
});

describe("the points of a face and of boxes", () => {
  it("gives the corners of the triangles of the face, from its first triangle on", () => {
    const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 5, 5, 5];
    const indices = [0, 1, 2, 0, 2, 3, 1, 2, 4];
    expect([...facePoints(positions, indices, 1, 1)]).toEqual([[0, 0, 0], [1, 1, 0], [0, 1, 0]]);
    expect([...facePoints(positions, indices, 2, 5)]).toEqual([[1, 0, 0], [1, 1, 0], [5, 5, 5]]);
    expect([...facePoints(positions, indices, 9, 1)]).toEqual([]);
  });

  it("gives the eight corners of each non-empty box", () => {
    const empty = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] } as const;
    expect(cornersOfBoxes([empty, { min: [0, 0, 0], max: [1, 2, 3] }]).length).toBe(8);
  });
});
