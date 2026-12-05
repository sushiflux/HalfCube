import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dashPasses, lineKinds, parseDash, styleFromTheme } from "../../../app/src/viewport/style.ts";
import { getTheme, lineTypeNames, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";

describe("dash patterns", () => {
  it("parses the token strings", () => {
    expect(parseDash("")).toEqual([]);
    expect(parseDash("none")).toEqual([]);
    expect(parseDash("8 5")).toEqual([8, 5]);
    expect(parseDash("14 4 3 4")).toEqual([14, 4, 3, 4]);
    expect(parseDash("1.5 4")).toEqual([1.5, 4]);
    expect(parseDash("5")).toEqual([5, 5]);
    expect(parseDash("0 3 x 4")).toEqual([3, 4]);
  });

  it("a plain dash and gap is one pass", () => {
    expect(dashPasses([8, 5])).toEqual([{ dash: 8, gap: 5, offset: 0 }]);
  });

  it("a dash-dot pattern is one pass per dash, each shifted to its place in the period", () => {
    // "14 4 3 4": period 25; the long dash at 0..14, the short one at 18..21
    expect(dashPasses([14, 4, 3, 4])).toEqual([
      { dash: 14, gap: 11, offset: 0 },
      { dash: 3, gap: 22, offset: 7 },
    ]);
  });

  it("every pass, drawn with its offset, covers exactly its dash of the pattern", () => {
    // The line material shows a pixel where (distance + offset) mod period < dash.
    const pattern = [14, 4, 3, 4];
    const passes = dashPasses(pattern);
    const period = 25;
    const covered = (d: number) => passes.some((p) => (((d + p.offset) % period) + period) % period < p.dash);
    const expected = (d: number) => {
      const t = d % period;
      return t < 14 || (t >= 18 && t < 21);
    };
    for (let d = 0; d < 100; d += 0.25) expect(covered(d), `at ${d}`).toBe(expected(d));
  });

  it("no pattern, no passes", () => {
    expect(dashPasses([])).toEqual([]);
  });
});

describe("style from the theme tokens", () => {
  it("gives every line kind a colour, weight and dash pattern, for all seven themes in light and dark", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const style = styleFromTheme(key, mode);
        const theme = getTheme(key);
        const tokens = theme.tokens[mode];
        for (const kind of lineTypeNames) {
          const line = style.lines[kind];
          expect(line.color, `${key}/${mode}/${kind}`).toBe((tokens as Record<string, string>)[kind]);
          expect(line.color).toMatch(/^#[0-9a-f]{6}$/);
          expect(line.width).toBe(theme.weights[kind]);
          expect(line.width).toBeGreaterThan(0);
          expect(line.dash).toEqual(parseDash(theme.dashes[kind]));
        }
        expect(style.background).toBe(tokens.viewport);
        expect(style.body).toEqual({ top: tokens.faceTop, left: tokens.faceLeft, right: tokens.faceRight });
        expect(style.opacity).toEqual(theme.opacity);
      }
    }
  });

  it("covers the same line kinds as the theme", () => {
    expect([...lineKinds]).toEqual([...lineTypeNames]);
  });

  it("light and dark differ (the view really follows the mode)", () => {
    for (const key of themeKeys) {
      expect(styleFromTheme(key, "light").background).not.toBe(styleFromTheme(key, "dark").background);
      expect(styleFromTheme(key, "light").lines.sketchFull.color).not.toBe(styleFromTheme(key, "dark").lines.sketchFull.color);
    }
  });

  it("the three constraint states of a sketch line can be told apart in every theme: under and fully constrained differ in colour or dashes, over-constrained in colour", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const l = styleFromTheme(key, mode).lines;
        const underVsFull = l.sketchUnder.color !== l.sketchFull.color || l.sketchUnder.dash.join() !== l.sketchFull.dash.join();
        expect(underVsFull, `${key}/${mode}`).toBe(true);
        expect(l.sketchOver.color, `${key}/${mode}`).not.toBe(l.sketchFull.color);
        expect(l.sketchOver.color, `${key}/${mode}`).not.toBe(l.sketchUnder.color);
      }
    }
  });
});

describe("the extrude command: preview, profiles and arrow", () => {
  const all = themeKeys.flatMap((key) => modes.map((mode) => ({ key, mode, style: styleFromTheme(key, mode), tokens: getTheme(key).tokens[mode] })));

  it("the preview edge reads at 3:1 over the view colour and over the lit top of a body, in every theme and mode", () => {
    for (const { key, mode, style, tokens } of all) {
      expect(contrastRatio(style.preview.edge.color, style.background), `${key}/${mode} over the view`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(style.preview.edge.color, tokens.faceTop), `${key}/${mode} over the body`).toBeGreaterThanOrEqual(3);
      expect(style.preview.edge.dash.length, "dashed: tells a preview from a body").toBeGreaterThanOrEqual(2);
      expect(style.preview.fillOpacity).toBeGreaterThan(0.15);
      expect(style.preview.fillOpacity).toBeLessThan(0.7);
    }
  });

  it("the outline of a copy left out of a pattern reads at 3:1 over the view colour and over the lit top of a body, in every theme and mode, and is finer than the preview edge", () => {
    for (const { key, mode, style, tokens } of all) {
      const outline = style.preview.outlineEdge;
      expect(contrastRatio(outline.color, style.background), `${key}/${mode} over the view`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(outline.color, tokens.faceTop), `${key}/${mode} over the body`).toBeGreaterThanOrEqual(3);
      // No new colour: the preview's own, at its weight; only the dash tells the outline from the edge of a copy that is made.
      expect(outline.color).toBe(style.preview.edge.color);
      expect(outline.width).toBe(style.preview.edge.width);
      expect(outline.dash.length).toBeGreaterThanOrEqual(2);
      expect(outline.dash[0]!, "finer: shorter dashes").toBeLessThan(style.preview.edge.dash[0]!);
    }
  });

  it("the preview has its own look: its colour is the theme's primary colour, not a body colour", () => {
    for (const { key, mode, style, tokens } of all) {
      expect(style.preview.fill, `${key}/${mode}`).toBe(tokens.primary);
      expect(style.preview.fill).not.toBe(tokens.faceTop);
    }
  });

  it("the three states of a profile differ: stronger and in other colours from rest to hover to selected, with an outline for the last two", () => {
    for (const { key, mode, style } of all) {
      const { rest, hover, selected } = style.profile;
      expect(rest.opacity, `${key}/${mode}`).toBeLessThan(hover.opacity);
      expect(hover.opacity).toBeLessThan(selected.opacity);
      expect(hover.opacity - rest.opacity).toBeGreaterThanOrEqual(0.1);
      expect(selected.opacity - hover.opacity).toBeGreaterThanOrEqual(0.1);
      expect(hover.color).not.toBe(selected.color);
      expect(hover.outline.width).toBeLessThan(selected.outline.width);
      expect(hover.outline.color).toBe(style.lines.hover.color);
      expect(selected.outline.color).toBe(style.lines.selection.color);
    }
  });

  it("the outlines of hover and selection and the arrow read at 3:1 over the view colour, in every theme and mode", () => {
    for (const { key, mode, style } of all) {
      for (const [what, colour] of [["hover outline", style.profile.hover.outline.color], ["selected outline", style.profile.selected.outline.color], ["arrow", style.handle.color], ["arrow hovered", style.handle.hoverColor]] as const) {
        expect(contrastRatio(colour, style.background), `${key}/${mode} ${what}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("the arrow at rest and hovered differ in colour, and its head has a usable size", () => {
    for (const { key, mode, style } of all) {
      expect(style.handle.color, `${key}/${mode}`).not.toBe(style.handle.hoverColor);
      expect(style.handle.headLengthPx).toBeGreaterThanOrEqual(12);
      expect(style.handle.headRadiusPx).toBeGreaterThanOrEqual(5);
    }
  });
});

describe("the renderer owns no colour", () => {
  const dir = join(__dirname, "../../../app/src/viewport");
  // Every TypeScript file of the 3D view and of the sketch layer. Left out: the HTML axis navigator's model, which picks black or white
  // text by contrast (arithmetic towards the two ends, not a look of its own).
  const notRenderer = new Set(["navigator-model.ts"]);
  const rendererFiles = [
    ...readdirSync(dir).filter((f) => f.endsWith(".ts") && !notRenderer.has(f)),
    ...readdirSync(join(dir, "sketch")).filter((f) => f.endsWith(".ts")).map((f) => `sketch/${f}`),
  ];
  // The fully-constrained colour choice of the settings dialog is called "green" or "blue": option names, not colours.
  const optionNames = [/colour: "green"/g, /choice === "blue"/g, /"green" \| "blue"/g];
  const codeOf = (file: string) => {
    let code = readFileSync(join(dir, file), "utf8")
      .split("\n")
      .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
      .join("\n");
    for (const o of optionNames) code = code.replace(o, "");
    return code;
  };

  it("has renderer files to check, the sketch layer and the rest pipeline included", () => {
    expect(rendererFiles).toEqual(expect.arrayContaining(["three-viewport.ts", "three-lines.ts", "three-grid.ts", "silhouette.ts", "display-style.ts", "sketch/three-sketch-layer.ts", "sketch/band-colour.ts", "sketch/dimensions.ts", "accumulation.ts", "three-quality.ts", "graphics.ts"]));
  });

  it("contains no colour literal: no #rgb, no 0xrrggbb, no named CSS colour", () => {
    const patterns = [/#[0-9a-fA-F]{3,8}\b/, /0x[0-9a-fA-F]{6}\b/, /["'](white|black|red|green|blue|gray|grey|orange|yellow|cyan|magenta)["']/i];
    const offenders = rendererFiles.filter((file) => patterns.some((p) => p.test(codeOf(file))));
    expect(offenders).toEqual([]);
  });

  it("contains no translucency of its own: every opacity below 1 comes from the theme", () => {
    const patterns = [/opacity\s*[:=]\s*0?\.\d/i, /setOpacity\(\s*0?\.\d/, /OPACITY\s*=\s*0?\.\d/];
    const offenders = rendererFiles.filter((file) => patterns.some((p) => p.test(codeOf(file))));
    expect(offenders).toEqual([]);
  });

  // A colour given as hue, saturation and lightness numbers is a colour too: hsl() strings, a call of hslToHex with a literal hue,
  // or a constant or field named after a hue that holds a number.
  const huePatterns = [/hsla?\(\s*\d/i, /hslToHex\(\s*\d/, /\b[A-Z_]*HUE[A-Z_]*\s*=\s*[{\d]/, /\bhue\s*[:=]\s*\d/i, /\b(green|blue|red)\s*:\s*\d{1,3}\b/];

  it("contains no fixed hue: the hue of a derived colour comes from a theme colour", () => {
    const offenders = rendererFiles.filter((file) => huePatterns.some((p) => p.test(codeOf(file))));
    expect(offenders).toEqual([]);
  });

  it("the hue guard catches a fixed hue", () => {
    for (const bad of ["export const BAND_HUE = { green: 142, blue: 222 } as const;", "const hue = 142;", "hslToHex(222, 0.6, l)", `"hsl(142 60% 40%)"`]) {
      expect(huePatterns.some((p) => p.test(bad)), `${bad}`).toBe(true);
    }
    expect(huePatterns.some((p) => p.test("const hue = hueOf(line);")), "derived hue").toBe(false);
  });

  it("the guard catches what it is meant to catch", () => {
    const colour = /#[0-9a-fA-F]{3,8}\b/;
    expect(colour.test(`color: "#1f75ae"`)).toBe(true);
    expect(/opacity\s*[:=]\s*0?\.\d/i.test("opacity: 0.4")).toBe(true);
    expect(/["'](white|black|red|green|blue|gray|grey|orange|yellow|cyan|magenta)["']/i.test(`new Color("red")`)).toBe(true);
  });
});
