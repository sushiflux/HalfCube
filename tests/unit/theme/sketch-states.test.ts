// The colours of the three solver states of a sketch: under-constrained (a light red), fully constrained (green, or the blue of the
// setting) and over-constrained (a stronger, heavier red). The under colour has to read against the view (also on its own area fill and
// inner band), and stay apart from the conflict colour, selection, hover, the error colour and both fully-constrained colours, in every
// theme and mode. Farbsicher also has to keep them apart for the three kinds of colour blindness (simulated, Machado et al. 2009).
import { describe, expect, it } from "vitest";
import { contrastRatio, parseHex } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { BAND_OPACITY, bandColour, blend } from "../../../app/src/viewport/sketch/band-colour.ts";
import { PROFILE_FILL_OPACITY } from "../../../app/src/viewport/sketch/three-profile-fill.ts";

const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const lab = (rgb: readonly number[]): [number, number, number] => {
  const [r, g, bl] = rgb.map(lin) as [number, number, number];
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};
const distance = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
/** CIE76 colour distance; below 20 two colours count as colliding (the same measure as the blue test). */
const deltaE = (a: string, b: string): number => distance(lab(parseHex(a)), lab(parseHex(b)));
const chroma = (hex: string): number => {
  const [, a, b] = lab(parseHex(hex));
  return Math.hypot(a, b);
};

const MATRIX = {
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
} as const;
const simulate = (hex: string, kind: keyof typeof MATRIX): number[] => {
  const l = parseHex(hex).map(lin);
  const encode = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.4) - 0.055);
  return MATRIX[kind].map((row) => encode(row[0] * l[0]! + row[1] * l[1]! + row[2] * l[2]!));
};
const deltaESimulated = (a: string, b: string, kind: keyof typeof MATRIX): number => distance(lab(simulate(a, kind)), lab(simulate(b, kind)));

const COLLISION = 20;
const combos = themeKeys.flatMap((key) => modes.map((mode) => [key, mode] as const));

describe("the under-constrained colour (a light red)", () => {
  it.each(combos)("%s %s: it has 3:1 against both view colours (4.5:1 in Hoher Kontrast), also on its own 25 % fill and on its band", (key, mode) => {
    const theme = getTheme(key);
    const t = theme.tokens[mode];
    const need = theme.highContrast ? 4.5 : 3;
    const band = bandColour(t.sketchUnder, [t.viewport, t.viewport2], theme.highContrast);
    for (const ground of [t.viewport, t.viewport2]) {
      expect(contrastRatio(t.sketchUnder, ground), `view ${ground}`).toBeGreaterThanOrEqual(need);
      expect(contrastRatio(t.sketchUnder, blend(t.sketchUnder, ground, PROFILE_FILL_OPACITY)), `fill on ${ground}`).toBeGreaterThanOrEqual(need);
      expect(contrastRatio(t.sketchUnder, blend(band, ground, BAND_OPACITY)), `band on ${ground}`).toBeGreaterThanOrEqual(need);
    }
    // The palette's sample sits on the surface colour.
    expect(contrastRatio(t.sketchUnder, t.surface)).toBeGreaterThanOrEqual(need);
  });

  it.each(combos)("%s %s: it is not mistaken for conflict, selection, hover, error or either fully constrained colour (distance 20 or more)", (key, mode) => {
    const t = getTheme(key).tokens[mode];
    const refs = { sketchOver: t.sketchOver, selection: t.selection, hover: t.hover, error: t.error, sketchFull: t.sketchFull, sketchFullBlue: t.sketchFullBlue };
    const collisions = Object.entries(refs)
      .map(([name, colour]) => [name, deltaE(t.sketchUnder, colour)] as const)
      .filter(([, d]) => d < COLLISION)
      .map(([name, d]) => `${name} ${d.toFixed(1)}`);
    expect(collisions).toEqual([]);
  });

  it.each(combos)("%s %s: the conflict colour is the stronger one: more saturated (not in Farbsicher, where violet differs by hue), 25 apart, and drawn heavier", (key, mode) => {
    const theme = getTheme(key);
    const t = theme.tokens[mode];
    expect(deltaE(t.sketchOver, t.sketchUnder)).toBeGreaterThanOrEqual(25);
    // Farbsicher tells the two apart by hue (violet against vermillion), so the saturation margin does not apply there.
    const margin = theme.colourSafe ? -Infinity : 8;
    expect(chroma(t.sketchOver) - chroma(t.sketchUnder)).toBeGreaterThanOrEqual(margin);
    expect(theme.weights.sketchOver).toBeGreaterThan(theme.weights.sketchUnder);
    expect(theme.dashes.sketchUnder).toBe("");
  });

  it.each(modes)("the under-constrained lines are red in every theme except Farbsicher (%s)", (mode) => {
    for (const key of themeKeys.filter((k) => k !== "farbsicher")) {
      const [r, g, b] = parseHex(getTheme(key).tokens[mode].sketchUnder);
      expect(r, `${key} red leads over green`).toBeGreaterThan(g);
      expect(r, `${key} red leads over blue`).toBeGreaterThan(b);
    }
  });
});

describe("Farbsicher: under-constrained, fully constrained and conflict stay apart for colour blindness", () => {
  it.each(modes)("%s: vermillion against bluish green and violet, 15 or more apart for protanopia, deuteranopia and tritanopia", (mode) => {
    const t = getTheme("farbsicher").tokens[mode];
    for (const kind of ["protan", "deutan", "tritan"] as const) {
      expect(deltaESimulated(t.sketchUnder, t.sketchFull, kind), `under / full, ${kind}`).toBeGreaterThanOrEqual(15);
      expect(deltaESimulated(t.sketchUnder, t.sketchOver, kind), `under / conflict, ${kind}`).toBeGreaterThanOrEqual(15);
    }
  });

  it.each(modes)("%s: the fully constrained green keeps 3:1 on both view colours, its fill and its band", (mode) => {
    const theme = getTheme("farbsicher");
    const t = theme.tokens[mode];
    const band = bandColour(t.sketchFull, [t.viewport, t.viewport2], theme.highContrast);
    for (const ground of [t.viewport, t.viewport2]) {
      expect(contrastRatio(t.sketchFull, ground)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t.sketchFull, blend(t.sketchFull, ground, PROFILE_FILL_OPACITY))).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t.sketchFull, blend(band, ground, BAND_OPACITY))).toBeGreaterThanOrEqual(3);
    }
  });
});
