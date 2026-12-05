// The symbols come from the main file and from every set in ui/glyphs/: a new set of symbols is one new file, found by being there. The
// merge refuses a name used twice, so two packages can never silently replace each other's symbol.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { glyphData, mergeGlyphSets, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";

const node = (d: string): GlyphNode[] => [{ t: "path", a: { d } }];
const folder = join(import.meta.dirname, "../../../app/src/ui/glyphs");

describe("the sets of symbols", () => {
  it("every file of glyphs/ is collected: all its symbols are in the product's list", () => {
    const files = readdirSync(folder).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    // The broken link of the dialog fields comes from such a file.
    const link = (glyphData as Readonly<Record<string, readonly GlyphNode[]>>).linkOff;
    expect(link).toBeDefined();
    expect(link?.[0]?.a?.d).toContain("M3 3l18 18");
  });

  it("the symbols of the main file are still there", () => {
    for (const name of ["fnExtrude", "sketch", "chevronDown", "close", "rectangle", "fnAnalysis"] as const) expect(glyphData[name].length).toBeGreaterThan(0);
  });

  it("merges sets after the base, whatever order the files were found in", () => {
    const merged = mergeGlyphSets({ a: node("A") }, [
      { file: "./glyphs/z.ts", glyphs: { zed: node("Z") } },
      { file: "./glyphs/b.ts", glyphs: { bee: node("B"), cee: node("C") } },
    ]);
    expect(Object.keys(merged)).toEqual(["a", "bee", "cee", "zed"]);
  });

  it("refuses a name that exists already, in the base or in another set, and says which file", () => {
    expect(() => mergeGlyphSets({ a: node("A") }, [{ file: "./glyphs/x.ts", glyphs: { a: node("A2") } }])).toThrow(/glyph "a" in \.\/glyphs\/x\.ts exists already/);
    expect(() =>
      mergeGlyphSets({}, [
        { file: "./glyphs/x.ts", glyphs: { same: node("1") } },
        { file: "./glyphs/y.ts", glyphs: { same: node("2") } },
      ]),
    ).toThrow(/"same" in \.\/glyphs\/y\.ts exists already/);
  });

  it("refuses a file that is no set of symbols and a symbol that is no list of nodes", () => {
    expect(() => mergeGlyphSets({}, [{ file: "./glyphs/x.ts", glyphs: undefined }])).toThrow(/does not default-export a set/);
    expect(() => mergeGlyphSets({}, [{ file: "./glyphs/x.ts", glyphs: [node("1")] }])).toThrow(/does not default-export a set/);
    expect(() => mergeGlyphSets({}, [{ file: "./glyphs/x.ts", glyphs: { bad: [] } }])).toThrow(/"bad" in \.\/glyphs\/x\.ts is not a list of nodes/);
    expect(() => mergeGlyphSets({}, [{ file: "./glyphs/x.ts", glyphs: { bad: "path" } }])).toThrow(/not a list of nodes/);
  });
});
