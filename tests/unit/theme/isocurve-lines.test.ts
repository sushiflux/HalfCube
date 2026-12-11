// The line kinds of the isocurves (isocurveU: lines along u, isocurveV: lines along v): a colour, a weight and a dash pattern in every theme and mode, a colour
// that reads on the view and on every face colour of a body (3:1, 4.5:1 in the High contrast theme), two colours that are told apart by their hue, and the
// custom properties the stylesheet and the properties panel read.
import { describe, expect, it } from "vitest";
import { contrastPairs, contrastRatio, evaluatePairs, parseHex } from "../../../app/src/theme/contrast.ts";
import { buildThemeCss, colourVar, dashVar, weightVar } from "../../../app/src/theme/css.ts";
import { lineTypeNames, modes, themes } from "../../../app/src/theme/themes.ts";

const KINDS = ["isocurveU", "isocurveV"] as const;

function hue([r, g, b]: [number, number, number]): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const hueGap = (a: string, b: string): number => {
  const d = Math.abs(hue(parseHex(a)) - hue(parseHex(b)));
  return Math.min(d, 360 - d);
};

describe("the line kinds of the isocurves", () => {
  it("are in the list of adjustable lines, after the lines of the bodies' hidden edges and with their own weight", () => {
    for (const kind of KINDS) expect(lineTypeNames).toContain(kind);
    for (const theme of themes) {
      for (const kind of KINDS) {
        expect(theme.weights[kind]).toBeGreaterThan(0);
        expect(theme.weights[kind]).toBeLessThanOrEqual(theme.weights.bodyEdge);
        expect(theme.dashes[kind]).toBe("");
      }
    }
  });

  it.each(themes.flatMap((t) => modes.map((m) => [t.key, m] as const)))("%s %s: both colours read on the view and on the three face colours of a body", (key, mode) => {
    const theme = themes.find((t) => t.key === key)!;
    const tokens = theme.tokens[mode];
    const target = theme.highContrast ? 4.5 : 3;
    for (const kind of KINDS) {
      for (const bg of [tokens.viewport, tokens.viewport2, tokens.faceTop, tokens.faceLeft, tokens.faceRight]) expect(contrastRatio(tokens[kind], bg)).toBeGreaterThanOrEqual(target);
    }
  });

  it.each(themes.flatMap((t) => modes.map((m) => [t.key, m] as const)))("%s %s: the two directions differ in hue, not only in lightness", (key, mode) => {
    const tokens = themes.find((t) => t.key === key)!.tokens[mode];
    expect(hueGap(tokens.isocurveU, tokens.isocurveV)).toBeGreaterThan(90);
  });

  it("are held to the contrast list in every theme and mode (the pairs of the list pass)", () => {
    const ids = contrastPairs.filter((p) => p.fg === "isocurveU" || p.fg === "isocurveV").map((p) => p.id);
    expect(ids).toHaveLength(2);
    for (const theme of themes) {
      for (const mode of modes) {
        const results = evaluatePairs(theme, mode).filter((r) => ids.includes(r.pair.id));
        expect(results).toHaveLength(2);
        for (const r of results) expect([theme.key, mode, r.pair.id, r.pass]).toEqual([theme.key, mode, r.pair.id, true]);
      }
    }
  });

  it("reach the stylesheet as a colour, a weight and a dash per theme and mode", () => {
    const css = buildThemeCss();
    for (const kind of KINDS) {
      for (const name of [colourVar(kind), weightVar(kind), dashVar(kind)]) expect(css.split(`${name}:`).length - 1).toBeGreaterThanOrEqual(themes.length * modes.length);
    }
    expect(colourVar("isocurveU")).toBe("--c-isocurve-u");
    expect(colourVar("isocurveV")).toBe("--c-isocurve-v");
  });
});
