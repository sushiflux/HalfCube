// What of the origin is drawn (origin-visibility.ts): the eyes of the tree, the grid, the choice of a sketch plane and an open sketch.
import { describe, expect, it } from "vitest";
import { axisDrawn, planeDrawn, pointDrawn, type OriginState } from "../../../app/src/viewport/origin-visibility.ts";

const base: OriginState = { originVisible: true, planes: { xy: true, xz: true, yz: true }, axes: [true, true, true], gridVisible: true, planeChoice: false, inSketchPlane: false };
const state = (over: Partial<OriginState>): OriginState => ({ ...base, ...over });
const ids = ["xy", "xz", "yz"] as const;

describe("the origin at rest", () => {
  it("draws the point, the three planes and the three axes", () => {
    expect(pointDrawn(base)).toBe(true);
    for (const id of ids) expect(planeDrawn(base, id)).toBe(true);
    for (const k of [0, 1, 2] as const) expect(axisDrawn(base, k)).toBe(true);
  });
});

describe("the eye of the node", () => {
  const hidden = state({ originVisible: false });
  it("hides the point, the planes and the axes, whatever the eyes below say", () => {
    expect(pointDrawn(hidden)).toBe(false);
    for (const id of ids) expect(planeDrawn(hidden, id)).toBe(false);
    for (const k of [0, 1, 2] as const) expect(axisDrawn(hidden, k)).toBe(false);
  });
});

describe("the eye of a plane or an axis", () => {
  it("hides only that one", () => {
    const s = state({ planes: { xy: true, xz: false, yz: true }, axes: [true, false, true] });
    expect(planeDrawn(s, "xz")).toBe(false);
    expect(planeDrawn(s, "xy")).toBe(true);
    expect(planeDrawn(s, "yz")).toBe(true);
    expect(axisDrawn(s, 1)).toBe(false);
    expect(axisDrawn(s, 0)).toBe(true);
    expect(axisDrawn(s, 2)).toBe(true);
    expect(pointDrawn(s)).toBe(true);
  });
});

describe("the grid", () => {
  it("takes the axes with it, and nothing else of the origin", () => {
    const s = state({ gridVisible: false });
    for (const k of [0, 1, 2] as const) expect(axisDrawn(s, k)).toBe(false);
    for (const id of ids) expect(planeDrawn(s, id)).toBe(true);
    expect(pointDrawn(s)).toBe(true);
  });
});

describe("an open sketch", () => {
  it("draws nothing of the origin, not even while a plane is chosen", () => {
    for (const choice of [false, true]) {
      const s = state({ inSketchPlane: true, planeChoice: choice });
      expect(pointDrawn(s)).toBe(false);
      for (const id of ids) expect(planeDrawn(s, id)).toBe(false);
      for (const k of [0, 1, 2] as const) expect(axisDrawn(s, k)).toBe(false);
    }
  });
});

describe("choosing the plane of a new sketch", () => {
  it("brings the three planes back although the origin is hidden, and takes only them: the point and the axes stay hidden", () => {
    const s = state({ originVisible: false, planeChoice: true });
    for (const id of ids) expect(planeDrawn(s, id)).toBe(true);
    expect(pointDrawn(s)).toBe(false);
    for (const k of [0, 1, 2] as const) expect(axisDrawn(s, k)).toBe(false);
  });

  it("brings back a plane that was hidden by its own eye, and the planes go again when the choice ends", () => {
    const eyes = { planes: { xy: false, xz: false, yz: true } as const };
    expect(planeDrawn(state({ ...eyes, planeChoice: true }), "xy")).toBe(true);
    expect(planeDrawn(state({ ...eyes, planeChoice: false }), "xy")).toBe(false);
    const hiddenOrigin = state({ originVisible: false });
    expect(planeDrawn({ ...hiddenOrigin, planeChoice: true }, "xz")).toBe(true);
    expect(planeDrawn({ ...hiddenOrigin, planeChoice: false }, "xz")).toBe(false);
  });
});
