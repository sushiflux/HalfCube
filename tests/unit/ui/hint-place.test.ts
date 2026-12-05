import { describe, expect, it } from "vitest";
import { HINT_GAP, HINT_MIN_BAND, placeHint } from "../../../app/src/ui/feature-dialog/hint-place.ts";

// The dialog stands at left 14 px and is 372 px wide; the controls (Home column plus axis navigator) are about 170 px wide at the top right.
const DIALOG_RIGHT = 14 + 372;
const controlsOf = (viewWidth: number) => ({ left: viewWidth - 12 - 170, bottom: 12 + 128 });

describe("placeHint", () => {
  it("keeps the card centred in the view while no dialog is open", () => {
    expect(placeHint({ viewWidth: 900, dialogRight: null, controls: controlsOf(900) })).toBeNull();
  });

  // View widths: 708 = a 960 px window minus the 252 px browser tree, 1000 / 1160 = the 1280 and 1440 px windows minus the tree, 1920 = full HD.
  it.each([708, 760, 900, 1000, 1160, 1500, 1640])("never reaches into the dialog or the controls at a view width of %i px", (viewWidth) => {
    const controls = controlsOf(viewWidth);
    const place = placeHint({ viewWidth, dialogRight: DIALOG_RIGHT, controls });
    expect(place, "a place beside the dialog").not.toBeNull();
    if (!place) return;
    expect(place.left).toBeGreaterThanOrEqual(DIALOG_RIGHT + HINT_GAP);
    const right = viewWidth - place.right;
    expect(right).toBeGreaterThan(place.left + HINT_MIN_BAND - 1);
    expect(right, "stays inside the view").toBeLessThanOrEqual(viewWidth);
    // Either the band ends before the controls or the card lies below them.
    const clear = right <= controls.left - HINT_GAP || (place.top !== undefined && place.top >= controls.bottom);
    expect(clear).toBe(true);
  });

  it("goes under the controls where the band beside them is too narrow", () => {
    const place = placeHint({ viewWidth: 708, dialogRight: DIALOG_RIGHT, controls: controlsOf(708) });
    expect(place?.top).toBeGreaterThanOrEqual(controlsOf(708).bottom);
  });

  it("stays in the top row where the band is wide enough", () => {
    const place = placeHint({ viewWidth: 1160, dialogRight: DIALOG_RIGHT, controls: controlsOf(1160) });
    expect(place?.top).toBeUndefined();
  });

  it("uses the whole width to the right of the dialog when there are no controls", () => {
    const place = placeHint({ viewWidth: 708, dialogRight: DIALOG_RIGHT, controls: null });
    expect(place).toEqual({ left: DIALOG_RIGHT + HINT_GAP, right: 12 });
  });
});
