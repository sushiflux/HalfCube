// The warning colour (--c-warning): a step that built with a remark has its own colour, in all seven themes in light and dark. Its contrast on the
// surfaces it sits on is the pair t26 of contrast.ts (checked for every theme by themes.test.ts); this file holds what contrast cannot say: that it
// is a colour of its own, apart from the error, the selection and the fully constrained sketch (both of its settings), and that the stylesheet has it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastPairs } from "../../../app/src/theme/contrast.ts";
import { modes, themes, type ColourTokenName } from "../../../app/src/theme/themes.ts";

const lin = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

/** CIE L*a*b* of a #rrggbb colour (D65), for a distance that follows what the eye sees. */
function lab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIE76 colour difference: about 2 is the least a trained eye sees side by side, 30 is clearly another colour. */
const distance = (a: string, b: string): number => {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

const APART: readonly ColourTokenName[] = ["error", "selection", "sketchFull", "sketchFullBlue"];

describe("the warning colour", () => {
  it("is a hex colour in every theme and mode, and differs between light and dark", () => {
    for (const theme of themes) {
      for (const mode of modes) expect(theme.tokens[mode].warning, `${theme.key} ${mode}`).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.tokens.light.warning).not.toBe(theme.tokens.dark.warning);
    }
  });

  it("is a colour of its own: at least 30 apart (CIE76) from the error, the selection and both colours of the fully constrained sketch", () => {
    const close: string[] = [];
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        for (const other of APART) if (distance(t.warning, t[other]) < 30) close.push(`${theme.key} ${mode} against ${other}: ${distance(t.warning, t[other]).toFixed(1)}`);
      }
    }
    expect(close).toEqual([]);
  });

  it("is held to the text contrast on the surface, the background, the hover and the selected surface and in the view (4.5:1, 7:1 in High contrast)", () => {
    const pair = contrastPairs.find((p) => p.id === "t26");
    expect(pair).toMatchObject({ kind: "text", bgs: ["surface", "bg", "surface2", "primarySoft", "viewport", "viewport2"] });
  });

  it("is in the stylesheet of all 14 blocks and the two fallback blocks, and reaches the utility classes", () => {
    const css = readFileSync(join(import.meta.dirname, "../../../app/src/theme/themes.generated.css"), "utf8");
    expect(css.match(/--c-warning: #[0-9a-f]{6};/g)?.length).toBe(16);
    const base = readFileSync(join(import.meta.dirname, "../../../app/src/index.css"), "utf8");
    expect(base).toContain("--color-warning: var(--c-warning);");
  });
});
