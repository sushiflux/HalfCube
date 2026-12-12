// The one source of the line styles: theme default, overridden by the user's setting. The renderer's style, the custom properties and the settings page all
// read these functions; here the resolution, the dash classes, the contrast and the renderer's style with overrides.
import { describe, expect, it } from "vitest";
import { LINE_CAPABILITIES, LINE_STYLE_IDS } from "../../../app/src/prefs/line-styles-schema.ts";
import { classifyDash, lineContrast, lineCssVars, lineDefaults, lineValues, MIN_LINE_CONTRAST, normaliseOverride, themeLook } from "../../../app/src/theme/line-styles.ts";
import { getTheme, themeKeys } from "../../../app/src/theme/themes.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";

describe("line styles", () => {
  it("without overrides every line type has the theme's values", () => {
    for (const key of themeKeys) {
      for (const mode of ["light", "dark"] as const) {
        const theme = getTheme(key);
        for (const id of LINE_STYLE_IDS) {
          const v = lineValues(key, mode, undefined, id);
          expect(v.colour).toBe(theme.tokens[mode][id].toLowerCase());
          expect(v).toEqual(lineDefaults(key, mode, id));
        }
        expect(themeLook(key, mode)).toEqual({ tokens: theme.tokens[mode], weights: theme.weights, dashes: theme.dashes, opacity: theme.opacity });
      }
    }
  });

  it("the default of every line type has at least 3 : 1 against the view (the page starts without warnings)", () => {
    for (const key of themeKeys) for (const mode of ["light", "dark"] as const) for (const id of LINE_STYLE_IDS) {
      if (id === "profileFill") continue;
      expect({ key, mode, id, ok: lineContrast(lineDefaults(key, mode, id).colour, key, mode) >= MIN_LINE_CONTRAST }).toEqual({ key, mode, id, ok: true });
    }
  });

  it("classifies the theme's dash patterns", () => {
    expect(classifyDash("")).toBe("solid");
    expect(classifyDash("5 4")).toBe("dashed");
    expect(classifyDash("1.5 4")).toBe("dotted");
    expect(classifyDash("14 4 3 4")).toBe("dashdot");
  });

  it("an override wins over the theme; a field the type does not take is ignored", () => {
    const v = lineValues("praezision", "dark", { construction: { c: "#ff00ff", w: 3, d: "dotted" }, sketchFull: { d: "dashed" } as never }, "construction");
    expect(v).toMatchObject({ colour: "#ff00ff", weight: 3, dash: "dotted", pattern: "1.5 4" });
    expect(lineValues("praezision", "dark", { sketchFull: { d: "dashed" } }, "sketchFull").dash).toBe("solid");
  });

  it("normalising drops what equals the theme, so a value set back by hand is unchanged", () => {
    const base = lineDefaults("graphit", "light", "bodyEdge");
    expect(normaliseOverride("graphit", "light", "bodyEdge", { c: base.colour.toUpperCase(), w: base.weight! })).toBeUndefined();
    expect(normaliseOverride("graphit", "light", "bodyEdge", { c: "#ABCDEF", w: base.weight! })).toEqual({ c: "#abcdef" });
  });

  it("the custom properties list only what is changed; the error colour is one of them", () => {
    expect(lineCssVars("praezision", "light", {})).toEqual({});
    expect(lineCssVars("praezision", "light", { dimText: { c: "#123456" }, plane: { o: 40 }, error: { c: "#ff0000" } })).toEqual({
      "--c-dim-text": "#123456",
      "--c-plane": getTheme("praezision").tokens.light.plane.toLowerCase(),
      "--w-plane": String(getTheme("praezision").weights.plane),
      "--d-plane": getTheme("praezision").dashes.plane === "" ? "none" : getTheme("praezision").dashes.plane,
      "--o-plane": "0.4",
      "--c-error": "#ff0000",
      "--w-error": String(getTheme("praezision").weights.error),
      "--d-error": getTheme("praezision").dashes.error === "" ? "none" : getTheme("praezision").dashes.error,
    });
  });

  it("a colour of its own for fully constrained also replaces the blue choice", () => {
    expect(themeLook("praezision", "light", { sketchFull: { c: "#010203" } }).tokens.sketchFullBlue).toBe("#010203");
    expect(themeLook("praezision", "light", { sketchFull: { w: 3 } }).tokens.sketchFullBlue).toBe(getTheme("praezision").tokens.light.sketchFullBlue);
  });
});

describe("the renderer's style reads the line styles", () => {
  it("colour, weight and dash of a changed line type reach the viewport style", () => {
    const plain = styleFromTheme("praezision", "dark");
    const own = styleFromTheme("praezision", "dark", { bodyEdge: { c: "#ff00ff", w: 4 }, gridMajor: { c: "#00ff00" }, hiddenEdge: { d: "dotted" } });
    expect(own.lines.bodyEdge).toMatchObject({ color: "#ff00ff", width: 4 });
    expect(own.lines.gridMajor.color).toBe("#00ff00");
    expect(own.lines.hiddenEdge.dash).not.toEqual(plain.lines.hiddenEdge.dash);
    expect(own.lines.silhouette).toEqual(plain.lines.silhouette);
    // The line around a closed cut is a body edge.
    expect(own.analysis.section.edge).toMatchObject({ color: "#ff00ff", width: 4 });
  });

  it("the plane opacity and the sketch's band colours follow the user's values", () => {
    expect(LINE_CAPABILITIES.plane.opacity).toBe("plane");
    const own = styleFromTheme("graphit", "light", { plane: { o: 50 }, sketchUnder: { c: "#123456" } });
    expect(own.opacity.plane).toBe(0.5);
    expect(styleFromTheme("graphit", "light")).not.toEqual(own);
  });
});
