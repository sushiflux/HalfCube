// Where the help card stands: under the toolbar row for a tool of the row, beside the menu for an entry of a group menu (else above or below it, else over the fewest entries without an arrow), never over the entry itself.
import { describe, expect, it } from "vitest";
import { CARD_HEIGHT_MAX, CARD_WIDTH, MENU_GAP, WINDOW_MARGIN, clearsMenu, placeBelowRow, placeBesideMenu, type Rect } from "../../../app/src/help/card-place.ts";

const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, right: left + width, bottom: top + height });

describe("a tool of the row", () => {
  it("stands under the row from the tool's left edge, with the arrow on the tool", () => {
    const place = placeBelowRow(rect(100, 40, 56, 54), rect(0, 36, 1440, 64), { width: 1440 });
    expect(place).toEqual({ left: 100, top: 106, arrow: 28, side: "below" });
  });

  it("is kept inside the window", () => {
    expect(placeBelowRow(rect(1400, 40, 40, 54), rect(0, 36, 1440, 64), { width: 1440 }).left).toBe(1440 - CARD_WIDTH - WINDOW_MARGIN);
    expect(placeBelowRow(rect(0, 40, 40, 54), rect(0, 36, 1440, 64), { width: 1440 }).left).toBe(WINDOW_MARGIN);
  });
});

describe("an entry of a group menu", () => {
  const window = { width: 1440, height: 900 };

  it("the card stands right of the menu, at the entry's height, and clears the menu", () => {
    const menu = rect(20, 120, 296, 420);
    const place = placeBesideMenu(rect(20, 200, 296, 32), menu, window);
    expect(place.side).toBe("right");
    expect(place.left).toBe(menu.right + MENU_GAP);
    expect(place.top).toBe(194);
    expect(place.arrow).toBe(22);
    expect(clearsMenu(place, menu)).toBe(true);
  });

  it("goes to the left of a menu that stands at the right edge", () => {
    const menu = rect(1100, 120, 296, 420);
    const place = placeBesideMenu(rect(1100, 200, 296, 32), menu, window);
    expect(place.side).toBe("left");
    expect(place.left).toBe(menu.left - MENU_GAP - CARD_WIDTH);
    expect(clearsMenu(place, menu)).toBe(true);
  });

  it("a menu with room above or below it only gets the card there, without an arrow", () => {
    const narrow = { width: 960, height: 900 };
    const three = rect(12, 400, 888, 300);
    const place = placeBesideMenu(rect(12, 450, 296, 32), three, narrow);
    expect(place.side).toBe("free");
    expect(place.arrow).toBeNull();
    expect(place.top).toBe(three.top - MENU_GAP - CARD_HEIGHT_MAX);
    expect(clearsMenu(place, three)).toBe(true);
    const low = rect(12, 100, 888, 300);
    const below = placeBesideMenu(rect(12, 150, 296, 32), low, narrow);
    expect(below.top).toBe(low.bottom + MENU_GAP);
    expect(below.arrow).toBeNull();
  });

  it("a menu of two columns in the smallest window clears the card on the side with room", () => {
    const narrow = { width: 960, height: 620 };
    const two = rect(12, 100, 592, 400);
    expect(clearsMenu(placeBesideMenu(rect(12, 150, 296, 32), two, narrow), two)).toBe(true);
  });

  it("a menu of three columns in the smallest window: the card stays in the window, leaves the hovered entry free, covers the fewest entries and has no arrow", () => {
    const narrow = { width: 960, height: 640 };
    const three = rect(8, 98, 888, 444);
    // Three columns of nine entries, 37 px high.
    const entries: Rect[] = [];
    for (let c = 0; c < 3; c++) for (let r = 0; r < 9; r++) entries.push(rect(8 + c * 296, 98 + 8 + r * 37, 296, 37));
    const covered = (place: { left: number; top: number }): number =>
      entries.filter((e) => e.left < place.left + CARD_WIDTH && place.left < e.right && e.top < place.top + CARD_HEIGHT_MAX && place.top < e.bottom).length;
    for (const entry of entries) {
      const place = placeBesideMenu(entry, three, narrow, entries);
      expect(place.arrow, "no arrow that could point elsewhere").toBeNull();
      expect(place.left).toBeGreaterThanOrEqual(WINDOW_MARGIN);
      expect(place.left + CARD_WIDTH).toBeLessThanOrEqual(narrow.width - WINDOW_MARGIN);
      expect(place.top).toBeGreaterThanOrEqual(WINDOW_MARGIN);
      expect(place.top + CARD_HEIGHT_MAX).toBeLessThanOrEqual(narrow.height - WINDOW_MARGIN);
      const hides = entry.left < place.left + CARD_WIDTH && place.left < entry.right && entry.top < place.top + CARD_HEIGHT_MAX && place.top < entry.bottom;
      expect(hides, "the hovered entry stays visible").toBe(false);
      // Never worse than the window edge farther from the entry (the earlier placement).
      const edge = (entry.left + entry.right) / 2 < narrow.width / 2 ? narrow.width - CARD_WIDTH - WINDOW_MARGIN : WINDOW_MARGIN;
      expect(covered(place)).toBeLessThanOrEqual(covered({ left: edge, top: Math.min(Math.max(entry.top - 6, WINDOW_MARGIN), narrow.height - CARD_HEIGHT_MAX - WINDOW_MARGIN) }));
    }
  });

  it("an arrow that cannot reach its entry (a window lower than the card) is left out", () => {
    const place = placeBesideMenu(rect(20, 600, 296, 32), rect(20, 100, 296, 560), { width: 1440, height: 300 });
    expect(place.arrow).toBeNull();
    expect(place.side).toBe("free");
  });

  it("an entry near the lower edge lifts the card so that its clip stays in the window, and the arrow still points at the entry", () => {
    const place = placeBesideMenu(rect(20, 800, 296, 32), rect(20, 400, 296, 440), window);
    expect(place.top).toBe(window.height - CARD_HEIGHT_MAX - WINDOW_MARGIN);
    expect(place.arrow).not.toBeNull();
    expect(place.top + place.arrow!).toBeGreaterThanOrEqual(800);
    expect(place.top + place.arrow!).toBeLessThanOrEqual(832);
  });

  it("a window lower than the card keeps the card at the top margin", () => {
    expect(placeBesideMenu(rect(20, 300, 296, 32), rect(20, 100, 296, 400), { width: 1440, height: 300 }).top).toBe(WINDOW_MARGIN);
  });
});
