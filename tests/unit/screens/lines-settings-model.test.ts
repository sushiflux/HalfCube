// What the settings page "Darstellung → Linien" shows besides the values: groups, contrast warnings, swatches, the reasons for a locked dash style and the
// typed numbers.
import { describe, expect, it } from "vitest";
import { LINE_STYLE_IDS } from "../../../app/src/prefs/line-styles-schema.ts";
import {
  dashReason,
  formatRatio,
  formatWeight,
  isLowContrast,
  LINE_GROUPS,
  lineOfRow,
  lineRowTestId,
  lowContrastLines,
  MAX_SWATCHES,
  readOpacity,
  readWeight,
  stepLine,
  swatchColours,
} from "../../../app/src/screens/main/lines-settings-model.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";

describe("the lines page model", () => {
  it("the groups hold every line type once, in the page's order", () => {
    expect(LINE_GROUPS.flatMap((g) => g.lines)).toEqual([...LINE_STYLE_IDS]);
    expect(LINE_GROUPS.map((g) => g.id)).toEqual(["body", "grid", "datum", "highlight", "sketch"]);
  });

  it("a row's test id names its line type and back", () => {
    for (const id of LINE_STYLE_IDS) expect(lineOfRow(lineRowTestId(id))).toBe(id);
    expect(lineOfRow("setting-theme")).toBeNull();
    expect(lineOfRow("setting-line-nope")).toBeNull();
  });

  it("warns below 3 : 1 and counts the line types below it", () => {
    expect(lowContrastLines("praezision", "dark", {})).toEqual([]);
    const dark = { bodyEdge: { c: "#1a1a1a" }, gridMajor: { c: "#202020" } };
    expect(isLowContrast("praezision", "dark", dark, "bodyEdge")).toBe(true);
    expect(lowContrastLines("praezision", "dark", dark)).toEqual(["bodyEdge", "gridMajor"]);
  });

  it("offers at most 15 different theme colours", () => {
    for (const key of themeKeys) for (const mode of ["light", "dark"] as const) {
      const colours = swatchColours(key, mode);
      expect(colours.length).toBeLessThanOrEqual(MAX_SWATCHES);
      expect(new Set(colours).size).toBe(colours.length);
    }
  });

  it("gives a reason for every line type without a dash choice, and none for the others", () => {
    expect(dashReason("sketchFull")).toBe("sketch");
    expect(dashReason("gridMajor")).toBe("grid");
    expect(dashReason("axisY")).toBe("theme");
    expect(dashReason("profileFill")).toBe("fill");
    expect(dashReason("construction")).toBeNull();
    expect(dashReason("hiddenEdge")).toBeNull();
  });

  it("writes ratios and weights with the decimal comma in German and never rounds a ratio up over the limit", () => {
    expect(formatRatio(2.99, true)).toBe("2,9");
    expect(formatRatio(4.56, false)).toBe("4.5");
    expect(formatWeight(1.5, true)).toBe("1,5");
    expect(formatWeight(2, false)).toBe("2.0");
  });

  it("reads typed weights and opacities strictly", () => {
    expect(readWeight("1,5")).toBe(1.5);
    expect(readWeight("6")).toBe(6);
    expect(readWeight("0.44")).toBeNull();
    expect(readWeight("abc")).toBeNull();
    expect(readWeight("")).toBeNull();
    expect(readOpacity("40")).toBe(40);
    expect(readOpacity("40 %")).toBe(40);
    expect(readOpacity("101")).toBeNull();
    expect(readOpacity("4.5")).toBeNull();
  });

  it("moves through the list with the arrow keys, stopping at the ends", () => {
    expect(stepLine("bodyEdge", "ArrowDown")).toBe("silhouette");
    expect(stepLine("bodyEdge", "ArrowUp")).toBe("bodyEdge");
    expect(stepLine("silhouette", "End")).toBe("profileFill");
    expect(stepLine("profileFill", "Home")).toBe("bodyEdge");
    expect(stepLine("bodyEdge", "a")).toBeNull();
  });
});
