// Where the frame and the card of a hint stand: the frame is the control widened and kept inside the window, the card goes below, right of, above or left of it, whichever has room,
// and always stays inside the window.
import { describe, expect, it } from "vitest";
import { CARD_GAP, clipTo, frameFor, placeCard, uncovered, WINDOW_MARGIN } from "../../../app/src/help/hint-place.ts";

const win = { width: 1440, height: 900 };
const card = { width: 340, height: 160 };

describe("frameFor", () => {
  it("widens the control by the padding on every side", () => {
    expect(frameFor({ left: 100, top: 100, width: 50, height: 30 }, win)).toEqual({ left: 96, top: 96, width: 58, height: 38 });
  });

  it("stays inside the window when the control touches its edge", () => {
    const f = frameFor({ left: 0, top: 0, width: win.width, height: 40 }, win);
    expect(f.left).toBeGreaterThanOrEqual(0);
    expect(f.left + f.width).toBeLessThanOrEqual(win.width);
    expect(f.top + f.height).toBeLessThanOrEqual(win.height);
  });
});

describe("placeCard", () => {
  it("goes below the frame when there is room, centred on it", () => {
    const frame = { left: 600, top: 100, width: 100, height: 40 };
    const place = placeCard(frame, card, win);
    expect(place.side).toBe("bottom");
    expect(place.top).toBe(100 + 40 + CARD_GAP);
    expect(place.left).toBe(650 - card.width / 2);
  });

  it("goes above a control at the bottom of the window", () => {
    const frame = { left: 0, top: 850, width: 1440, height: 40 };
    expect(placeCard(frame, card, win).side).toBe("top");
  });

  it("goes right of a tall control on the left that leaves no room below", () => {
    const frame = { left: 0, top: 100, width: 280, height: 760 };
    const place = placeCard(frame, card, win);
    expect(place.side).toBe("right");
    expect(place.left).toBe(280 + CARD_GAP);
  });

  it("goes left of a control at the right edge when there is no room below or above", () => {
    const frame = { left: 1300, top: 20, width: 130, height: 860 };
    expect(placeCard(frame, card, win).side).toBe("left");
  });

  it("is pushed back inside the window at its right edge, whatever side it takes", () => {
    const frame = { left: 1380, top: 4, width: 56, height: 30 };
    const place = placeCard(frame, card, win);
    expect(place.left + card.width).toBeLessThanOrEqual(win.width - WINDOW_MARGIN);
    expect(place.left).toBeGreaterThanOrEqual(WINDOW_MARGIN);
  });

  it("stays inside a small window even when no side has room", () => {
    const small = { width: 400, height: 300 };
    const place = placeCard({ left: 0, top: 0, width: 400, height: 300 }, card, small);
    expect(place.left).toBeGreaterThanOrEqual(WINDOW_MARGIN);
    expect(place.top).toBeGreaterThanOrEqual(WINDOW_MARGIN);
    expect(place.left + card.width).toBeLessThanOrEqual(small.width - WINDOW_MARGIN);
    expect(place.top + card.height).toBeLessThanOrEqual(small.height - WINDOW_MARGIN);
  });
});

describe("the part of a control that can be seen", () => {
  const panel = { left: 1000, top: 200, width: 240, height: 700 };

  it("is cut by every area that clips it", () => {
    expect(clipTo(panel, [{ left: 0, top: 0, width: 1440, height: 800 }, { left: 1020, top: 0, width: 420, height: 900 }])).toEqual({ left: 1020, top: 200, width: 220, height: 600 });
    expect(clipTo(panel, [])).toEqual(panel);
  });

  it("ends where another control lies over its whole lower or upper edge", () => {
    expect(uncovered(panel, [{ left: 0, top: 820, width: 1440, height: 80 }])).toEqual({ ...panel, height: 620 });
    expect(uncovered(panel, [{ left: 900, top: 100, width: 400, height: 150 }])).toEqual({ ...panel, top: 250, height: 650 });
  });

  it("is left alone by a cover that takes a corner, a band in the middle or everything", () => {
    for (const cover of [{ left: 1100, top: 820, width: 340, height: 80 }, { left: 0, top: 400, width: 1440, height: 50 }, { left: 0, top: 0, width: 1440, height: 900 }]) {
      expect(uncovered(panel, [cover])).toEqual(panel);
    }
  });
});
