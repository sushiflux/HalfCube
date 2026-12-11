// The look of hovering and selecting (colour tint plus a rim): the line stays readable on brass, copper, black and white (and a few more) in all seven
// themes, light and dark, for the selection and the hover colour. Readable means at least 3:1 against the body once the rim is drawn.
import { describe, expect, it } from "vitest";
import { modes, themes } from "../../../app/src/theme/themes.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { chooseRims, contrastToBody, faceColours, litColour, MIN_VISIBLE_CONTRAST, RIM_DARK, RIM_LIGHT, rimColour, visibleContrast } from "../../../app/src/viewport/selection-rim.ts";

const BODIES: readonly (readonly [string, string])[] = [
  ["Messing", "#c8a23a"],
  ["Kupfer", "#b8693d"],
  ["Schwarz", "#26272b"],
  ["Weiß", "#ecece8"],
  ["Aluminium", "#b9bec6"],
  ["Rot", "#c0392b"],
  ["Grau", "#8a9099"],
];

describe("the rim of a hovered or selected line", () => {
  for (const [name, body] of BODIES) {
    it(`keeps the line at ${MIN_VISIBLE_CONTRAST}:1 on ${name} in every theme, mode and state`, () => {
      let worst = Infinity;
      for (const theme of themes) {
        for (const mode of modes) {
          for (const state of ["selection", "hover"] as const) {
            const line = theme.tokens[mode][state];
            const seen = visibleContrast(line, body);
            worst = Math.min(worst, seen);
            expect(seen, `${theme.key}/${mode}/${state} on ${name}`).toBeGreaterThanOrEqual(MIN_VISIBLE_CONTRAST);
          }
        }
      }
      expect(worst).toBeGreaterThanOrEqual(MIN_VISIBLE_CONTRAST);
    });
  }

  it("uses the theme's own colour for the line and only a black or white ring around it", () => {
    for (const rim of [RIM_DARK, RIM_LIGHT]) expect([RIM_DARK, RIM_LIGHT]).toContain(rim);
    for (const [, body] of BODIES) for (const theme of themes) {
      const line = theme.tokens.light.selection;
      expect([RIM_DARK, RIM_LIGHT]).toContain(rimColour(line, body));
      for (const rim of chooseRims(line, body).rims) expect([RIM_DARK, RIM_LIGHT]).toContain(rim.color);
    }
  });

  it("draws a second ring only when one cannot hold the line, and the inner one then differs from the outer", () => {
    for (const [, body] of BODIES) for (const theme of themes) for (const mode of modes) {
      const choice = chooseRims(theme.tokens[mode].selection, body);
      expect(choice.rims.length).toBe(choice.double ? 2 : 1);
      // The rings are sorted from the widest to the narrowest and a pair differs in colour; a single ring has nothing to differ from.
      const [outer, inner] = [choice.rims[0]!, choice.rims.at(-1)!];
      expect(outer.extraWidth >= inner.extraWidth).toBe(true);
      expect(choice.double ? outer.color !== inner.color : outer === inner).toBe(true);
    }
  });

  it("measures against three lit levels of the body, from shade to highlight", () => {
    const colours = faceColours("#c8a23a");
    expect(colours).toHaveLength(3);
    expect(contrastRatio(colours[0]!, colours[2]!)).toBeGreaterThan(1.3);
    expect(litColour("#c8a23a", 0.5)).not.toBe(litColour("#c8a23a", 0.95));
    expect(contrastToBody("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
});
