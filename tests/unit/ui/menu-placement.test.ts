// Where a floating menu goes: under its button, above it, at a point, and limited to the room it has when it fits nowhere.
import { describe, expect, it } from "vitest";
import { placeFloatingMenu } from "../../../app/src/ui/menu-placement.ts";

const win = { width: 1280, height: 800 };
const button = { left: 40, top: 100, bottom: 130 };

describe("placeFloatingMenu", () => {
  it("puts a menu that fits under its button", () => {
    expect(placeFloatingMenu(button, { width: 250, height: 300 }, win)).toEqual({ left: 40, top: 132 });
  });
  it("puts it above the button when there is no room below", () => {
    expect(placeFloatingMenu({ left: 40, top: 700, bottom: 730 }, { width: 250, height: 300 }, win)).toEqual({ left: 40, top: 398 });
  });
  it("keeps it inside the window sideways", () => {
    expect(placeFloatingMenu({ left: 1200, top: 100, bottom: 130 }, { width: 250, height: 100 }, win).left).toBe(1022);
    expect(placeFloatingMenu({ left: -20, top: 100, bottom: 130 }, { width: 250, height: 100 }, win).left).toBe(8);
  });
  it("limits a menu that fits on neither side to the roomier side, so it never covers its button", () => {
    expect(placeFloatingMenu(button, { width: 600, height: 1000 }, win)).toEqual({ left: 40, top: 132, maxHeight: 800 - 16 - 132 });
    expect(placeFloatingMenu({ left: 40, top: 600, bottom: 630 }, { width: 600, height: 1000 }, win)).toEqual({ left: 40, top: 16, maxHeight: 600 - 2 - 16 });
  });
  it("keeps a wider margin to the window edge where a scrolling menu is cut off than a menu that fits keeps", () => {
    const limited = placeFloatingMenu(button, { width: 600, height: 1000 }, win);
    expect(limited.top + (limited.maxHeight ?? 0)).toBe(800 - 16);
    expect(placeFloatingMenu(button, { width: 250, height: 800 - 8 - 132 }, win)).toEqual({ left: 40, top: 132 });
  });
  it("needs no limit when the menu fits under the button", () => {
    expect(placeFloatingMenu(button, { width: 250, height: 640 }, win).maxHeight).toBeUndefined();
  });
  it("puts a menu at a point as high as the window allows when it is taller than the window", () => {
    expect(placeFloatingMenu({ x: 300, y: 500 }, { width: 200, height: 900 }, win)).toEqual({ left: 300, top: 16, maxHeight: 768 });
    expect(placeFloatingMenu({ x: 300, y: 700 }, { width: 200, height: 700 }, win)).toEqual({ left: 300, top: 92 });
  });
});
