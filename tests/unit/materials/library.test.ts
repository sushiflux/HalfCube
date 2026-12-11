// The material library: reading and checking library.json, the copies it hands the document. The shipped file is checked by its own test once it exists;
// here a small library written for the test stands in for it.
import { describe, expect, it } from "vitest";
import { MAX_MATERIAL_DENSITY } from "../../../app/src/engine/generated/protocol.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addAppearance, addMaterial } from "../../../app/src/document/materials.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import {
  LIBRARY_VERSION,
  appearanceFromLibrary,
  libraryAppearance,
  libraryMaterial,
  materialFromLibrary,
  parseMaterialLibrary,
  parseMaterialLibraryText,
  sourceLine,
} from "../../../app/src/materials/library.ts";
import type { MaterialLibrary } from "../../../app/src/materials/types.ts";

const source = { title: "Test data sheet", url: "https://example.org/sheet.pdf", accessed: "2026-12-05", note: "Test value." };

/** A small library for the tests: values are made up and mean nothing. */
const testLibrary = (): MaterialLibrary => ({
  version: 1,
  appearances: [
    { key: "blue", name: { de: "Blau", en: "Blue" }, baseColor: "#336699", metalness: 0, roughness: 0.5, source },
    { key: "shiny", name: { de: "Glänzend", en: "Shiny" }, baseColor: "#E8C76B", metalness: 1, roughness: 0.2, source },
  ],
  materials: [
    { key: "stuff", name: { de: "Stoff", en: "Stuff" }, density: 1.5, appearance: "blue", source },
    { key: "heavy", name: { de: "Schwer", en: "Heavy" }, density: MAX_MATERIAL_DENSITY, source: { title: "T", url: "https://example.org/", accessed: "2024-02-29" } },
  ],
});

type Loose = Record<string, unknown>;
/** The entries of the copy of the library the change works on, as loose objects it may break. */
const m = (lib: Loose, i: number): Loose => (lib.materials as Loose[])[i]!;
const a = (lib: Loose, i: number): Loose => (lib.appearances as Loose[])[i]!;
const src = (entry: Loose): Loose => entry.source as Loose;
const nm = (entry: Loose): Loose => entry.name as Loose;

/** The problems of the test library after `change` was done to a copy of it. */
function problemsAfter(change: (lib: Loose) => void): string {
  const lib = JSON.parse(JSON.stringify(testLibrary())) as Loose;
  change(lib);
  const result = parseMaterialLibrary(lib);
  return result.ok ? "" : result.problems.join("\n");
}

describe("parseMaterialLibrary", () => {
  it("takes a good library, as an object and as text", () => {
    expect(LIBRARY_VERSION).toBe(1);
    const result = parseMaterialLibrary(testLibrary());
    expect(result).toEqual({ ok: true, library: testLibrary() });
    expect(parseMaterialLibraryText(JSON.stringify(testLibrary()))).toEqual(result);
    expect(parseMaterialLibrary({ version: 1, materials: [], appearances: [] }).ok).toBe(true);
  });

  it("says a text that is no JSON, and anything that is no library", () => {
    expect(parseMaterialLibraryText("{ nope")).toMatchObject({ ok: false });
    for (const raw of [null, 3, "x", [], undefined]) expect(parseMaterialLibrary(raw), `${String(raw)}`).toMatchObject({ ok: false });
  });

  it("refuses another version and unknown or missing members", () => {
    expect(problemsAfter((l) => (l.version = 2))).toContain("library.version must be 1");
    expect(problemsAfter((l) => (l.extra = 1))).toContain("library.extra is not a field");
    expect(problemsAfter((l) => delete l.materials)).toContain("library.materials must be a list");
    expect(problemsAfter((l) => delete l.appearances)).toContain("library.appearances must be a list");
    expect(problemsAfter((l) => (m(l, 0).colour = "#fff"))).toContain("library.materials[0].colour is not a field");
  });

  it("holds every density to 0 < density <= the limit", () => {
    for (const density of [0, -1, MAX_MATERIAL_DENSITY + 0.1, "1.2", null, Number.NaN]) {
      expect(problemsAfter((l) => (m(l, 0).density = density)), `${String(density)}`).toContain("library.materials[0].density");
    }
    expect(problemsAfter((l) => delete m(l, 0).density)).toContain("library.materials[0].density");
  });

  it("holds every appearance to a colour #rrggbb and values from 0 to 1", () => {
    expect(problemsAfter((l) => (a(l, 1).baseColor = "red"))).toContain("library.appearances[1].baseColor");
    expect(problemsAfter((l) => (a(l, 1).baseColor = "#12345"))).toContain("library.appearances[1].baseColor");
    expect(problemsAfter((l) => (a(l, 0).metalness = 1.1))).toContain("library.appearances[0].metalness");
    expect(problemsAfter((l) => (a(l, 0).roughness = -0.1))).toContain("library.appearances[0].roughness");
  });

  it("wants every entry to name its source: a title, an https address and a real day", () => {
    expect(problemsAfter((l) => delete m(l, 0).source)).toContain("library.materials[0].source must be an object");
    expect(problemsAfter((l) => (src(m(l, 0)).title = " "))).toContain("library.materials[0].source.title");
    expect(problemsAfter((l) => (src(m(l, 0)).url = "http://example.org/"))).toContain("library.materials[0].source.url");
    expect(problemsAfter((l) => (src(m(l, 0)).url = "example.org"))).toContain("library.materials[0].source.url");
    expect(problemsAfter((l) => (src(m(l, 0)).accessed = "2026-02-30"))).toContain("library.materials[0].source.accessed");
    expect(problemsAfter((l) => (src(m(l, 0)).accessed = "05.12.2026"))).toContain("library.materials[0].source.accessed");
    expect(problemsAfter((l) => (src(a(l, 0)).accessed = "2026-13-01"))).toContain("library.appearances[0].source.accessed");
    expect(problemsAfter((l) => delete a(l, 0).source)).toContain("library.appearances[0].source must be an object");
    expect(problemsAfter((l) => (src(m(l, 0)).note = 3))).toContain("library.materials[0].source.note");
  });

  it("wants a name in both languages and keys that are unique", () => {
    expect(problemsAfter((l) => delete nm(m(l, 0)).en)).toContain("library.materials[0].name.en");
    expect(problemsAfter((l) => (nm(m(l, 0)).de = ""))).toContain("library.materials[0].name.de");
    expect(problemsAfter((l) => (a(l, 0).name = "Blau"))).toContain("library.appearances[0].name must be an object");
    expect(problemsAfter((l) => (m(l, 1).key = "stuff"))).toContain('library.materials[1].key "stuff" is used twice');
    expect(problemsAfter((l) => (a(l, 1).key = "blue"))).toContain('library.appearances[1].key "blue" is used twice');
    expect(problemsAfter((l) => (m(l, 0).key = "Mixed Case"))).toContain("library.materials[0].key must be lowercase");
    // A material and an appearance may share a key: they are two lists.
    expect(problemsAfter((l) => (a(l, 1).key = "stuff"))).toBe("");
  });

  it("wants a material's appearance to be in the library", () => {
    expect(problemsAfter((l) => (m(l, 0).appearance = "gone"))).toContain('library.materials[0].appearance names "gone"');
    expect(problemsAfter((l) => (m(l, 0).appearance = 3))).toContain("library.materials[0].appearance");
  });

  it("names every problem at once", () => {
    const result = parseMaterialLibrary({ version: 3, materials: [{ key: "A" }], appearances: [] });
    expect(result.ok).toBe(false);
    expect(result.ok ? 0 : result.problems.length).toBeGreaterThan(4);
  });
});

describe("the entries of the library", () => {
  it("are found by key", () => {
    const lib = testLibrary();
    expect(libraryMaterial(lib, "stuff")?.density).toBe(1.5);
    expect(libraryMaterial(lib, "nope")).toBeUndefined();
    expect(libraryAppearance(lib, "shiny")?.metalness).toBe(1);
  });

  it("show their source as one line", () => {
    expect(sourceLine(source)).toBe("Test data sheet (2026-12-05) - Test value.");
    expect(sourceLine({ title: "T", url: "https://example.org/", accessed: "2024-02-29" })).toBe("T (2024-02-29)");
  });

  it("are copied into a document with the name of the language and the key as libraryId; the copy is a valid document", () => {
    const lib = testLibrary();
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-lib" }));
    const look = addAppearance(store, appearanceFromLibrary(libraryAppearance(lib, "blue")!, "de"));
    if (!look.ok) throw new Error("the appearance should be added");
    const stuff = addMaterial(store, materialFromLibrary(libraryMaterial(lib, "stuff")!, "en", look.id));
    if (!stuff.ok) throw new Error("the material should be added");
    const doc = store.getSnapshot();
    expect(doc.appearances).toEqual([{ id: look.id, name: "Blau", baseColor: "#336699", metalness: 0, roughness: 0.5, source: "library", libraryId: "blue" }]);
    expect(doc.materials).toEqual([{ id: stuff.id, name: "Stuff", density: 1.5, source: "library", libraryId: "stuff", appearance: look.id }]);
    expect(documentProblems(doc)).toEqual([]);
    expect(materialFromLibrary(libraryMaterial(lib, "heavy")!, "de")).toEqual({ name: "Schwer", density: MAX_MATERIAL_DENSITY, source: "library", libraryId: "heavy" });
  });
});
