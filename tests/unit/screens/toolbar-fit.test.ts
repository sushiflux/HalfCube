// Which buttons of the tool row move into the menu of their group when the words need more than the width of the window (screens/main/toolbar-fit.ts). The measured
// widths of the six languages in the real window are in tests/e2e/specs/toolbar-fit.spec.ts.
import { describe, expect, it } from "vitest";
import { fitGroups, rowWidth, type RowWidths } from "../../../app/src/screens/main/toolbar-fit.ts";
import type { GroupLayout, ToolbarGroupId, ToolView } from "../../../app/src/screens/main/toolbar-types.ts";

const view = (id: string, group: ToolbarGroupId, rank: number): ToolView => ({ id, testId: `tool-${id}`, glyph: "check", label: id, variant: "tool", compact: false, group, rank, button: true, repeatable: false, state: {} });
const group = (id: ToolbarGroupId, buttons: string[], menu: [string, number][] = []): GroupLayout => ({
  id,
  labelKey: "main.toolbar.groupCreate",
  buttons: buttons.map((b, i) => view(b, id, 10 * (i + 1))),
  menu: menu.map(([m, rank]) => view(m, id, rank)),
  compact: false,
});
const row = [group("assembly", ["new", "connect"]), group("create", ["sketch", "extrude", "revolve"], [["early", 25], ["box", 60]]), group("inspect", ["measure", "analysis"])];
const widths: RowWidths = {
  buttons: new Map([["new", 110], ["connect", 65], ["sketch", 56], ["extrude", 72], ["revolve", 56], ["measure", 56], ["analysis", 56]]),
  names: new Map([["assembly", 60], ["create", 50], ["inspect", 40]]),
};
const all = rowWidth(row, widths);
const shown = (room: number): string[] => fitGroups(row, widths, room).flatMap((g) => g.buttons.map((b) => b.id));

describe("the width of the row", () => {
  it("counts the buttons, the gaps between them, the room of each group and the dividers", () => {
    expect(all).toBe(110 + 1 + 65 + 8 + (9 + 56 + 1 + 72 + 1 + 56 + 8) + (9 + 56 + 1 + 56 + 8));
  });
  it("is that of the name where the name is wider than the buttons, with the chevron when there is a menu", () => {
    const wide: RowWidths = { buttons: new Map([["a", 56]]), names: new Map([["create", 100]]) };
    expect(rowWidth([group("create", ["a"])], wide)).toBe(108);
    expect(rowWidth([group("create", ["a"], [["b", 20]])], wide)).toBe(122);
  });
});

describe("fitting the groups", () => {
  it("moves nothing while there is room, to the last pixel", () => {
    expect(fitGroups(row, widths, all)).toEqual(row);
    expect(fitGroups(row, widths, Infinity)).toEqual(row);
  });
  it("takes the group of the assembly first, then the others from the last one, the highest rank first", () => {
    const seen = [shown(all)];
    for (let room = all; room > 0; room--) {
      const now = shown(room);
      if (now.join() !== seen.at(-1)!.join()) seen.push(now);
    }
    expect(seen).toEqual([
      ["new", "connect", "sketch", "extrude", "revolve", "measure", "analysis"],
      ["new", "sketch", "extrude", "revolve", "measure", "analysis"],
      ["new", "sketch", "extrude", "revolve", "measure"],
      ["new", "sketch", "extrude", "measure"],
      ["new", "sketch", "measure"],
    ]);
  });
  it("puts what moved into the menu by its rank, and no tool is lost or there twice", () => {
    for (const room of [all - 1, 300, 1]) {
      const fitted = fitGroups(row, widths, room);
      expect(fitted.flatMap((g) => [...g.buttons, ...g.menu].map((v) => v.id)).sort()).toEqual(row.flatMap((g) => [...g.buttons, ...g.menu].map((v) => v.id)).sort());
      for (const g of fitted) expect(g.menu.map((v) => v.rank)).toEqual(g.menu.map((v) => v.rank).sort((a, b) => a - b));
    }
    expect(fitGroups(row, widths, 1)[1]!.menu.map((v) => v.id)).toEqual(["extrude", "early", "revolve", "box"]);
  });
  it("fits whenever it can, and every group keeps a button", () => {
    const least = rowWidth(fitGroups(row, widths, 1), widths);
    for (let room = least; room <= all; room += 7) expect(rowWidth(fitGroups(row, widths, room), widths)).toBeLessThanOrEqual(room);
    for (const g of fitGroups(row, widths, 1)) expect(g.buttons).toHaveLength(1);
  });
  it("changes nothing in the groups it was given", () => {
    const before = structuredClone(row);
    fitGroups(row, widths, 1);
    expect(row).toEqual(before);
  });
});
