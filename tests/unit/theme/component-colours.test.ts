// The colours of the components in every theme, light and dark: the lines stand out from every ground they lie on and from each other, they stay away from the
// colours that mean something, and what stands on the band of the active component stays readable.
import { describe, expect, it } from "vitest";
import { COMPONENT_COLOR_COUNT } from "../../../app/src/document/components.ts";
import { COMPONENT_COLOURS, componentBand, componentLine, componentPalette } from "../../../app/src/theme/component-colours.ts";
import { contrastRatio, parseHex } from "../../../app/src/theme/contrast.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";

/** OKLab distance times 100: about 2 is just visible side by side. */
function apart(a: string, b: string): number {
  const lab = (hex: string): [number, number, number] => {
    const [r, g, bl] = parseHex(hex).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(a), lab(b)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const numbers = Array.from({ length: COMPONENT_COLOURS }, (_, i) => i);

it("there are as many colours as the document has numbers", () => {
  expect(COMPONENT_COLOURS).toBe(COMPONENT_COLOR_COUNT);
});

describe.each(themes.flatMap((theme) => modes.map((mode) => ({ theme, mode, name: `${theme.key} ${mode}` }))))("$name", ({ theme, mode }) => {
  const tokens = theme.tokens[mode];
  const floor = theme.highContrast ? 4.5 : 3;
  const own = [...numbers, null];
  const lines = own.map((n) => componentLine(theme.key, mode, n));
  const grounds = own.flatMap((n) => {
    const band = componentBand(theme.key, mode, n);
    return [band.fill, band.hover];
  });

  it("has every colour", () => {
    const p = componentPalette(theme.key, mode);
    expect([p.lines.length, p.fills.length, p.hovers.length]).toEqual([COMPONENT_COLOURS, COMPONENT_COLOURS, COMPONENT_COLOURS]);
  });

  it("a line stands out from every ground it can lie on: the surfaces, the even band and every tinted band", () => {
    for (const line of lines) for (const ground of [tokens.surface, tokens.surface2, tokens.primarySoft, ...grounds]) expect(contrastRatio(line, ground), `${line} on ${ground}`).toBeGreaterThanOrEqual(floor);
  });

  it("what stands on a band keeps its contrast: names, quiet names, the circle and the sign of an error", () => {
    for (const ground of grounds) {
      expect(contrastRatio(tokens.text, ground), `text on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.muted, ground), `muted on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.primary, ground), `circle on ${ground}`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(tokens.error, ground), `error on ${ground}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("the colours can be told apart from each other and from the ones that mean something", () => {
    const colours = lines.slice(0, COMPONENT_COLOURS);
    const meaning = [tokens.error, tokens.warning, tokens.selection, tokens.hover, tokens.primary, tokens.destructive];
    colours.forEach((a, i) => {
      for (const b of colours.slice(i + 1)) expect(apart(a, b), `${a} and ${b}`).toBeGreaterThan(4);
      for (const b of meaning) expect(apart(a, b), `${a} and ${b}`).toBeGreaterThan(4);
    });
  });

  it("a chosen row and a row under the pointer can be told from the band", () => {
    for (const n of own) {
      const { fill, hover } = componentBand(theme.key, mode, n);
      expect(apart(fill, tokens.surface), `${fill} and the surface`).toBeGreaterThan(2);
      expect(apart(fill, hover), `${fill} and ${hover}`).toBeGreaterThan(1.4);
    }
  });
});
