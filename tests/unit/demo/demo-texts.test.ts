// The word lists beside the code that exist per language: every language has every entry, with the same placeholders.
import { describe, expect, it } from "vitest";
import de from "../../../app/src/demo/texts.de.json" with { type: "json" };
import en from "../../../app/src/demo/texts.en.json" with { type: "json" };
import noscript from "../../../app/src/demo/noscript.json" with { type: "json" };
import keyNames from "../../../app/src/features/key-names.json" with { type: "json" };
import glowNames from "../../../app/src/materials/glow-names.json" with { type: "json" };
import csvWords from "../../../app/src/parameters/parameter-csv.words.json" with { type: "json" };
import areas from "../../../app/src/updates/product-areas.json" with { type: "json" };
import { languages } from "../../../app/src/i18n/registry.ts";

const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();
const filled = (texts: readonly string[]): boolean => texts.every((text) => text.trim() !== "");

describe("the texts beside the code", () => {
  it("the demo has every text in both languages, with the same placeholders", () => {
    expect(Object.keys(en)).toEqual(Object.keys(de));
    const english: Record<string, string> = en;
    for (const [key, text] of Object.entries(de)) expect({ key, names: placeholders(english[key] ?? "") }).toEqual({ key, names: placeholders(text) });
    expect(filled([...Object.values(de), ...Object.values(en), noscript.de, noscript.en])).toBe(true);
  });

  it("the light of a part has a name in every language of the program", () => {
    expect(Object.keys(glowNames).sort()).toEqual([...languages].sort());
    expect(filled(Object.values(glowNames))).toBe(true);
  });

  it("key names, product areas and the words of the parameter table exist in German and English", () => {
    expect(Object.keys(keyNames)).toEqual(["de", "en"]);
    for (const area of areas) expect(Object.keys(area)).toEqual(["de", "en"]);
    expect(Object.keys(csvWords.written)).toEqual(["de", "en"]);
    expect(Object.keys(csvWords.written.en.head)).toEqual(Object.keys(csvWords.written.de.head));
  });
});
