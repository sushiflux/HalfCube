// The fixed colours of the symbols that carry colours of their own (the four paint dabs of the appearance symbol with their rims, and the strip of
// the overlap symbol): they reach the stylesheet as custom properties of the two modes, are the same in all seven themes, and keep their contrast on
// every surface a toolbar symbol sits on in all 14 theme and mode pairs, also as a person with red-green colour blindness sees them.
import { describe, expect, it } from "vitest";
import { contrastRatio, evaluatePairs, luminance, mixOverSurface, parseHex } from "../../../app/src/theme/contrast.ts";
import { buildThemeCss, colourVar } from "../../../app/src/theme/css.ts";
import { modes, symbolColourNames, symbolColours, themes, type Mode, type SymbolColourName } from "../../../app/src/theme/themes.ts";

const GROUNDS = ["surface", "surface2", "bg", "primarySoft"] as const;
const RIMS = [
  ["palRed", "palRedRim"],
  ["palYellow", "palYellowRim"],
  ["palGreen", "palGreenRim"],
  ["palBlue", "palBlueRim"],
] as const;

describe("symbol colours: the data", () => {
  it("has every colour in light and dark as #rrggbb", () => {
    for (const mode of modes) for (const name of symbolColourNames) expect(symbolColours[mode][name], `${mode}.${name}`).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("gives every colour a name that becomes the custom property the symbols use", () => {
    expect(symbolColourNames.map(colourVar)).toEqual([
      "--c-pal-red", "--c-pal-yellow", "--c-pal-green", "--c-pal-blue", "--c-pal-red-rim", "--c-pal-yellow-rim", "--c-pal-green-rim", "--c-pal-blue-rim", "--c-overlap",
    ]);
  });
});

describe("symbol colours: the stylesheet", () => {
  const css = buildThemeCss();
  const body = (selector: string): string => {
    const start = css.indexOf(`${selector} {`);
    expect(start).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("\n}\n", start));
  };

  it("sets them once per mode, next to the wordmark colours, for every theme alike", () => {
    for (const mode of modes) {
      const block = body(`:root[data-mode="${mode}"]`);
      for (const name of symbolColourNames) expect(block).toContain(`${colourVar(name)}: ${symbolColours[mode][name]};`);
    }
  });

  it("also sets them in the fallback before a theme is chosen, and never inside a theme block", () => {
    expect(body(":root:not([data-theme])")).toContain(`--c-overlap: ${symbolColours.light.overlap};`);
    expect(css).toContain(`    --c-overlap: ${symbolColours.dark.overlap};`);
    for (const theme of themes) for (const mode of modes) expect(body(`:root[data-theme="${theme.key}"][data-mode="${mode}"]`)).not.toContain("--c-pal-");
    for (const theme of themes) for (const mode of modes) expect(body(`:root[data-theme="${theme.key}"][data-mode="${mode}"]`)).not.toContain("--c-overlap");
  });
});

describe("symbol colours: contrast in every theme", () => {
  it("keeps the overlap strip at 3:1 against the toolbar, its hover and selected surfaces and the background (4.5:1 in High contrast), 14 pairs", () => {
    let lowest = Infinity;
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        for (const ground of GROUNDS) {
          const ratio = contrastRatio(symbolColours[mode].overlap, t[ground]);
          lowest = Math.min(lowest, ratio);
          expect(ratio, `${theme.key} ${mode} overlap on ${ground}`).toBeGreaterThanOrEqual(theme.highContrast ? 4.5 : 3);
        }
      }
    }
    expect(lowest).toBeGreaterThanOrEqual(4);
  });

  it("keeps every dab's rim at 3:1 on the same surfaces, also under the faint tint of the symbol, and enters them in the contrast list", () => {
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        for (const [, rim] of RIMS) {
          for (const ground of GROUNDS) {
            const tinted = mixOverSurface(t.text, t[ground], 0.07);
            expect(contrastRatio(symbolColours[mode][rim], t[ground]), `${theme.key} ${mode} ${rim} on ${ground}`).toBeGreaterThanOrEqual(3);
            expect(contrastRatio(symbolColours[mode][rim], tinted), `${theme.key} ${mode} ${rim} on tinted ${ground}`).toBeGreaterThanOrEqual(3);
          }
        }
        const results = evaluatePairs(theme, mode).filter((r) => ["u18", "u19", "u20", "u21", "u22"].includes(r.pair.id));
        expect(results.map((r) => r.pair.id)).toEqual(["u18", "u19", "u20", "u21", "u22"]);
        expect(results.filter((r) => !r.pass).map((r) => r.pair.id), `${theme.key} ${mode}`).toEqual([]);
      }
    }
  });

  // Viénot, Brettel and Mollon (1999): the loss of the L cones (protan) or the M cones (deutan), in linear sRGB.
  const MATRIX = {
    normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    protan: [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]],
    deutan: [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]],
  } as const;
  const linear = (v: number): number => (v / 255 <= 0.04045 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4));
  const seenLuminance = (hex: string, vision: keyof typeof MATRIX): number => {
    const c = parseHex(hex).map(linear);
    const [r, g, b] = MATRIX[vision].map((row) => row[0] * c[0]! + row[1] * c[1]! + row[2] * c[2]!);
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

  it("keeps neighbouring dabs apart by lightness alone (1.25:1), for normal sight, protan and deutan", () => {
    for (const mode of modes) {
      const fills: SymbolColourName[] = ["palRed", "palYellow", "palGreen", "palBlue"];
      for (const vision of ["normal", "protan", "deutan"] as const) {
        for (let i = 0; i + 1 < fills.length; i++) {
          const a = seenLuminance(symbolColours[mode][fills[i]!], vision);
          const b = seenLuminance(symbolColours[mode][fills[i + 1]!], vision);
          expect(ratio(a, b), `${mode} ${vision} ${fills[i]} next to ${fills[i + 1]}`).toBeGreaterThanOrEqual(1.25);
        }
      }
    }
  });

  it("keeps the overlap strip clear of every surface by lightness for protan and deutan sight, in every theme including the colour-blind-safe one", () => {
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        for (const vision of ["protan", "deutan"] as const) {
          for (const ground of GROUNDS) {
            expect(ratio(seenLuminance(symbolColours[mode].overlap, vision), luminance(t[ground])), `${theme.key} ${mode} ${vision} on ${ground}`).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });

  it("is one red per mode: a dark one in light mode, a light one in dark mode", () => {
    const modeOf = (mode: Mode): number => luminance(symbolColours[mode].overlap);
    expect(modeOf("light")).toBeLessThan(0.2);
    expect(modeOf("dark")).toBeGreaterThan(0.3);
  });
});
