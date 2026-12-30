// Where the small bar stands: outside of what it changes wherever the table has room for that, never under the messages or the buttons for moving the sheet when there is a
// choice, and always on the table.
import { describe, expect, it } from "vitest";
import { placeBar, type BarSide } from "../../../app/src/screens/main/drawing/edit/bar-place.ts";

const place = { x: 100, y: 50, k: 2 }, table = { width: 1000, height: 700 }, bar = { width: 300, height: 44 };
const all: readonly BarSide[] = ["above", "below", "right", "left"];
const area = (box: { x: number; y: number; width: number; height: number }) => ({ x0: place.x + box.x * place.k, y0: place.y + box.y * place.k, x1: place.x + (box.x + box.width) * place.k, y1: place.y + (box.y + box.height) * place.k });
const covers = (at: { left: number; top: number }, box: { x: number; y: number; width: number; height: number }): boolean => {
  const a = area(box);
  return at.left < a.x1 && at.left + bar.width > a.x0 && at.top < a.y1 && at.top + bar.height > a.y0;
};

describe("the place of the small bar", () => {
  it("is above the thing, in its middle, where there is room", () => {
    const box = { x: 100, y: 100, width: 80, height: 60 }, at = placeBar(box, place, table, bar, all);
    expect(covers(at, box)).toBe(false);
    expect(at.top + bar.height).toBeLessThan(area(box).y0);
    expect(at.left + bar.width / 2).toBeCloseTo((area(box).x0 + area(box).x1) / 2);
  });

  it("is outside the thing on every place of the table that leaves room on one side", () => {
    for (let x = 0; x <= 360; x += 30)
      for (let y = 0; y <= 260; y += 20) {
        const box = { x, y, width: 60, height: 50 }, at = placeBar(box, place, table, bar, all);
        expect(covers(at, box), `${x} ${y}`).toBe(false);
        expect(at.left).toBeGreaterThanOrEqual(8);
        expect(at.top).toBeGreaterThanOrEqual(8);
        expect(at.left + bar.width).toBeLessThanOrEqual(table.width - 8);
        expect(at.top + bar.height).toBeLessThanOrEqual(table.height - 8);
      }
  });

  it("goes below rather than over the messages, and beside rather than over another view", () => {
    const high = { x: 100, y: 5, width: 80, height: 60 };
    expect(placeBar(high, place, table, bar, all).top).toBeGreaterThan(area(high).y1);
    const box = { x: 100, y: 100, width: 80, height: 60 }, over = { x: 60, y: 60, width: 200, height: 38 };
    expect(placeBar(box, place, table, bar, all, [over]).top).toBeGreaterThan(area(box).y1);
  });

  it("stays on the table over a thing that fills it", () => {
    const at = placeBar({ x: -40, y: -20, width: 600, height: 400 }, place, table, bar, all);
    expect(at.left).toBeGreaterThanOrEqual(8);
    expect(at.top).toBeGreaterThanOrEqual(8);
    expect(at.top + bar.height).toBeLessThanOrEqual(table.height - 8);
  });
});
