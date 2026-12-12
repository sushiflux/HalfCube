// The zones and the compass while a panel is dragged (app/src/screens/main/panels/dock-zones.ts, mockup "Bereiche" variant 4 "Mischung"):
// a symbol at each free edge only, a cross in every group except the dragged panel's own single group, the large zones and the symbols give
// the same place, and the ghost rectangle has the size the panel really gets.
import { describe, expect, it } from "vitest";
import { armsFor, geometryOf, hitTest, previewRect, EDGE_BAND, HEAD_HEIGHT } from "../../../../app/src/screens/main/panels/dock-zones.ts";
import { defaultPanelLayout, placePanel } from "../../../../app/src/screens/main/panels/panel-layout.ts";

const area = { w: 1440, h: 700 };
const ww = 1440;
const floatRect = { x: 500, y: 100, w: 252, h: 480 };
const start = defaultPanelLayout();
const hit = (layout = start, x: number, y: number, dragged: "browser" | "palette" = "palette") => hitTest(layout, area, ww, dragged, { x, y }, floatRect);

describe("dock zones: geometry", () => {
  it("draws the columns at their widths and splits a column's height between its groups", () => {
    const g = geometryOf(placePanel(start, "palette", { kind: "after", anchor: "browser" }), area, ww);
    expect(g.columns.left).toEqual({ x: 0, y: 0, w: 280, h: 700 });
    expect(g.groups.map((b) => [b.tabs.join(), b.y, b.h])).toEqual([
      ["browser", 0, 350],
      ["palette", 350, 350],
    ]);
  });
});

describe("dock zones: the compass", () => {
  it("shows a symbol at the free right edge only, and a cross in the browser's group while the palette is dragged", () => {
    const arms = armsFor(geometryOf(start, area, ww), area, "palette", { x: 700, y: 300 });
    expect(arms.map((a) => a.glyph)).toEqual(["right", "top", "tab", "bottom"]);
    // Not under the pointer: the cross is pale, the free edge always strong.
    expect(arms.map((a) => a.strong)).toEqual([true, false, false, false]);
    const over = armsFor(geometryOf(start, area, ww), area, "palette", { x: 100, y: 300 });
    expect(over.filter((a) => a.glyph !== "right").every((a) => a.strong)).toBe(true);
  });

  it("shows no cross in the dragged panel's own single group, and no tab symbol in its own group of tabs", () => {
    expect(armsFor(geometryOf(start, area, ww), area, "browser", { x: 100, y: 300 }).map((a) => a.glyph)).toEqual(["right"]);
    const tabbed = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    expect(armsFor(geometryOf(tabbed, area, ww), area, "palette", { x: 100, y: 300 }).map((a) => a.glyph)).toEqual(["right", "top", "bottom"]);
  });
});

describe("dock zones: what is hit", () => {
  it("docks into a new column in the band of a free edge, and floats in the middle of the view", () => {
    const right = hit(start, area.w - EDGE_BAND + 2, 300);
    expect(right.zone).toEqual({ kind: "newcol", side: "right" });
    expect(right.arms[right.hot]?.glyph).toBe("right");
    // The left edge has a column: no band there, the browser's group takes the pointer.
    expect(hit(start, 10, 300).zone.kind).toBe("tab");
    expect(hit(start, 700, 300).zone).toEqual({ kind: "float", rect: floatRect });
    expect(hit(start, 700, 300).hot).toBe(-1);
  });

  it("splits a group into its upper quarter (above), middle and header (tab) and lower quarter (below), each lighting its own symbol", () => {
    const cases: [number, string, string][] = [
      [10, "tab", "tab"],
      [HEAD_HEIGHT + 10, "before", "top"],
      [350, "tab", "tab"],
      [690, "after", "bottom"],
    ];
    for (const [y, kind, glyph] of cases) {
      const h = hit(start, 200, y);
      expect({ y, kind: h.zone.kind, glyph: h.arms[h.hot]?.glyph }).toEqual({ y, kind, glyph });
    }
  });

  it("gives the same place on a symbol as in its zone", () => {
    const arms = hit(start, 140, 300).arms;
    for (const arm of arms) {
      const onArm = hit(start, arm.x + arm.w / 2, arm.y + arm.h / 2);
      expect(onArm.zone).toEqual(arm.zone);
      expect(onArm.arms[onArm.hot]?.glyph).toBe(arm.glyph);
    }
  });

  it("keeps a panel where it is over its own single group", () => {
    expect(hit(start, 140, 300, "browser").zone).toEqual({ kind: "none" });
  });
});

describe("dock zones: the ghost rectangle", () => {
  it("has the place and size the panel gets", () => {
    expect(previewRect(start, area, ww, "palette", { kind: "newcol", side: "right" })).toEqual({ x: 1440 - 252, y: 0, w: 252, h: 700, tabs: false });
    expect(previewRect(start, area, ww, "palette", { kind: "after", anchor: "browser" })).toEqual({ x: 0, y: 350, w: 280, h: 350, tabs: false });
    expect(previewRect(start, area, ww, "palette", { kind: "tab", anchor: "browser" })).toEqual({ x: 0, y: 0, w: 280, h: 700, tabs: true });
    expect(previewRect(start, area, ww, "palette", { kind: "float", rect: floatRect })).toBeNull();
    expect(previewRect(start, area, ww, "palette", { kind: "none" })).toBeNull();
  });
});
