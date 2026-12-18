// The form of the context badge by the width of its view: the full badge as before at normal widths, the compact row beside the axis navigator in a
// very narrow view, the compact row under the navigator when not even that has room. The reserves are the ones the main window sets on the view area.
import { describe, expect, it } from "vitest";
import { badgeForm, COMPACT_BELOW, COMPACT_MIN } from "../../../app/src/screens/main/context-bar-form.ts";

/** A single view (no header): the larger navigator; a cell of a layout with several views: the smaller one. */
const SINGLE = { oneRow: 252, wrapped: 252, compact: 212 };
const CELL = { oneRow: 164, wrapped: 208, compact: 168 };

describe("badgeForm", () => {
  it("keeps the full badge at normal widths", () => {
    // 1280 x 800: one view 1000 px wide, four views 500 px wide each; 960 x 640 without the manual: 708 and 354.
    expect(badgeForm(1000, SINGLE, false)).toBe("full");
    expect(badgeForm(708, SINGLE, true)).toBe("full");
    expect(badgeForm(500, CELL, false)).toBe("full");
    expect(badgeForm(354, CELL, true)).toBe("full");
  });

  it("takes the compact row beside the navigator when the wrapped badge would break its words", () => {
    // 960 x 640 with the manual panel: a single view 308 px wide; 1280 x 800 with it: a cell of four views 300 px wide.
    expect(badgeForm(308, SINGLE, false)).toBe("compact");
    expect(badgeForm(300, CELL, false)).toBe("compact");
  });

  it("goes under the navigator when not even the compact row has room", () => {
    expect(badgeForm(154, CELL, false)).toBe("under");
    expect(badgeForm(0, SINGLE, false)).toBe("under");
  });

  it("changes form exactly at the limits", () => {
    expect(badgeForm(252 + COMPACT_BELOW, SINGLE, false)).toBe("full");
    expect(badgeForm(252 + COMPACT_BELOW - 1, SINGLE, false)).toBe("compact");
    expect(badgeForm(212 + COMPACT_MIN, SINGLE, false)).toBe("compact");
    expect(badgeForm(212 + COMPACT_MIN - 1, SINGLE, false)).toBe("under");
  });

  it("asks a little more room for the compact row when it carries the button to the assembly", () => {
    expect(badgeForm(212 + COMPACT_MIN, SINGLE, true)).toBe("under");
    expect(badgeForm(212 + COMPACT_MIN + 24, SINGLE, true)).toBe("compact");
  });

  it("counts the wrapped reserve of a cell, which is wider than its one-row reserve", () => {
    // A cell: the wrapped reserve (208) counts, not the one-row one (164).
    expect(badgeForm(208 + COMPACT_BELOW, CELL, false)).toBe("full");
    expect(badgeForm(208 + COMPACT_BELOW - 1, CELL, false)).toBe("compact");
  });
});
