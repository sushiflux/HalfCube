// The library the program ships (app/src/materials/library.json): the strict reader accepts the file, every entry names where its value comes from, and the
// values that were checked by hand against their source stay what they are.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_MATERIAL_DENSITY } from "../../../app/src/engine/generated/protocol.ts";
import { libraryAppearance, libraryMaterial, parseMaterialLibraryText } from "../../../app/src/materials/library.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";

const text = readFileSync(new URL("../../../app/src/materials/library.json", import.meta.url), "utf8");

/** The keys of the entries for which `bad` is true: an assertion that names what is wrong instead of a bare false. */
const keysWhere = <T extends { key: string }>(entries: readonly T[], bad: (entry: T) => boolean): string[] => entries.filter(bad).map((e) => e.key);

describe("library.json", () => {
  it("is read without a problem by the strict reader", () => {
    const parsed = parseMaterialLibraryText(text);
    expect(parsed.ok ? [] : parsed.problems).toEqual([]);
    expect(shippedLibrary().materials.length).toBeGreaterThanOrEqual(20);
  });

  it("gives every entry a source with an https address and a day, and a name in both languages", () => {
    const lib = shippedLibrary();
    const entries = [...lib.materials, ...lib.appearances];
    expect(keysWhere(entries, (e) => !/^https:\/\//.test(e.source.url))).toEqual([]);
    expect(keysWhere(entries, (e) => !/^\d{4}-\d{2}-\d{2}$/.test(e.source.accessed))).toEqual([]);
    expect(keysWhere(entries, (e) => e.source.title.length === 0)).toEqual([]);
    expect(keysWhere(entries, (e) => e.name.de.length === 0 || e.name.en.length === 0)).toEqual([]);
  });

  it("keeps every density in the range a document accepts, and names an appearance of the library for every material", () => {
    const lib = shippedLibrary();
    expect(keysWhere(lib.materials, (m) => !(m.density > 0 && m.density <= MAX_MATERIAL_DENSITY))).toEqual([]);
    expect(keysWhere(lib.materials, (m) => m.appearance === undefined || libraryAppearance(lib, m.appearance) === undefined)).toEqual([]);
  });

  it("keeps the densities that were read from their sources", () => {
    const lib = shippedLibrary();
    const density = (key: string) => libraryMaterial(lib, key)!.density;
    expect(density("pla")).toBe(1.24);
    expect(density("petg")).toBe(1.27);
    expect(density("abs")).toBe(1.05);
    expect(density("asa")).toBe(1.07);
    expect(density("tpu95a")).toBe(1.25);
    expect(density("pa11")).toBe(1.02);
    expect(density("pc")).toBe(1.22);
    expect(density("al6061")).toBe(2.7);
    expect(density("al6082")).toBe(2.7);
    expect(density("pmma")).toBe(1.19);
    expect(density("pp")).toBe(0.905);
    expect(density("ss14301")).toBe(7.9);
    expect(density("ss14404")).toBe(8);
    expect(density("steel")).toBe(7.85);
    expect(density("cu")).toBe(8.92);
    expect(density("brass")).toBe(8.47);
    expect(density("ti")).toBe(4.51);
    expect(density("zinc")).toBe(7.2);
    expect(density("glass")).toBe(2.5);
    expect(density("beech")).toBe(0.72);
  });

  it("names no density that rests on a secondary source or on a standard that was not read", () => {
    const lib = shippedLibrary();
    expect(keysWhere(lib.materials, (m) => /secondary|not checked|could not be read/i.test(m.source.note ?? ""))).toEqual([]);
    expect(keysWhere(lib.materials, (m) => /physicallybased|wikipedia/i.test(m.source.url))).toEqual([]);
  });

  it("draws plastics with a roughness of 0.4 to 0.6 and the metals as metal, in sRGB", () => {
    const lib = shippedLibrary();
    const plastics = lib.appearances.filter((x) => x.key.startsWith("plastic"));
    expect(plastics.length).toBeGreaterThan(0);
    expect(keysWhere(plastics, (a) => a.metalness !== 0 || a.roughness < 0.4 || a.roughness > 0.6)).toEqual([]);
    const metals = ["aluminium", "stainless", "steel", "copper", "brass", "titanium", "zinc"].map((key) => libraryAppearance(lib, key)!);
    expect(keysWhere(metals, (a) => a.metalness !== 1)).toEqual([]);
    // The database gives linear sRGB (0.916, 0.923, 0.924) for aluminium; stored is the sRGB form of it.
    expect(libraryAppearance(lib, "aluminium")!.baseColor).toBe("#f5f6f6");
    expect(libraryAppearance(lib, "brass")!.baseColor).toBe("#f5e4ae");
  });
});
