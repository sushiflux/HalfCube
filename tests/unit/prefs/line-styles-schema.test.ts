// The stored form of the user's line styles (settings page "Darstellung → Linien", E140): one key per colour theme and mode, only the changed fields,
// read strictly (an unknown line type, a field the type does not take or a value out of range refuses the whole text).
import { describe, expect, it } from "vitest";
import {
  DASH_IDS,
  formatLineOverrides,
  isLineStylesText,
  LINE_CAPABILITIES,
  LINE_GROUP_IDS,
  LINE_MODES,
  LINE_STYLE_IDS,
  LINE_STYLES_KEYS,
  LINE_THEME_KEYS,
  lineStylesKey,
  MAX_LINE_STYLES_LENGTH,
  parseLineOverrides,
} from "../../../app/src/prefs/line-styles-schema.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";

describe("the line styles schema", () => {
  it("knows the 25 line types of the page, each in one group, and one key per theme and mode", () => {
    expect(LINE_STYLE_IDS).toHaveLength(25);
    expect(new Set(LINE_STYLE_IDS).size).toBe(25);
    for (const id of LINE_STYLE_IDS) expect(LINE_GROUP_IDS).toContain(LINE_CAPABILITIES[id].group);
    // The schema has its own copy of the theme keys (it must not import the themes); it has to be the same list.
    expect([...LINE_THEME_KEYS]).toEqual([...themeKeys]);
    expect(LINE_STYLES_KEYS).toHaveLength(themeKeys.length * 2);
    expect(LINE_STYLES_KEYS).toContain(lineStylesKey("praezision", "dark"));
    expect(LINE_MODES).toEqual(["light", "dark"]);
  });

  it("sketch lines and dimension lines take no dash style; text and fills take no weight", () => {
    for (const id of ["sketchUnder", "sketchFull", "sketchOver", "dimLine", "dimText", "constraint", "profileFill", "gridMajor", "gridMinor"] as const) expect(LINE_CAPABILITIES[id].dashes).toEqual([]);
    expect(LINE_CAPABILITIES.dimText.weight).toBe(false);
    expect(LINE_CAPABILITIES.profileFill.weight).toBe(false);
    for (const id of LINE_STYLE_IDS) for (const d of LINE_CAPABILITIES[id].dashes) expect(DASH_IDS).toContain(d);
  });

  it("reads a valid text and writes it back in a fixed order", () => {
    const text = '{"construction":{"d":"dotted"},"bodyEdge":{"c":"#ff00ff","w":2.5},"plane":{"o":20}}';
    const parsed = parseLineOverrides(text);
    expect(parsed).toEqual({ bodyEdge: { c: "#ff00ff", w: 2.5 }, construction: { d: "dotted" }, plane: { o: 20 } });
    const written = formatLineOverrides(parsed!);
    expect(written).toBe('{"bodyEdge":{"c":"#ff00ff","w":2.5},"plane":{"o":20},"construction":{"d":"dotted"}}');
    expect(parseLineOverrides(written ?? undefined)).toEqual(parsed);
    expect(formatLineOverrides({})).toBeNull();
  });

  it("refuses everything that is not exactly a set of known overrides", () => {
    const bad: (string | undefined)[] = [
      undefined,
      "",
      "dark",
      "[]",
      "null",
      "{}",
      '{"bodyEdge":{}}',
      '{"nope":{"c":"#ffffff"}}',
      '{"bodyEdge":{"c":"#FFFFFF"}}',
      '{"bodyEdge":{"c":"red"}}',
      '{"bodyEdge":{"w":0.4}}',
      '{"bodyEdge":{"w":6.1}}',
      '{"bodyEdge":{"w":1.55}}',
      '{"bodyEdge":{"d":"dashed"}}',
      '{"sketchFull":{"d":"dashed"}}',
      '{"construction":{"d":"wavy"}}',
      '{"dimText":{"w":1}}',
      '{"bodyEdge":{"o":50}}',
      '{"plane":{"o":101}}',
      '{"plane":{"o":12.5}}',
      '{"bodyEdge":{"c":"#ffffff","x":1}}',
      '{"__proto__":{"c":"#ffffff"}}',
    ];
    for (const text of bad) expect({ text, parsed: parseLineOverrides(text) }).toEqual({ text, parsed: null });
    expect(isLineStylesText('{"bodyEdge":{"c":"#ffffff"}}')).toBe(true);
    expect(isLineStylesText(`{"bodyEdge":{"c":"#ffffff"}}${" ".repeat(MAX_LINE_STYLES_LENGTH)}`)).toBe(false);
  });

  it("every line type changed in every field it takes still fits the length limit", () => {
    const all = Object.fromEntries(
      LINE_STYLE_IDS.map((id) => {
        const caps = LINE_CAPABILITIES[id];
        return [id, { c: "#123456", ...(caps.weight ? { w: 5.5 } : {}), ...(caps.dashes.length > 0 ? { d: caps.dashes[caps.dashes.length - 1] } : {}), ...(caps.opacity !== null ? { o: 100 } : {}) }];
      }),
    );
    const text = formatLineOverrides(all)!;
    expect(text.length).toBeLessThanOrEqual(MAX_LINE_STYLES_LENGTH);
    expect(parseLineOverrides(text)).toEqual(all);
  });
});
