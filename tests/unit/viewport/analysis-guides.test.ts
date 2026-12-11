// The guides of the analysis displays (viewport/analysis-guides.ts): the arrow along a direction and the ring round a point keep their size in pixels at every zoom
// and in both projections, the arrow takes the colour of the axis it runs along, nothing behind the camera is drawn, a still camera uploads nothing again, and
// the part (without a canvas, as in Node) holds what it is given and lets it go.
import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, withProjection, worldPerPixelAt, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { arrowSegments, axisOfDirection, createGuidesPart, GUIDE_PX, guideColourKind, guideSegments, pixelSizeAt, ringSegments, vecOf } from "../../../app/src/viewport/analysis-guides.ts";
import type { AnalysisFrame } from "../../../app/src/viewport/analysis-part.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { AnalysisGuide } from "../../../app/src/viewport/types.ts";
import { testHost } from "./analysis-host.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const front = (distance: number, projection: "perspective" | "orthographic" = "perspective"): ViewState => withProjection({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance }, projection);
function frameOf(view: ViewState): AnalysisFrame {
  const b = cameraBasis(view);
  return { eye: b.eye, right: b.right, up: b.up, forward: b.forward, view, lens };
}
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const segment = (list: readonly number[], i: number) => [list.slice(i * 6, i * 6 + 3), list.slice(i * 6 + 3, i * 6 + 6)] as const;

describe("the axis of a direction", () => {
  it("is the world axis it runs along, either way, and none for any other direction", () => {
    expect(axisOfDirection([0, 0, 1])).toBe(2);
    expect(axisOfDirection([0, -3, 0])).toBe(1);
    expect(axisOfDirection([2, 0, 0])).toBe(0);
    expect(axisOfDirection([1, 1, 0])).toBeNull();
    expect(axisOfDirection([0, 0.001, 1])).toBeNull();
    expect(axisOfDirection([0, 0, 0])).toBeNull();
  });

  it("gives the arrow the colour of its axis and any other arrow, and every ring, the handle colour", () => {
    const arrow = (direction: [number, number, number]): AnalysisGuide => ({ key: "a", look: "arrow", point: [0, 0, 0], direction });
    expect(guideColourKind(arrow([1, 0, 0]))).toBe("axisX");
    expect(guideColourKind(arrow([0, -1, 0]))).toBe("axisY");
    expect(guideColourKind(arrow([0, 0, 1]))).toBe("axisZ");
    expect(guideColourKind(arrow([1, 1, 1]))).toBe("handle");
    expect(guideColourKind({ key: "r", look: "ring", point: [0, 0, 0] })).toBe("handle");
  });

  it("reads a direction written as x, y, z as well as the triple", () => {
    expect(vecOf({ x: 1, y: 2, z: 3 })).toEqual([1, 2, 3]);
    expect(vecOf([1, 2, 3])).toEqual([1, 2, 3]);
    expect(guideColourKind({ key: "a", look: "arrow", point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } })).toBe("axisZ");
  });
});

describe("the arrow", () => {
  it("is a shaft and two arms: three segments, the shaft as long as the arrow is on the screen, the arms back from the tip", () => {
    const frame = frameOf(front(300));
    const list = arrowSegments(frame, [0, 0, 0], [0, 0, 1]);
    expect(list).toHaveLength(18);
    const wpp = pixelSizeAt(frame, [0, 0, 0])!;
    const [from, tip] = segment(list, 0);
    expect(dist(from, tip)).toBeCloseTo(GUIDE_PX.arrowLength * wpp, 6);
    for (const i of [1, 2]) {
      const [a, b] = segment(list, i);
      expect(a).toEqual(tip);
      // The head: GUIDE_PX.headLength back along the shaft and GUIDE_PX.headRadius to the side, in pixels.
      expect(dist(a, b) / wpp).toBeCloseTo(Math.hypot(GUIDE_PX.headLength, GUIDE_PX.headRadius), 6);
      expect(b[2]!).toBeLessThan(a[2]!);
    }
  });

  it("uses the size of the head the theme's handles have", () => {
    const frame = frameOf(front(300));
    const wpp = pixelSizeAt(frame, [0, 0, 0])!;
    const [a, b] = segment(arrowSegments(frame, [0, 0, 0], [0, 0, 1], { lengthPx: 20, radiusPx: 10 }), 1);
    expect(dist(a, b) / wpp).toBeCloseTo(Math.hypot(20, 10), 6);
  });

  it("keeps its size in pixels at every zoom in both projections", () => {
    for (const projection of ["perspective", "orthographic"] as const) {
      for (const distance of [50, 400, 3000]) {
        const frame = frameOf(front(distance, projection));
        const [from, tip] = segment(arrowSegments(frame, [0, 0, 0], [0, 0, 1]), 0);
        expect(dist(from, tip) / worldPerPixelAt(frame.view, lens, distance)).toBeCloseTo(GUIDE_PX.arrowLength, 6);
      }
    }
  });

  it("is a dot when it points straight at the eye (no sideways direction on the screen), and nothing behind the camera", () => {
    const frame = frameOf(front(300));
    const [from, tip] = segment(arrowSegments(frame, [0, 0, 0], [0, -1, 0]), 0);
    expect(dist(from, tip)).toBeGreaterThan(0);
    const [a, b] = segment(arrowSegments(frame, [0, 0, 0], [0, -1, 0]), 1);
    expect(dist(a, b)).toBeCloseTo(GUIDE_PX.headLength * pixelSizeAt(frame, [0, 0, 0])!, 6);
    expect(arrowSegments(frame, [0, -500, 0], [0, 0, 1])).toEqual([]);
    expect(arrowSegments(frame, [0, 0, 0], [0, 0, 0])).toEqual([]);
  });
});

describe("the ring", () => {
  it("is a circle and a dot round the point, in the plane of the screen, of the same size in pixels at every zoom", () => {
    for (const distance of [60, 500]) {
      const frame = frameOf(front(distance));
      const at: [number, number, number] = [4, 0, 7];
      const list = ringSegments(frame, at);
      const wpp = pixelSizeAt(frame, at)!;
      expect(list.length / 6).toBe(28 + 10);
      for (let i = 0; i < 28; i++) {
        const [a] = segment(list, i);
        expect(dist(a, at) / wpp).toBeCloseTo(GUIDE_PX.ringRadius, 6);
        // In the plane of the screen: no distance along the line of sight (the camera looks along +Y from the front).
        expect(a[1]).toBeCloseTo(0, 9);
      }
    }
  });

  it("is nothing behind the camera", () => {
    expect(ringSegments(frameOf(front(100)), [0, -400, 0])).toEqual([]);
  });
});

describe("the segments of the guides", () => {
  it("are grouped by the colour they are drawn in", () => {
    const frame = frameOf(front(300));
    const parts = guideSegments(frame, [
      { key: "a", look: "arrow", point: [0, 0, 0], direction: [0, 0, 1] },
      { key: "b", look: "arrow", point: [0, 0, 0], direction: [1, 1, 0] },
      { key: "r", look: "ring", point: [5, 0, 5] },
    ]);
    expect(parts.axisZ).toHaveLength(18);
    expect(parts.handle).toHaveLength(18 + 38 * 6);
    expect(parts.axisX).toEqual([]);
    expect(parts.axisY).toEqual([]);
  });
});

describe("the part", () => {
  const { host } = testHost({ style: styleFromTheme("praezision", "light") });
  const arrow: AnalysisGuide = { key: "a", look: "arrow", point: [0, 0, 0], direction: [0, 0, 1] };
  const ring: AnalysisGuide = { key: "r", look: "ring", point: [5, 0, 0] };

  it("holds what it is given, counts it and lets everything go on an empty list", () => {
    const part = createGuidesPart(host);
    expect(part.info()).toEqual({});
    part.set([arrow, ring]);
    part.updateFrame(frameOf(front(300)));
    expect(part.info()).toEqual({ guides: 2, arrows: 1, rings: 1 });
    expect(part.group.visible).toBe(true);
    part.set([]);
    expect(part.group.visible).toBe(false);
    expect(part.info()).toEqual({});
    part.dispose();
  });

  it("leaves out a ring whose place a section hides with its body; a ring on another body and an arrow stay", () => {
    const { host: h, state } = testHost({ style: styleFromTheme("praezision", "light") });
    const part = createGuidesPart(h);
    part.set([arrow, { ...ring, bodyId: "a" }]);
    part.updateFrame(frameOf(front(300)));
    const info = () => part.info();
    // The side +X is hidden: the ring at x = 5 goes.
    Object.assign(state, { plane: { point: [0, 0, 0], normal: [1, 0, 0] }, cut: ["b"] });
    part.shownChanged();
    expect(info()).toEqual({ guides: 2, arrows: 1, rings: 1 });
    state.cut = ["a", "b"];
    part.shownChanged();
    expect(info()).toEqual({ guides: 1, arrows: 1, rings: 0 });
    // The plane moves past it, and the other side is hidden.
    state.plane = { point: [6, 0, 0], normal: [1, 0, 0] };
    part.shownChanged();
    expect(info()).toMatchObject({ rings: 1 });
    state.plane = { point: [6, 0, 0], normal: [-1, 0, 0] };
    part.shownChanged();
    expect(info()).toMatchObject({ rings: 0 });
    state.plane = null;
    part.shownChanged();
    expect(info()).toMatchObject({ rings: 1 });
    part.dispose();
  });

  it("draws nothing before the first frame, and nothing for a guide behind the camera", () => {
    const part = createGuidesPart(host);
    part.set([arrow]);
    expect(part.group.visible).toBe(false);
    part.updateFrame(frameOf(front(300)));
    expect(part.group.visible).toBe(true);
    part.set([{ key: "r", look: "ring", point: [0, -900, 0] }]);
    part.updateFrame(frameOf(front(300)));
    expect(part.group.visible).toBe(false);
    part.dispose();
  });

  it("paints again after a new theme and still holds the same guides", () => {
    const part = createGuidesPart(host);
    part.set([arrow]);
    part.updateFrame(frameOf(front(300)));
    part.restyle();
    part.updateFrame(frameOf(front(300)));
    expect(part.info()).toMatchObject({ guides: 1 });
    expect(part.group.visible).toBe(true);
    part.dispose();
  });
});
