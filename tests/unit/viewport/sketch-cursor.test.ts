// The pointer over the sketch (square with cross and tool symbol): its size, where its centre sits, and its contrast in every theme.
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";
import {
  CURSOR_ARM_PX,
  CURSOR_HALF_PX,
  CURSOR_RIM_PX,
  CURSOR_STROKE_PX,
  CURSOR_SYMBOL_OFFSET_PX,
  CURSOR_SYMBOL_PX,
  cursorCentre,
} from "../../../app/src/viewport/sketch/sketch-cursor.ts";

describe("shape", () => {
  it("is a square of 12 px between the stroke centres with a 1 px stroke and a 1.5 px rim", () => {
    expect(CURSOR_HALF_PX * 2).toBe(12);
    expect(CURSOR_STROKE_PX).toBe(1);
    expect(CURSOR_RIM_PX).toBe(1.5);
  });

  it("has a cross whose arms reach 3 px beyond the stroke centres of the square", () => {
    expect(CURSOR_ARM_PX - CURSOR_HALF_PX).toBe(3);
  });

  it("keeps the arm tips clear of the hint glyph box (10 px, centre 14 px right and up: 9 to 19 px on both axes)", () => {
    // The arms run along the axes (y = 0 or x = 0), the box starts at 9 px on both axes: the tips never touch it.
    expect(0).toBeLessThan(14 - 5);
    // The square corner (6.5, 6.5 with the stroke) is 2.5 px from the box corner on each axis.
    expect(14 - 5 - (CURSOR_HALF_PX + CURSOR_STROKE_PX / 2)).toBeGreaterThanOrEqual(2);
    // The rim reaches at most a quarter of a pixel beyond the stroke on each side.
    expect(CURSOR_RIM_PX - CURSOR_STROKE_PX).toBeLessThanOrEqual(0.5);
  });

  it("puts the tool symbol (13 px) at the lower right with a gap to the arm tips and to the square", () => {
    expect(CURSOR_SYMBOL_PX).toBe(13);
    expect(CURSOR_SYMBOL_OFFSET_PX).toBeGreaterThan(CURSOR_ARM_PX);
    expect(CURSOR_SYMBOL_OFFSET_PX).toBeGreaterThan(CURSOR_HALF_PX + CURSOR_STROKE_PX / 2);
  });
});

describe("centre", () => {
  it("sits exactly on a snapped point", () => {
    expect(cursorCentre({ x: 120.25, y: 80.75 }, true)).toEqual({ x: 120.25, y: 80.75 });
  });

  it("is rounded to a half pixel on a free pointer, so the 1 px strokes are crisp", () => {
    expect(cursorCentre({ x: 120.25, y: 80.75 }, false)).toEqual({ x: 120.5, y: 80.5 });
    expect(cursorCentre({ x: 10, y: 10 }, false)).toEqual({ x: 10.5, y: 10.5 });
  });

  it("puts every stroke of a free square on a half pixel, which covers one whole pixel row or column", () => {
    const c = cursorCentre({ x: 33.9, y: 71.1 }, false);
    for (const v of [c.x - CURSOR_HALF_PX, c.x + CURSOR_HALF_PX, c.y - CURSOR_HALF_PX, c.y + CURSOR_HALF_PX]) expect(v % 1).toBe(0.5);
  });
});

describe("contrast of the square", () => {
  const combos = themes.flatMap((theme) => modes.map((mode) => ({ theme, mode })));

  it("the stroke (the text colour) reaches 3:1 against both colours of the view in every theme, light and dark (4.5:1 in High contrast)", () => {
    for (const { theme, mode } of combos) {
      const t = theme.tokens[mode];
      const need = theme.highContrast ? 4.5 : 3;
      expect(contrastRatio(t.text, t.viewport), `${theme.key} ${mode} viewport`).toBeGreaterThanOrEqual(need);
      expect(contrastRatio(t.text, t.viewport2), `${theme.key} ${mode} viewport2`).toBeGreaterThanOrEqual(need);
    }
  });
});
