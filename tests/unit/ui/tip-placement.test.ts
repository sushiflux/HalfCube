// Where a fixed tooltip goes: against the window, never leaving it, never cut (a long text wraps in the room that is left).
import { describe, expect, it } from "vitest";
import { placeTip, TIP_GAP, TIP_MARGIN, TIP_MAX_WIDTH, type TipRect } from "../../../app/src/ui/tip-placement.ts";

const view = { width: 1280, height: 800 };
const rect = (left: number, top: number, width = 16, height = 16): TipRect => ({ left, right: left + width, top, bottom: top + height });

/** The horizontal extent the box takes, given its placement and the width its text needs (never more than maxWidth). */
function extent(p: ReturnType<typeof placeTip>, width: number): [number, number] {
  const w = Math.min(width, p.maxWidth);
  const left = p.shiftX === "0" ? p.left : p.shiftX === "-50%" ? p.left - w / 2 : p.left - w;
  return [left, left + w];
}

describe("placeTip", () => {
  it("the warning mark of the browser tree (right end of a narrow panel): a box that starts at the mark stays inside the window", () => {
    const mark = rect(214, 120);
    const p = placeTip(mark, view, "start", "bottom");
    const [l, r] = extent(p, 260);
    expect(l).toBeGreaterThanOrEqual(TIP_MARGIN);
    expect(r).toBeLessThanOrEqual(view.width - TIP_MARGIN);
    expect(p.top).toBe(mark.bottom + TIP_GAP);
  });

  it("an end-aligned box at the left edge of the window is narrowed instead of leaving the window (the old cut-off tooltip)", () => {
    // The mark's right edge is 150 px from the window's left edge, the text wants 260 px: only 142 px are left.
    const p = placeTip(rect(134, 120), view, "end", "bottom");
    expect(p.shiftX).toBe("-100%");
    expect(p.maxWidth).toBe(150 - TIP_MARGIN);
    const [l] = extent(p, 260);
    expect(l).toBeGreaterThanOrEqual(TIP_MARGIN);
  });

  it("a start-aligned box at the right edge is narrowed, a centred one uses the smaller side", () => {
    expect(placeTip(rect(1100, 100), view, "start", "bottom").maxWidth).toBe(view.width - 1100 - TIP_MARGIN);
    // A control at the very edge: the narrowest box is moved inside instead.
    const edge = placeTip(rect(1262, 100), view, "start", "bottom");
    const [el, er] = extent(edge, 260);
    expect(el).toBeGreaterThanOrEqual(TIP_MARGIN);
    expect(er).toBeLessThanOrEqual(view.width - TIP_MARGIN);
    const centred = placeTip(rect(1262, 100), view, "center", "bottom");
    expect(centred.shiftX).toBe("-50%");
    const [l, r] = extent(centred, 260);
    expect(l).toBeGreaterThanOrEqual(TIP_MARGIN - 0.001);
    expect(r).toBeLessThanOrEqual(view.width - TIP_MARGIN + 0.001);
  });

  it("uses the full width where there is room", () => {
    for (const align of ["start", "center", "end"] as const) expect(placeTip(rect(600, 300), view, align, "bottom").maxWidth).toBe(TIP_MAX_WIDTH);
  });

  it("beside the control for side left, in its middle, and below it when there is no room", () => {
    const view = { width: 1000, height: 800 }, row = { left: 700, right: 1000, top: 300, bottom: 330 };
    expect(placeTip(row, view, "start", "left")).toEqual({ side: "left", left: 700 - TIP_GAP, top: 315, shiftX: "-100%", shiftY: "-50%", maxWidth: 260 });
    expect(placeTip({ ...row, left: 100 }, view, "start", "left")).toEqual(placeTip({ ...row, left: 100 }, view, "start", "bottom"));
  });

  it("goes below the control, above it for side top, and flips when the wanted side has no room", () => {
    const control = rect(400, 300);
    expect(placeTip(control, view, "center", "bottom")).toMatchObject({ side: "bottom", top: control.bottom + TIP_GAP, shiftY: "0" });
    expect(placeTip(control, view, "center", "top")).toMatchObject({ side: "top", top: control.top - TIP_GAP, shiftY: "-100%" });
    // A control in the timeline at the bottom of the window: below has no room, so a "bottom" tooltip goes above.
    expect(placeTip(rect(400, 770), view, "center", "bottom").side).toBe("top");
    // A control at the top edge with side top: goes below.
    expect(placeTip(rect(400, 4), view, "center", "top").side).toBe("bottom");
  });

  it("never gives a box less than 80 px, even in a tiny window", () => {
    expect(placeTip(rect(10, 10), { width: 120, height: 200 }, "end", "bottom").maxWidth).toBeGreaterThanOrEqual(80);
  });
});
