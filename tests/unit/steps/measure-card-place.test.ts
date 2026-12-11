// Where the card of the leader look stands (steps/measure/card-place.ts): whole inside the view, off the measured line and the bars over the view, near its
// anchor, and kept where it is while that stays free.
import { describe, expect, it } from "vitest";
import { bodyShare, CARD_MARGIN, coveredBy, nearestOnCard, placeCard, projectedBox, segmentTouches, type Rect } from "../../../app/src/steps/measure/card-place.ts";

const view = { width: 1000, height: 600 };
const size = { w: 216, h: 180 };

describe("segmentTouches", () => {
  const box: Rect = { x: 100, y: 100, w: 50, h: 50 };
  it("sees a line through the box, also one that starts and ends outside", () => {
    expect(segmentTouches(box, { x: 0, y: 125 }, { x: 300, y: 125 })).toBe(true);
    expect(segmentTouches(box, { x: 90, y: 90 }, { x: 160, y: 160 })).toBe(true);
  });
  it("lets a line pass beside it, and one that stops short", () => {
    expect(segmentTouches(box, { x: 0, y: 50 }, { x: 300, y: 50 })).toBe(false);
    expect(segmentTouches(box, { x: 0, y: 125 }, { x: 90, y: 125 })).toBe(false);
  });
});

describe("placeCard", () => {
  const anchor = { x: 400, y: 300 };

  it("stands whole inside the view and covers none of what is to be avoided", () => {
    const rects: Rect[] = [{ x: 380, y: 280, w: 40, h: 40 }, { x: 300, y: 8, w: 400, h: 60 }, { x: 700, y: 540, w: 200, h: 50 }];
    const segments = [{ a: { x: 200, y: 300 }, b: { x: 600, y: 300 } }];
    const at = placeCard({ view, size, anchor, rects, segments });
    expect(at.x).toBeGreaterThanOrEqual(CARD_MARGIN);
    expect(at.y).toBeGreaterThanOrEqual(CARD_MARGIN);
    expect(at.x + size.w).toBeLessThanOrEqual(view.width - CARD_MARGIN);
    expect(at.y + size.h).toBeLessThanOrEqual(view.height - CARD_MARGIN);
    expect(coveredBy(at, size, rects, segments)).toBe(0);
  });

  it("finds the room between two bars when it is only a few px higher than the card", () => {
    // The smallest window: 692 x 367, the hint bar above, the navigation bar below, the controls at the right; between them 213 px for a card 205 px high.
    const small = { width: 692, height: 367 };
    const card = { w: 216, h: 205 };
    const bars: Rect[] = [{ x: 12, y: 8, w: 440, h: 24 }, { x: 173, y: 40, w: 346, h: 50 }, { x: 456, y: 12, w: 224, h: 180 }, { x: 90, y: 311, w: 513, h: 44 }];
    const at = placeCard({ view: small, size: card, anchor: { x: 323, y: 130 }, rects: bars, segments: [] });
    expect(coveredBy(at, card, bars, [])).toBe(0);
  });

  it("prefers the side below the anchor, like the chosen look", () => {
    const at = placeCard({ view, size, anchor, rects: [{ x: 380, y: 280, w: 40, h: 40 }], segments: [] });
    expect(at.y + size.h / 2).toBeGreaterThan(anchor.y);
  });

  it("goes round the hint bar at the top and the navigation bar at the bottom", () => {
    const hint: Rect = { x: 250, y: 40, w: 500, h: 56 };
    const nav: Rect = { x: 280, y: 540, w: 440, h: 46 };
    const at = placeCard({ view, size, anchor: { x: 500, y: 100 }, rects: [hint, nav], segments: [] });
    expect(coveredBy(at, size, [hint, nav], [])).toBe(0);
  });

  it("keeps its old place while that is free and near, so it does not jump while the view turns", () => {
    const previous = { x: 450, y: 330 };
    const at = placeCard({ view, size, anchor, rects: [], segments: [], previous });
    expect(at).toEqual(previous);
  });

  it("leaves its old place when something now lies on it", () => {
    const previous = { x: 450, y: 330 };
    const at = placeCard({ view, size, anchor, rects: [{ x: 440, y: 320, w: 100, h: 100 }], segments: [], previous });
    expect(at).not.toEqual(previous);
    expect(coveredBy(at, size, [{ x: 440, y: 320, w: 100, h: 100 }], [])).toBe(0);
  });

  it("takes the least covered place when the view is full, and still stays inside it", () => {
    const wall: Rect = { x: 0, y: 0, w: view.width, h: view.height };
    const at = placeCard({ view, size, anchor, rects: [wall], segments: [] });
    expect(at.x).toBeGreaterThanOrEqual(CARD_MARGIN);
    expect(at.x + size.w).toBeLessThanOrEqual(view.width - CARD_MARGIN);
    expect(at.y + size.h).toBeLessThanOrEqual(view.height - CARD_MARGIN);
  });
});

describe("bodies on the screen", () => {
  const anchor = { x: 400, y: 300 };

  it("projectedBox is the box of the eight corners, cut to the view", () => {
    // A flat projection that drops z and puts x, y on the screen with an offset.
    const project = (p: { x: number; y: number; z: number }) => ({ x: p.x + 10, y: p.y + 20 });
    const box = projectedBox(project, { min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 50, z: 30 } }, view);
    expect(box).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(projectedBox(project, { min: { x: 950, y: 0, z: 0 }, max: { x: 1200, y: 50, z: 0 } }, view)).toEqual({ x: 960, y: 20, w: 40, h: 50 });
    expect(projectedBox(project, { min: { x: 2000, y: 0, z: 0 }, max: { x: 2100, y: 50, z: 0 } }, view)).toBeNull();
  });

  it("projectedBox gives nothing when a corner lies behind the camera", () => {
    const project = (p: { x: number; y: number; z: number }) => (p.z > 10 ? null : { x: p.x, y: p.y });
    expect(projectedBox(project, { min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 50, z: 30 } }, view)).toBeNull();
  });

  it("bodyShare is the share of the card that lies on a box", () => {
    expect(bodyShare({ x: 0, y: 0 }, { w: 100, h: 100 }, [{ x: 50, y: 0, w: 200, h: 100 }])).toBeCloseTo(0.5);
    expect(bodyShare({ x: 0, y: 0 }, { w: 100, h: 100 }, [{ x: 300, y: 300, w: 10, h: 10 }])).toBe(0);
  });

  it("keeps the card off the body that the anchor lies on when there is room beside it", () => {
    // A body box round the anchor: the card would cover it at the preferred place (below and right of the anchor).
    const body: Rect = { x: 300, y: 220, w: 280, h: 200 };
    const at = placeCard({ view, size, anchor, rects: [], segments: [], bodies: [body] });
    expect(bodyShare(at, size, [body])).toBe(0);
    expect(at.x + size.w).toBeLessThanOrEqual(view.width - CARD_MARGIN);
  });

  it("falls back to the least covered place when a body fills the view, and stays inside it", () => {
    const body: Rect = { x: 0, y: 0, w: view.width, h: view.height };
    const at = placeCard({ view, size, anchor, rects: [], segments: [], bodies: [body] });
    expect(at.x).toBeGreaterThanOrEqual(CARD_MARGIN);
    expect(at.y).toBeGreaterThanOrEqual(CARD_MARGIN);
    expect(at.x + size.w).toBeLessThanOrEqual(view.width - CARD_MARGIN);
    expect(at.y + size.h).toBeLessThanOrEqual(view.height - CARD_MARGIN);
  });

  it("keeps off the other bodies too, the next pick may be one of them, but gives way to the picked ones less", () => {
    const other: Rect = { x: 440, y: 320, w: 240, h: 200 };
    const at = placeCard({ view, size, anchor, rects: [], segments: [], others: [other] });
    expect(bodyShare(at, size, [other])).toBe(0);
  });

  it("never lets a body decide against a bar or a mark", () => {
    const mark: Rect = { x: 380, y: 280, w: 40, h: 40 };
    const body: Rect = { x: 300, y: 220, w: 280, h: 200 };
    const at = placeCard({ view, size, anchor, rects: [mark], segments: [], bodies: [body] });
    expect(coveredBy(at, size, [mark], [])).toBe(0);
  });

  it("leaves its old place when a body now lies on it, and keeps it while the body stays clear", () => {
    const previous = { x: 450, y: 330 };
    const clear = placeCard({ view, size, anchor, rects: [], segments: [], bodies: [{ x: 0, y: 0, w: 100, h: 100 }], previous });
    expect(clear).toEqual(previous);
    const body: Rect = { x: 440, y: 320, w: 300, h: 250 };
    const moved = placeCard({ view, size, anchor, rects: [], segments: [], bodies: [body], previous });
    expect(moved).not.toEqual(previous);
    expect(bodyShare(moved, size, [body])).toBeLessThan(bodyShare(previous, size, [body]));
  });
});

describe("nearestOnCard", () => {
  it("ends the leader line on the card's edge", () => {
    expect(nearestOnCard({ x: 100, y: 100 }, { w: 50, h: 40 }, { x: 20, y: 120 })).toEqual({ x: 100, y: 120 });
    expect(nearestOnCard({ x: 100, y: 100 }, { w: 50, h: 40 }, { x: 300, y: 10 })).toEqual({ x: 150, y: 100 });
  });
});
