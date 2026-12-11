// The texts of the step kinds: one file per kind and language (i18n/de/<kind>.ts, i18n/en/<kind>.ts), put by the glob of core.ts at
// steps.<kind>.* of the catalogue. The catalogue parity test (i18n.test.ts) already compares every key of both languages, the module
// texts included; this test checks the mechanism itself: both languages have the same module files, each file lands under its own name,
// and the product name is bound in them too. (A key that exists in only one language, or a misspelt key in a call, is a type error.)
import { describe, expect, it } from "vitest";
import { catalogues, lookup, stepMessages } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

const nameOf = (file: string) => file.replace(/^.*\/([^/]+)\.ts$/, "$1");
const deFiles = Object.keys(import.meta.glob("../../../app/src/i18n/de/*.ts")).map(nameOf).sort();
const enFiles = Object.keys(import.meta.glob("../../../app/src/i18n/en/*.ts")).map(nameOf).sort();

describe("the text modules of the step kinds", () => {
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

  it("are read by the same lookup as the core texts", () => {
    expect(lookup(catalogues.de, "steps.extrude.title")).toBe("Extrudieren");
    expect(lookup(catalogues.en, "steps.extrude.title")).toBe("Extrude");
    // The extrusion's texts moved here from main.extrude.*; nothing of them is left at the old place.
    expect(() => lookup(catalogues.de, "main.extrude.title" as MessageKey)).toThrow("Missing message");
  });

  it("name a module by its file name", () => {
    expect(stepMessages({ "./de/extrude.ts": { a: "x" }, "./de/revolve.ts": { b: "y" } })).toEqual({ extrude: { a: "x" }, revolve: { b: "y" } });
    expect(stepMessages({})).toEqual({});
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
