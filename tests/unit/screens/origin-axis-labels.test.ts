// Where the tags at the origin-axis ends go: pure placement, no DOM.
import { describe, expect, it } from "vitest";
import { boxesOverlap, insideLayer, MIN_AXIS_PX, placeTag, RING_SIZE, TAG_HEIGHT, tagWidth } from "../../../app/src/ui/axis-label-placement.ts";

const origin = { x: 200, y: 200 };

describe("placeTag", () => {
  it("pushes a word tag out along the axis until its edge touches the axis end (a vertical axis: the tag sits on top of it)", () => {
    const box = placeTag(origin, { x: 200, y: 100 }, "tag", 4);
    expect(box).not.toBeNull();
    expect(box!.cx).toBeCloseTo(200);
    expect(box!.cy).toBeCloseTo(100 - TAG_HEIGHT / 2);
    expect(box!.w).toBe(tagWidth(4));
  });

  it("a horizontal axis: the tag lies beyond the end by half its width", () => {
    const box = placeTag(origin, { x: 300, y: 200 }, "tag", 6)!;
    expect(box.cy).toBeCloseTo(200);
    expect(box.cx).toBeCloseTo(300 + tagWidth(6) / 2);
  });

  it("a slanted axis: the tag edge, not its centre, touches the end (the end lies on the tag's boundary)", () => {
    const tip = { x: 300, y: 250 };
    const box = placeTag(origin, tip, "tag", 6)!;
    const hw = box.w / 2;
    const hh = box.h / 2;
    const onBoundary = Math.abs(Math.abs(tip.x - box.cx) - hw) < 1e-6 || Math.abs(Math.abs(tip.y - box.cy) - hh) < 1e-6;
    expect(onBoundary).toBe(true);
    expect(Math.abs(tip.x - box.cx)).toBeLessThanOrEqual(hw + 1e-6);
    expect(Math.abs(tip.y - box.cy)).toBeLessThanOrEqual(hh + 1e-6);
  });

  it("a ring (X, Y, Z) is centred on the axis end", () => {
    expect(placeTag(origin, { x: 300, y: 150 }, "ring", 1)).toEqual({ cx: 300, cy: 150, w: RING_SIZE, h: RING_SIZE });
  });

  it("an axis that points almost at the camera has no tag (its end is on the origin)", () => {
    expect(placeTag(origin, { x: 200 + MIN_AXIS_PX - 1, y: 200 }, "tag", 4)).toBeNull();
    expect(placeTag(origin, origin, "ring", 1)).toBeNull();
    expect(placeTag(origin, { x: 200 + MIN_AXIS_PX, y: 200 }, "tag", 4)).not.toBeNull();
  });

  it("no tag for a screen position that is not a number", () => {
    expect(placeTag(origin, { x: Number.NaN, y: 0 }, "tag", 4)).toBeNull();
  });
});

describe("keeping the tags clear", () => {
  it("a tag is inside the layer only when all of it is", () => {
    expect(insideLayer({ cx: 50, cy: 50, w: 40, h: 20 }, 400, 300)).toBe(true);
    expect(insideLayer({ cx: 10, cy: 50, w: 40, h: 20 }, 400, 300)).toBe(false);
    expect(insideLayer({ cx: 390, cy: 50, w: 40, h: 20 }, 400, 300)).toBe(false);
    expect(insideLayer({ cx: 50, cy: 295, w: 40, h: 20 }, 400, 300)).toBe(false);
  });

  it("an overlay rectangle that touches only the edge does not hide a tag, one that covers part of it does", () => {
    const tag = { x: 100, y: 100, w: 40, h: 20 };
    expect(boxesOverlap(tag, { left: 140, top: 0, right: 300, bottom: 300 })).toBe(false);
    expect(boxesOverlap(tag, { left: 139, top: 0, right: 300, bottom: 300 })).toBe(true);
    expect(boxesOverlap(tag, { left: 0, top: 120, right: 300, bottom: 300 })).toBe(false);
  });
});
