// The colours of the analysis displays in every theme, light and dark: the comb lines keep their contrast against the view colours and
// the body faces they lie on, the colour bar of the window keeps its frame against its card, and the viewport style carries the lines.
import { describe, expect, it } from "vitest";
import { combColour, analysisStyle, worstContrast } from "../../../app/src/viewport/analysis-style.ts";
import { COMB_CANDIDATES } from "../../../app/src/theme/analysis-colours.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { themes, type Mode } from "../../../app/src/theme/themes.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";

const modes: readonly Mode[] = ["light", "dark"];

describe("the comb lines", () => {
  for (const theme of themes) {
    for (const mode of modes) {
      const target = theme.highContrast ? 4.5 : 3;
      it(`keep ${target}:1 against the view and the body faces: ${theme.key}, ${mode}`, () => {
        const { colour, backgrounds } = combColour(theme.key, mode);
        expect(backgrounds).toHaveLength(5);
        expect(worstContrast(colour, backgrounds)).toBeGreaterThanOrEqual(target);
        // The teeth and the envelope are drawn in that colour, solid.
        const style = analysisStyle(theme.key, mode);
        expect(style.combTooth).toMatchObject({ color: colour, dash: [] });
        expect(style.combEnvelope).toMatchObject({ color: colour, dash: [] });
        expect(style.combEnvelope.width).toBeGreaterThanOrEqual(style.combTooth.width);
        expect(style.combTooth.width).toBeGreaterThanOrEqual(1);
      });
    }
  }

  it("come from the candidates and the first readable one wins (the preferred colour is used wherever it is readable)", () => {
    const used = new Set<string>();
    for (const theme of themes) for (const mode of modes) used.add(combColour(theme.key, mode).colour);
    for (const colour of used) expect([...COMB_CANDIDATES.light, ...COMB_CANDIDATES.dark]).toContain(colour);
    expect(used.has(COMB_CANDIDATES.light[0]!) || used.has(COMB_CANDIDATES.dark[0]!)).toBe(true);
  });

  it("are part of the viewport style of every theme and mode", () => {
    for (const theme of themes) {
      for (const mode of modes) {
        const style = styleFromTheme(theme.key, mode);
        expect(style.analysis).toEqual(analysisStyle(theme.key, mode));
      }
    }
  });
});

describe("the colour bar of the window", () => {
  for (const theme of themes) {
    for (const mode of modes) {
      it(`has a frame that keeps its contrast against the card it floats on: ${theme.key}, ${mode}`, () => {
        const t = theme.tokens[mode];
        const target = theme.highContrast ? 4.5 : 3;
        // The bar is a frame (lineStrong) on the card (surface); the ticks and the words are text on the card.
        expect(contrastRatio(t.lineStrong, t.surface)).toBeGreaterThanOrEqual(target);
        expect(contrastRatio(t.text, t.surface)).toBeGreaterThanOrEqual(theme.highContrast ? 7 : 4.5);
        expect(contrastRatio(t.muted, t.surface)).toBeGreaterThanOrEqual(theme.highContrast ? 7 : 4.5);
      });
    }
  }
});
