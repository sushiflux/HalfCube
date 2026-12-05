// The contrast of the arrows and rings of the move command (decision E131, open point "axis colours over a body"): the lines take the colours of the axes
// exactly as the axis navigator has them (the theme tokens axisX / axisY / axisZ), and a narrow rim in the colour of the view runs on both sides of every
// arrow and ring. The meaning-bearing line is then next to the rim, not next to the body: the axis colour must reach 3:1 (4.5:1 in the high-contrast theme)
// against the rim, in all seven themes, light and dark. Without the rim some pairs against the body stay far below that (measured here and kept as the reason
// for the rim).
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { MOVE_HANDLE_PX } from "../../../app/src/viewport/move-handles.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";

const AXES = ["axisX", "axisY", "axisZ"] as const;

describe("the colours of the arrows and rings", () => {
  it("are the axis colours of the navigator in every theme and mode", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const tokens = getTheme(key).tokens[mode];
        const style = styleFromTheme(key, mode);
        for (const axis of AXES) expect(style.lines[axis].color, `${key} ${mode} ${axis}`).toBe(tokens[axis]);
      }
    }
  });

  it("reach 3:1 against the rim in the colour of the view (4.5:1 in high contrast), for all 42 combinations of theme, mode and axis", () => {
    let checked = 0;
    for (const key of themeKeys) {
      const theme = getTheme(key);
      const need = theme.highContrast ? 4.5 : 3;
      for (const mode of modes) {
        const tokens = theme.tokens[mode];
        const rim = styleFromTheme(key, mode).background;
        expect(rim, `${key} ${mode}`).toBe(tokens.viewport);
        for (const axis of AXES) {
          const colour = tokens[axis];
          expect(contrastRatio(colour, rim), `${key} ${mode} ${axis} against the rim`).toBeGreaterThanOrEqual(need);
          // The view is a gradient from `viewport` to `viewport2`: the other end counts as well.
          expect(contrastRatio(colour, tokens.viewport2), `${key} ${mode} ${axis} against the far end of the view`).toBeGreaterThanOrEqual(need);
          checked++;
        }
      }
    }
    expect(checked).toBe(42);
  });

  it("do not, without the rim, against the lit sides of a body: the worst pair is Farbsicher dark, axis Z, at 1.58:1", () => {
    const rows: { key: string; mode: string; axis: string; ratio: number }[] = [];
    for (const key of themeKeys) {
      for (const mode of modes) {
        const tokens = getTheme(key).tokens[mode];
        for (const axis of AXES) {
          const ratio = Math.min(contrastRatio(tokens[axis], tokens.faceTop), contrastRatio(tokens[axis], tokens.faceLeft), contrastRatio(tokens[axis], tokens.faceRight));
          rows.push({ key, mode, axis, ratio });
        }
      }
    }
    const worst = rows.reduce((a, b) => (b.ratio < a.ratio ? b : a));
    expect(worst).toMatchObject({ key: "farbsicher", mode: "dark", axis: "axisZ" });
    expect(worst.ratio).toBeCloseTo(1.58, 2);
    // Many pairs fall short without the rim: this is why it is there.
    expect(rows.filter((r) => r.ratio < 3).length).toBeGreaterThan(20);
  });

  it("have a rim that is wide enough to be seen (1.5 px on each side) and lines that are not thinner than the rim", () => {
    expect(MOVE_HANDLE_PX.rim).toBeGreaterThanOrEqual(1.5);
    expect(MOVE_HANDLE_PX.ringWidth).toBeGreaterThanOrEqual(MOVE_HANDLE_PX.rim);
    expect(MOVE_HANDLE_PX.arrowWidth).toBeGreaterThan(MOVE_HANDLE_PX.ringWidth);
  });
});
