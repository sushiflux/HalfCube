// The two colours of the accessibility display, the same in every theme: they differ in lightness as well as in hue (so also in greyscale and for the usual
// kinds of colour blindness) and stay clear of the surface, the 3D view and the background of all themes in light and dark.
import { describe, expect, it } from "vitest";
import { ACCESSIBILITY_COLOURS } from "../../../app/src/theme/analysis-colours.ts";
import { contrastRatio, parseHex } from "../../../app/src/theme/contrast.ts";
import { themes, modes } from "../../../app/src/theme/themes.ts";

const { free, covered } = ACCESSIBILITY_COLOURS;

// Colour-vision simulations on linear RGB (the matrices of Machado, Oliveira and Fernandes, full severity).
const MATRICES = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
} as const;
const toLinear = (c: number): number => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const toByte = (v: number): number => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
};
function simulate(hex: string, m: readonly (readonly number[])[]): string {
  const lin = parseHex(hex).map(toLinear);
  const out = m.map((row) => row.reduce((sum, k, i) => sum + k * lin[i]!, 0));
  return `#${out.map((v) => toByte(v).toString(16).padStart(2, "0")).join("")}`;
}

describe("the colours of the accessibility display", () => {
  it("are 3:1 apart in lightness, so they are told apart in greyscale", () => {
    expect(contrastRatio(free, covered)).toBeGreaterThanOrEqual(3);
  });

  for (const [kind, matrix] of Object.entries(MATRICES)) {
    it(`stay at least 2.5:1 apart for ${kind}`, () => {
      expect(contrastRatio(simulate(free, matrix), simulate(covered, matrix))).toBeGreaterThanOrEqual(2.5);
    });
  }

  for (const theme of themes) {
    for (const mode of modes) {
      it(`keep at least 1.5:1 against the surface, the view and the background: ${theme.key}, ${mode}`, () => {
        const t = theme.tokens[mode];
        for (const background of [t.surface, t.bg, t.viewport, t.viewport2]) {
          expect(contrastRatio(free, background)).toBeGreaterThanOrEqual(1.5);
          expect(contrastRatio(covered, background)).toBeGreaterThanOrEqual(1.5);
        }
      });
    }
  }
});
