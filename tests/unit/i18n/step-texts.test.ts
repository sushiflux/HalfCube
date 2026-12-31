// The texts of the step kinds: one file per kind and language (translations/<language>/steps/<kind>.json), at steps.<kind>.* of the catalogue. That both
// languages have the same keys, each in its file, is what scripts/i18n/catalogue.ts checks; this test holds the files against the catalogue the program
// builds, and that the product name is filled in there. (A misspelt key in a call is a type error.)
import { describe, expect, it } from "vitest";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

const nameOf = (file: string) => file.replace(/^.*\/([^/]+)\.json$/, "$1");
const deFiles = Object.keys(import.meta.glob("../../../translations/de/steps/*.json")).map(nameOf).sort();
const enFiles = Object.keys(import.meta.glob("../../../translations/en/steps/*.json")).map(nameOf).sort();

describe("the text files of the step kinds", () => {
  it("exist in both languages under the same names", () => {
    expect(deFiles.length).toBeGreaterThan(0);
    expect(enFiles).toEqual(deFiles);
  });

  it("stand at steps.<kind> of each catalogue, with the same keys in both languages", () => {
    for (const kind of deFiles) {
      const de = (catalogues.de.steps as Record<string, Record<string, unknown>>)[kind];
      const en = (catalogues.en.steps as Record<string, Record<string, unknown>>)[kind];
      expect(de, `de steps.${kind}`).toBeDefined();
      expect(Object.keys(en ?? {}).sort()).toEqual(Object.keys(de ?? {}).sort());
    }
    expect(Object.keys(catalogues.de.steps).sort()).toEqual(deFiles);
    expect(Object.keys(catalogues.en.steps).sort()).toEqual(deFiles);
  });

  it("are read by the same lookup as every other text", () => {
    expect(lookup(catalogues.de, "steps.extrude.title")).toBe("Extrudieren");
    expect(lookup(catalogues.en, "steps.extrude.title")).toBe("Extrude");
    // The extrusion's texts moved here from main.extrude.*; nothing of them is left at the old place.
    expect(() => lookup(catalogues.de, "main.extrude.title" as MessageKey)).toThrow("Missing message");
  });

  it("have the product name bound like every other text", () => {
    const strings: string[] = [];
    const collect = (node: unknown): void => {
      if (typeof node === "string") strings.push(node);
      else if (typeof node === "object" && node !== null) Object.values(node).forEach(collect);
    };
    collect(catalogues.de.steps);
    collect(catalogues.en.steps);
    expect(strings.length).toBeGreaterThan(50);
    expect(strings.filter((s) => s.includes("{product}"))).toEqual([]);
  });
});
