// How the menu under a tool group's name is laid out in columns, and the second line of its entries (pure functions).
import { describe, expect, it } from "vitest";
import { MENU_BOX_PX, MENU_ENTRY_PX, MENU_ENTRY_WITH_HINT_PX, MENU_SEPARATOR_PX, columnHeight, menuColumns, sectionHeight } from "../../../app/src/screens/main/menu-columns.ts";
import { menuHint } from "../../../app/src/screens/main/toolbar-registry.ts";

const entry = (name: string, hint = false) => ({ name, hint });
const section = (prefix: string, count: number, hint = false) => Array.from({ length: count }, (_, i) => entry(`${prefix}${i}`, hint));
const family = (e: { name: string }) => e.name.replace(/\d+$/, "");

/** The sections of the Create menu of the sketch tab: line 2, rectangle 2, circle 4, arc 3, polygon 3, slot 5, curve 4, mark 2, relation 3. */
const create = [section("line", 2), section("rect", 2), section("circle", 4), section("arc", 3), section("poly", 3), section("slot", 5), section("curve", 4), section("mark", 2), section("rel", 3)];

describe("the height of a menu", () => {
  it("counts an entry as 32 px, one with a second line as 46 px, and a separator as 9 px between sections", () => {
    expect(sectionHeight([entry("a"), entry("b", true)])).toBe(MENU_ENTRY_PX + MENU_ENTRY_WITH_HINT_PX);
    expect(columnHeight([[entry("a")], [entry("b")]])).toBe(2 * MENU_ENTRY_PX + MENU_SEPARATOR_PX);
    expect(columnHeight([])).toBe(0);
  });
});

describe("the columns of a menu", () => {
  it("is one column while everything fits the room", () => {
    const room = MENU_BOX_PX + columnHeight(create);
    expect(menuColumns(create, room)).toHaveLength(1);
    expect(menuColumns(create, room + 500)).toHaveLength(1);
  });

  it("takes the fewest columns whose tallest column fits the room", () => {
    const whole = MENU_BOX_PX + columnHeight(create);
    const two = menuColumns(create, whole - 1);
    expect(two).toHaveLength(2);
    const tallest = MENU_BOX_PX + Math.max(...two.map(columnHeight));
    expect(tallest).toBeLessThanOrEqual(whole - 1);
    expect(menuColumns(create, tallest - 1)).toHaveLength(3);
  });

  it("never splits a family and keeps the order, down the first column and then down the next", () => {
    const columns = menuColumns(create, 560);
    expect(columns.flat().map((s) => family(s[0]!))).toEqual(["line", "rect", "circle", "arc", "poly", "slot", "curve", "mark", "rel"]);
    for (const one of columns.flat()) expect(new Set(one.map(family)).size).toBe(1);
    expect(columns.flat(2).map((e) => e.name)).toEqual(create.flat().map((e) => e.name));
  });

  it("holds the 28 entries of the Create menu in two columns in a 1280 x 800 window (about 665 px under the toolbar)", () => {
    expect(menuColumns(create, 665)).toHaveLength(2);
  });

  it("uses the most columns when even they do not fit, and never more than allowed", () => {
    expect(menuColumns(create, 100)).toHaveLength(3);
    expect(menuColumns(create, 100, 2)).toHaveLength(2);
    expect(menuColumns(create, 100, 1)).toHaveLength(1);
  });

  it("never makes more columns than there are families, and none for no menu", () => {
    expect(menuColumns([section("a", 5)], 40)).toHaveLength(1);
    expect(menuColumns([], 500)).toEqual([]);
  });

  it("balances the columns: the tallest is as low as whole families allow", () => {
    const four = [section("a", 4), section("b", 4), section("c", 4), section("d", 4)];
    const columns = menuColumns(four, 300);
    expect(columns.map((c) => c.map((s) => s.length))).toEqual([[4, 4], [4, 4]]);
  });
});

describe("the second line of an entry in a group's menu", () => {
  const tool = (label: string, tip?: string, unavailable?: string) => ({ label, tip, state: { unavailable } });
  it("is the reason when the tool cannot be used", () => {
    expect(menuHint(tool("Extrude", "Extrude (E)", "Comes in a later version."))).toBe("Comes in a later version.");
  });
  it("is the tooltip when it says more than the name", () => {
    expect(menuHint(tool("Analysis", "Shows zebra stripes and curvature on a body."))).toBe("Shows zebra stripes and curvature on a body.");
  });
  it("is none when the tooltip is only the name and the key (the key is drawn as a key cap)", () => {
    expect(menuHint({ label: "Bogen", tip: "Bogen · Taste A", key: "A", plainTip: undefined, state: {} })).toBeUndefined();
  });
  it("keeps the words of a tooltip with a key that say more than the name", () => {
    expect(menuHint({ label: "Extrude", tip: "Pulls a face · Key E", key: "E", plainTip: "Pulls a face", state: {} })).toBe("Pulls a face");
  });
  it("is none when the tooltip is the name again, whatever its case or spacing", () => {
    expect(menuHint(tool("Mittellinie", "Mittellinie"))).toBeUndefined();
    expect(menuHint(tool("Mittellinie", " mittellinie "))).toBeUndefined();
    expect(menuHint(tool("Mittellinie", undefined))).toBeUndefined();
  });
});
