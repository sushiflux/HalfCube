// The model of the dialog "Materialien verwalten": the rows of both lists from the document and a library written for the test (values made up), the filters and the search, the two
// groups, the arrow keys, the names (free, copy, new, taken), the typed density and the percentages, and every action on the document: add, copy (a library material brings its look),
// delete (with what it takes with it), change; each one undo step, a copy or a delete of a used entry included.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { MAX_MATERIAL_DENSITY, updateAppearance } from "../../../app/src/document/materials.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { DOCUMENT_FORMAT_SURFACES } from "../../../app/src/document/types.ts";
import type { Appearance, Body, HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { MaterialLibrary } from "../../../app/src/materials/types.ts";
import {
  OPEN_MATERIALS_EVENT,
  addEntry,
  appearanceRows,
  changeAppearance,
  changeMaterial,
  checkDensity,
  checkName,
  choiceAfterRemoval,
  copyEntry,
  copyName,
  deleteEntry,
  deleteImpact,
  findRow,
  formatDensity,
  freeName,
  fromPercent,
  groupRows,
  libraryFromGlob,
  listOrder,
  materialRows,
  matchesFilter,
  moveChoice,
  numberedName,
  requestMaterialsDialog,
  toPercent,
  visibleRows,
  type ActionWords,
  type EntryRow,
} from "../../../app/src/screens/main/materials-model.ts";

const source = { title: "Test data sheet", url: "https://example.org/sheet.pdf", accessed: "2026-12-05", note: "Made up." };
const library: MaterialLibrary = {
  version: 1,
  appearances: [
    { key: "blue", name: { de: "Blau", en: "Blue" }, baseColor: "#336699", metalness: 0, roughness: 0.5, source },
    { key: "brass", name: { de: "Messing poliert", en: "Brass polished" }, baseColor: "#e0b64a", metalness: 1, roughness: 0.2, source },
  ],
  materials: [
    { key: "stuff", name: { de: "Stoff", en: "Stuff" }, density: 1.24, appearance: "blue", source },
    { key: "brass", name: { de: "Messing", en: "Brass" }, density: 8.47, appearance: "brass", source },
    { key: "heavy", name: { de: "Schwer", en: "Heavy" }, density: 22.6, source },
  ],
};
const words: ActionWords = { newAppearance: "Neue Darstellung", newMaterial: "Neues Material", copy: "Kopie" };

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: "f1", visible: true, ...extra });
const material = (id: string, extra: Partial<PhysicalMaterial> = {}): PhysicalMaterial => ({ id, name: `Stoff ${id}`, density: 7.85, source: "custom", ...extra });
const appearance = (id: string, extra: Partial<Appearance> = {}): Appearance => ({ id, name: `Look ${id}`, baseColor: "#336699", metalness: 0.1, roughness: 0.5, source: "custom", ...extra });

function documentWith(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-materials" });
  return {
    ...base,
    nextId: 20,
    components: [{ id: "root", name: "Teil", bodies: [body("b1", { material: "x1", appearance: "y2" }), body("b2", { material: "x1" }), body("b3", { appearance: "y3" })] }],
    materials: [material("x1", { appearance: "y2" }), material("x5", { name: "Messing", density: 8.47, source: "library", libraryId: "brass" })],
    appearances: [appearance("y2"), appearance("y3", { name: "Blau (Kopie)", metalness: 0, source: "library", libraryId: "blue" })],
  };
}
const store = () => new DocumentStore(documentWith());

function undoDepth(s: DocumentStore): number {
  let n = 0;
  while (s.undo()) n += 1;
  for (let i = 0; i < n; i++) s.redo();
  return n;
}

const aRows = (s: DocumentStore, lang: "de" | "en" = "de"): EntryRow[] => appearanceRows(s.getSnapshot(), library, lang);
const mRows = (s: DocumentStore, lang: "de" | "en" = "de"): EntryRow[] => materialRows(s.getSnapshot(), library, lang);
const byName = (rows: readonly EntryRow[], name: string): EntryRow => rows.find((r) => r.name === name)!;
/** The row of the library with this name (a copy in the document may have the same name). */
const inLibrary = (rows: readonly EntryRow[], name: string): EntryRow => rows.find((r) => r.origin === "library" && r.name === name)!;

describe("the rows", () => {
  it("lists the appearances of the document first, in order, then those of the library, with the names of the interface language", () => {
    const de = aRows(store());
    expect(de.map((r) => r.key)).toEqual(["doc:y2", "doc:y3", "lib:blue", "lib:brass"]);
    expect(de.map((r) => r.name)).toEqual(["Look y2", "Blau (Kopie)", "Blau", "Messing poliert"]);
    expect(aRows(store(), "en").map((r) => r.name)).toEqual(["Look y2", "Blau (Kopie)", "Blue", "Brass polished"]);
  });

  it("says how each came to be: own, copied from the library, or shipped; and where the library took the value from", () => {
    const rows = aRows(store());
    expect(rows.map((r) => r.sourceKind)).toEqual(["own", "copy", "library", "library"]);
    expect(rows.map((r) => r.origin)).toEqual(["document", "document", "library", "library"]);
    expect(rows[0]!.sourceLine).toBeNull();
    expect(rows[1]!.sourceLine).toBe("Test data sheet (2026-12-05) - Made up.");
    expect(rows[2]!.sourceLine).toBe("Test data sheet (2026-12-05) - Made up.");
    expect(rows[0]!.libraryKey).toBeNull();
    expect(rows[1]!.libraryKey).toBe("blue");
  });

  it("counts the bodies that use an entry of the document, and none for a library row", () => {
    const rows = aRows(store());
    expect(rows.map((r) => r.usage)).toEqual([1, 1, 0, 0]);
    const m = mRows(store());
    expect(m.map((r) => [r.key, r.usage])).toEqual([["doc:x1", 2], ["doc:x5", 0], ["lib:stuff", 0], ["lib:brass", 0], ["lib:heavy", 0]]);
  });

  it("carries the values of a row: colour and surface for an appearance, density for a material", () => {
    const row = aRows(store())[3]!;
    expect(row.kind === "appearance" && [row.baseColor, row.metalness, row.roughness]).toEqual(["#e0b64a", 1, 0.2]);
    const mat = mRows(store())[3]!;
    expect(mat.kind === "material" && mat.density).toBe(8.47);
  });

  it("is only the document's rows for a library that is missing or unreadable, and says what was wrong", () => {
    const doc = documentWith();
    expect(appearanceRows(doc, libraryFromGlob({}).library, "de").map((r) => r.key)).toEqual(["doc:y2", "doc:y3"]);
    expect(libraryFromGlob({}).problems).toEqual([]);
    const bad = libraryFromGlob({ "./library.json": { version: 1, materials: [{ key: "Bad Key" }], appearances: [] } });
    expect(bad.library.materials).toEqual([]);
    expect(bad.problems.length).toBeGreaterThan(0);
    expect(bad.problems.join("\n")).toContain("library.materials[0].key");
    expect(libraryFromGlob({ "./library.json": library }).problems).toEqual([]);
    expect(libraryFromGlob({ "./library.json": library }).library.materials).toHaveLength(3);
  });
});

describe("filters, search and groups", () => {
  const rows = aRows(store());

  it("shows both groups for Alle, one for Im Dokument and for Bibliothek, and the entries the user made for Eigene", () => {
    expect(visibleRows(rows, "all", "").map((r) => r.key)).toEqual(["doc:y2", "doc:y3", "lib:blue", "lib:brass"]);
    expect(visibleRows(rows, "document", "").map((r) => r.key)).toEqual(["doc:y2", "doc:y3"]);
    expect(visibleRows(rows, "library", "").map((r) => r.key)).toEqual(["lib:blue", "lib:brass"]);
    expect(visibleRows(rows, "own", "").map((r) => r.key)).toEqual(["doc:y2"]);
    expect(matchesFilter(rows[1]!, "own")).toBe(false);
    expect(matchesFilter(rows[1]!, "document")).toBe(true);
  });

  it("searches the name, ignoring case and the space around, within the filter", () => {
    expect(visibleRows(rows, "all", "  MESS ").map((r) => r.key)).toEqual(["lib:brass"]);
    expect(visibleRows(rows, "all", "blau").map((r) => r.key)).toEqual(["doc:y3", "lib:blue"]);
    expect(visibleRows(rows, "document", "blau").map((r) => r.key)).toEqual(["doc:y3"]);
    expect(visibleRows(rows, "library", "look")).toEqual([]);
    expect(visibleRows(rows, "all", "zzz")).toEqual([]);
    expect(visibleRows([], "all", "")).toEqual([]);
  });

  it("splits what is shown into the two groups, each in its own order, and orders the keys document first", () => {
    const groups = groupRows(visibleRows(rows, "all", "blau"));
    expect(groups.document.map((r) => r.key)).toEqual(["doc:y3"]);
    expect(groups.library.map((r) => r.key)).toEqual(["lib:blue"]);
    expect(listOrder(groups)).toEqual(["doc:y3", "lib:blue"]);
    expect(findRow(rows, "lib:brass")?.name).toBe("Messing poliert");
    expect(findRow(rows, "doc:nope")).toBeNull();
    expect(findRow(rows, null)).toBeNull();
  });
});

describe("the choice in a list", () => {
  const order = ["a", "b", "c"];

  it("moves with the arrows, stops at the ends and jumps with Home and End", () => {
    expect(moveChoice(order, "a", "ArrowDown")).toBe("b");
    expect(moveChoice(order, "b", "ArrowUp")).toBe("a");
    expect(moveChoice(order, "c", "ArrowDown")).toBe("c");
    expect(moveChoice(order, "a", "ArrowUp")).toBe("a");
    expect(moveChoice(order, "b", "Home")).toBe("a");
    expect(moveChoice(order, "b", "End")).toBe("c");
    expect(moveChoice(order, "b", "x")).toBeNull();
  });

  it("starts at the first row going down and at the last going up when nothing is chosen, and has no row to go to in an empty list", () => {
    expect(moveChoice(order, null, "ArrowDown")).toBe("a");
    expect(moveChoice(order, null, "ArrowUp")).toBe("c");
    expect(moveChoice([], "a", "ArrowDown")).toBeNull();
    expect(moveChoice(order, "gone", "ArrowDown")).toBe("a");
  });

  it("chooses the row that takes the place of a removed one, else the one before it, else none", () => {
    expect(choiceAfterRemoval(order, "a")).toBe("b");
    expect(choiceAfterRemoval(order, "b")).toBe("c");
    expect(choiceAfterRemoval(order, "c")).toBe("b");
    expect(choiceAfterRemoval(["a"], "a")).toBeNull();
    expect(choiceAfterRemoval(order, "zz")).toBeNull();
  });
});

describe("names", () => {
  it("finds the first free name, ignoring case", () => {
    expect(freeName(["Messing"], "Messing")).toBe("Messing (2)");
    expect(freeName(["Messing", "messing (2)"], "Messing")).toBe("Messing (3)");
    expect(freeName(["Messing"], "Kupfer")).toBe("Kupfer");
    expect(copyName(["Stahl"], "Stahl", "Kopie")).toBe("Stahl (Kopie)");
    expect(copyName(["Stahl", "Stahl (Kopie)"], "Stahl", "Kopie")).toBe("Stahl (Kopie 2)");
    expect(numberedName([], "Neue Darstellung")).toBe("Neue Darstellung");
    expect(numberedName(["Neue Darstellung"], "Neue Darstellung")).toBe("Neue Darstellung 2");
    expect(numberedName(["Neue Darstellung", "neue darstellung 2"], "Neue Darstellung")).toBe("Neue Darstellung 3");
  });

  it("flags an empty name and the name of another entry of the document, never the entry's own name and never a library row's", () => {
    const rows = aRows(store());
    expect(checkName(rows, "doc:y2", "")).toEqual({ problem: "empty" });
    expect(checkName(rows, "doc:y2", "   ")).toEqual({ problem: "empty" });
    expect(checkName(rows, "doc:y2", "x".repeat(201))).toEqual({ problem: "tooLong", max: 200 });
    expect(checkName(rows, "doc:y2", "x".repeat(200))).toBeNull();
    expect(checkName(rows, "doc:y2", "Blau (Kopie)")).toEqual({ problem: "taken", name: "Blau (Kopie)" });
    expect(checkName(rows, "doc:y2", " blau (kopie) ")).toEqual({ problem: "taken", name: "blau (kopie)" });
    expect(checkName(rows, "doc:y2", "Look y2")).toBeNull();
    expect(checkName(rows, "doc:y2", "LOOK Y2")).toBeNull();
    expect(checkName(rows, "doc:y2", "Messing poliert")).toBeNull();
    expect(checkName(rows, null, "Look y2")).toEqual({ problem: "taken", name: "Look y2" });
  });
});

describe("a typed density", () => {
  it("is calm while empty and reads a decimal comma or point", () => {
    expect(checkDensity("")).toEqual({ state: "empty" });
    expect(checkDensity("8,47")).toEqual({ state: "ok", value: 8.47 });
    expect(checkDensity("1.24")).toEqual({ state: "ok", value: 1.24 });
    expect(checkDensity("7,")).toEqual({ state: "ok", value: 7 });
  });

  it("holds the rule of the document: above 0 and at most the largest density, at both edges", () => {
    expect(checkDensity("0")).toEqual({ state: "tooSmall" });
    expect(checkDensity("0,0")).toEqual({ state: "tooSmall" });
    expect(checkDensity("-1")).toEqual({ state: "tooSmall" });
    expect(checkDensity("0,001")).toEqual({ state: "ok", value: 0.001 });
    expect(checkDensity(String(MAX_MATERIAL_DENSITY))).toEqual({ state: "ok", value: MAX_MATERIAL_DENSITY });
    expect(checkDensity(String(MAX_MATERIAL_DENSITY + 0.1).replace(".", ","))).toEqual({ state: "tooBig", value: MAX_MATERIAL_DENSITY + 0.1 });
    expect(checkDensity("1000")).toEqual({ state: "tooBig", value: 1000 });
    expect(MAX_MATERIAL_DENSITY).toBe(25);
  });

  it("is no number for text, a unit or an exponent", () => {
    for (const bad of ["abc", "1e3", "8,47 g", "1,2,3", "Infinity", "NaN"]) expect(checkDensity(bad)).toEqual({ state: "notNumber" });
  });

  it("shows a density with at most three decimals and none that are zero, with the comma in German", () => {
    expect(formatDensity(8.47, true)).toBe("8,47");
    expect(formatDensity(8.47, false)).toBe("8.47");
    expect(formatDensity(1, true)).toBe("1");
    expect(formatDensity(1.2400001, true)).toBe("1,24");
    expect(formatDensity(0.0004, false)).toBe("0");
    expect(formatDensity(22.6, true)).toBe("22,6");
  });

  it("turns a share into a whole percentage and back (90 % is exactly 0.9)", () => {
    expect(toPercent(0.9)).toBe(90);
    expect(toPercent(0.385)).toBe(39);
    expect(fromPercent(90)).toBe(0.9);
    expect(fromPercent(38)).toBe(0.38);
    expect(fromPercent(0)).toBe(0);
    expect(fromPercent(100)).toBe(1);
    for (let p = 0; p <= 100; p++) expect(toPercent(fromPercent(p))).toBe(p);
  });
});

describe("adding", () => {
  it("makes a new appearance or material in the document, with a free name, as one undo step, and the document stays valid", () => {
    const s = store();
    const before = undoDepth(s);
    const a = addEntry(s, "appearance", words);
    expect(a).toEqual({ ok: true, key: expect.stringMatching(/^doc:y\d+$/) });
    expect(aRows(s).find((r) => r.key === (a.ok ? a.key : ""))).toMatchObject({ name: "Neue Darstellung", sourceKind: "own", baseColor: "#8a9099", metalness: 0, roughness: 0.5, usage: 0 });
    const m = addEntry(s, "physical", words);
    expect(mRows(s).find((r) => r.key === (m.ok ? m.key : ""))).toMatchObject({ name: "Neues Material", sourceKind: "own", density: 1, usage: 0 });
    expect(undoDepth(s)).toBe(before + 2);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
    // A second one gets the next free name.
    addEntry(s, "appearance", words);
    expect(aRows(s).map((r) => r.name)).toContain("Neue Darstellung 2");
    // One undo takes back one addition.
    s.undo();
    expect(aRows(s).map((r) => r.name)).not.toContain("Neue Darstellung 2");
    expect(aRows(s).map((r) => r.name)).toContain("Neue Darstellung");
  });
});

describe("the count at the head of a group", () => {
  it("is the number of rows the group lists, for every filter, after entries were copied in one by one", () => {
    const s = store();
    for (let i = 0; i < 7; i++) copyEntry(s, inLibrary(aRows(s), i % 2 === 0 ? "Messing poliert" : "Blau"), library, "de", words);
    const rows = aRows(s);
    for (const filter of ["all", "document", "library", "own"] as const) {
      const groups = groupRows(visibleRows(rows, filter, ""));
      expect(groups.document.length).toBe(rows.filter((r) => r.origin === "document" && (filter !== "own" || r.sourceKind === "own") && filter !== "library").length);
      expect(groups.library.length).toBe(filter === "all" || filter === "library" ? library.appearances.length : 0);
    }
    // The group of the document lists every entry of the document, the newest last: the list may have to scroll to it, but none is left out.
    const shown = groupRows(visibleRows(rows, "all", "")).document;
    expect(shown.length).toBe(s.getSnapshot().appearances?.length);
    expect(shown.map((r) => r.id)).toEqual((s.getSnapshot().appearances ?? []).map((a) => a.id));
  });
});

describe("copying", () => {
  it("copies a library appearance into the document as a changeable entry that keeps its link to the library, in one undo step", () => {
    const s = store();
    const before = undoDepth(s);
    const r = copyEntry(s, inLibrary(aRows(s), "Messing poliert"), library, "de", words);
    expect(r.ok).toBe(true);
    const copy = findRow(aRows(s), r.ok ? r.key : "")!;
    expect(copy).toMatchObject({ origin: "document", sourceKind: "copy", libraryKey: "brass", name: "Messing poliert", baseColor: "#e0b64a", metalness: 1, roughness: 0.2 });
    expect(undoDepth(s)).toBe(before + 1);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
    // The copy is changeable.
    expect(changeAppearance(s, copy.id!, { baseColor: "#112233" }).ok).toBe(true);
  });

  it("gives a copy of a library entry a free name when the document has one of that name already", () => {
    const s = store();
    copyEntry(s, inLibrary(aRows(s), "Messing poliert"), library, "de", words);
    const again = copyEntry(s, inLibrary(aRows(s), "Messing poliert"), library, "de", words);
    expect(again.ok).toBe(true);
    expect(aRows(s).map((r) => r.name).filter((n) => n.startsWith("Messing poliert"))).toEqual(["Messing poliert", "Messing poliert (2)", "Messing poliert"]);
  });

  it("copies an entry of the document as an own entry named (Kopie), without the link to the library and without any use", () => {
    const s = store();
    const r = copyEntry(s, byName(aRows(s), "Look y2"), library, "de", words);
    const copy = findRow(aRows(s), r.ok ? r.key : "")!;
    expect(copy).toMatchObject({ name: "Look y2 (Kopie)", sourceKind: "own", libraryKey: null, usage: 0, baseColor: "#336699", metalness: 0.1, roughness: 0.5 });
    const second = copyEntry(s, byName(aRows(s), "Look y2"), library, "de", words);
    expect(findRow(aRows(s), second.ok ? second.key : "")!.name).toBe("Look y2 (Kopie 2)");
  });

  it("copies the pictures, the clear coat and the glow of an entry with it", () => {
    const base = documentWith(), picture = { checksum: "a".repeat(64), type: "png" as const, width: 64, height: 32, bytes: 900 };
    const rich = { texture: { color: picture, height: picture, tileWidth: 40, tileHeight: 20, rotation: 30, relief: 0.4 }, clearcoat: 0.6, glow: { color: "#ffcc88", strength: 2 } };
    const s = new DocumentStore({ ...base, format: DOCUMENT_FORMAT_SURFACES, appearances: base.appearances!.map((a) => (a.id === "y2" ? { ...a, ...rich } : a)) });
    const r = copyEntry(s, byName(aRows(s), "Look y2"), library, "de", words);
    expect(r.ok).toBe(true);
    expect(s.getSnapshot().appearances!.find((a) => a.name === "Look y2 (Kopie)")).toMatchObject(rich);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });

  it("copies a library material together with the library appearance it names, in ONE undo step, and links the two", () => {
    const s = store();
    const before = undoDepth(s);
    const r = copyEntry(s, inLibrary(mRows(s), "Messing"), library, "de", words);
    expect(r.ok).toBe(true);
    expect(undoDepth(s)).toBe(before + 1);
    const doc = s.getSnapshot();
    const made = doc.materials!.find((m) => `doc:${m.id}` === (r.ok ? r.key : ""))!;
    expect(made).toMatchObject({ name: "Messing (2)", density: 8.47, source: "library", libraryId: "brass" });
    const look = doc.appearances!.find((a) => a.id === made.appearance)!;
    expect(look).toMatchObject({ name: "Messing poliert", baseColor: "#e0b64a", source: "library", libraryId: "brass" });
    expect(documentProblems(doc)).toEqual([]);
    // One undo takes the material and its look away together.
    s.undo();
    expect(s.getSnapshot().materials!.map((m) => m.id)).toEqual(["x1", "x5"]);
    expect(s.getSnapshot().appearances!.map((a) => a.id)).toEqual(["y2", "y3"]);
  });

  it("reuses the appearance an earlier copy brought instead of adding it again", () => {
    const s = store();
    // y3 is the copy of the library appearance "blue" already.
    const r = copyEntry(s, inLibrary(mRows(s), "Stoff"), library, "de", words);
    expect(r.ok).toBe(true);
    const doc = s.getSnapshot();
    expect(doc.appearances).toHaveLength(2);
    expect(doc.materials!.find((m) => `doc:${m.id}` === (r.ok ? r.key : ""))!.appearance).toBe("y3");
  });

  it("does not reuse an earlier copy whose values were changed since: that look is not the library entry any more", () => {
    const s = store();
    updateAppearance(s, "y3", { baseColor: "#ff0000" });
    const r = copyEntry(s, inLibrary(mRows(s), "Stoff"), library, "de", words);
    expect(r.ok).toBe(true);
    const doc = s.getSnapshot();
    expect(doc.appearances).toHaveLength(3);
    const made = doc.materials!.find((m) => `doc:${m.id}` === (r.ok ? r.key : ""))!;
    expect(made.appearance).not.toBe("y3");
    expect(doc.appearances!.find((a) => a.id === made.appearance)).toMatchObject({ baseColor: "#336699", libraryId: "blue" });
    // A copy that only differs in the letter case of its colour is still the entry.
    const upper = documentWith();
    const t = new DocumentStore({ ...upper, appearances: upper.appearances!.map((a) => (a.id === "y3" ? { ...a, baseColor: "#336699".toUpperCase() } : a)) });
    copyEntry(t, inLibrary(mRows(t), "Stoff"), library, "de", words);
    expect(t.getSnapshot().appearances).toHaveLength(2);
  });

  it("copies a library material that names no appearance with nothing else, and a material of the document with its link", () => {
    const s = store();
    const heavy = copyEntry(s, inLibrary(mRows(s), "Schwer"), library, "de", words);
    const made = s.getSnapshot().materials!.find((m) => `doc:${m.id}` === (heavy.ok ? heavy.key : ""))!;
    expect(made.appearance).toBeUndefined();
    expect(s.getSnapshot().appearances).toHaveLength(2);
    const own = copyEntry(s, byName(mRows(s), "Stoff x1"), library, "de", words);
    const copy = s.getSnapshot().materials!.find((m) => `doc:${m.id}` === (own.ok ? own.key : ""))!;
    expect(copy).toMatchObject({ name: "Stoff x1 (Kopie)", density: 7.85, source: "custom", appearance: "y2" });
    expect(copy.libraryId).toBeUndefined();
  });

  it("names the English words in English, and refuses a library row the library does not know", () => {
    const s = store();
    const r = copyEntry(s, inLibrary(aRows(s, "en"), "Brass polished"), library, "en", { ...words, copy: "copy" });
    expect(findRow(aRows(s, "en"), r.ok ? r.key : "")!.name).toBe("Brass polished");
    const ghost = { ...inLibrary(aRows(s), "Blau"), libraryKey: "nope", key: "lib:nope" };
    const fail = copyEntry(s, ghost, library, "de", words);
    expect(fail).toEqual({ ok: false, reason: 'The library has no appearance "nope".' });
    const ghostMaterial = { ...inLibrary(mRows(s), "Stoff"), libraryKey: "nope", key: "lib:nope" };
    expect(copyEntry(s, ghostMaterial, library, "de", words)).toEqual({ ok: false, reason: 'The library has no material "nope".' });
  });
});

describe("deleting", () => {
  it("says what a delete takes with it: the bodies that use the entry and the materials that name an appearance", () => {
    const s = store();
    const doc = s.getSnapshot();
    expect(deleteImpact(doc, byName(aRows(s), "Look y2"))).toEqual({ bodies: 1, materials: 1 });
    expect(deleteImpact(doc, byName(aRows(s), "Blau (Kopie)"))).toEqual({ bodies: 1, materials: 0 });
    expect(deleteImpact(doc, byName(mRows(s), "Stoff x1"))).toEqual({ bodies: 2, materials: 0 });
    expect(deleteImpact(doc, byName(mRows(s), "Messing"))).toEqual({ bodies: 0, materials: 0 });
    expect(deleteImpact(doc, aRows(s).find((r) => r.origin === "library")!)).toEqual({ bodies: 0, materials: 0 });
  });

  it("takes a material off every body in the SAME undo step and one undo brings it all back", () => {
    const s = store();
    const before = undoDepth(s);
    const r = deleteEntry(s, byName(mRows(s), "Stoff x1"));
    expect(r.ok).toBe(true);
    const doc = s.getSnapshot();
    expect(doc.materials!.map((m) => m.id)).toEqual(["x5"]);
    expect(doc.components[0]!.bodies.map((b) => b.material)).toEqual([undefined, undefined, undefined]);
    expect(documentProblems(doc)).toEqual([]);
    expect(undoDepth(s)).toBe(before + 1);
    s.undo();
    expect(s.getSnapshot().components[0]!.bodies.map((b) => b.material)).toEqual(["x1", "x1", undefined]);
    expect(s.getSnapshot().materials!.map((m) => m.id)).toEqual(["x1", "x5"]);
  });

  it("takes an appearance off every body and every material that names it in the same undo step", () => {
    const s = store();
    const before = undoDepth(s);
    expect(deleteEntry(s, byName(aRows(s), "Look y2")).ok).toBe(true);
    const doc = s.getSnapshot();
    expect(doc.appearances!.map((a) => a.id)).toEqual(["y3"]);
    expect(doc.materials!.find((m) => m.id === "x1")!.appearance).toBeUndefined();
    expect(doc.components[0]!.bodies[0]!.appearance).toBeUndefined();
    expect(documentProblems(doc)).toEqual([]);
    expect(undoDepth(s)).toBe(before + 1);
  });

  it("refuses a row of the library", () => {
    const s = store();
    const lib = aRows(s).find((r) => r.origin === "library")!;
    expect(deleteEntry(s, lib)).toEqual({ ok: false, reason: "An entry of the library cannot be deleted." });
  });

  it("leaves a document without an empty list when the last entry goes", () => {
    const s = store();
    for (const id of ["x1", "x5"]) deleteEntry(s, mRows(s).find((r) => r.key === `doc:${id}`)!);
    expect("materials" in s.getSnapshot()).toBe(false);
  });
});

describe("changing", () => {
  it("changes the fields of an entry of the document as one undo step and makes no step for a change that changes nothing", () => {
    const s = store();
    const before = undoDepth(s);
    expect(changeAppearance(s, "y2", { baseColor: "#aabbcc", metalness: 0.9 })).toEqual({ ok: true, key: "doc:y2" });
    expect(changeMaterial(s, "x1", { density: 2.7, name: "Aluminium" })).toEqual({ ok: true, key: "doc:x1" });
    expect(undoDepth(s)).toBe(before + 2);
    expect(changeAppearance(s, "y2", { baseColor: "#aabbcc" })).toEqual({ ok: true, key: "doc:y2" });
    expect(undoDepth(s)).toBe(before + 2);
    expect(aRows(s)[0]).toMatchObject({ baseColor: "#aabbcc", metalness: 0.9 });
    expect(mRows(s)[0]).toMatchObject({ name: "Aluminium", density: 2.7 });
  });

  it("changes a copy from the library too, and says what is wrong when a value is not valid", () => {
    const s = store();
    expect(changeMaterial(s, "x5", { density: 9 }).ok).toBe(true);
    expect(changeMaterial(s, "x5", { density: 0 })).toEqual({ ok: false, reason: 'The value of "density" is not valid.' });
    expect(changeMaterial(s, "x5", { density: MAX_MATERIAL_DENSITY + 1 }).ok).toBe(false);
    expect(changeMaterial(s, "x5", { name: "  " })).toEqual({ ok: false, reason: 'The value of "name" is not valid.' });
    expect(changeAppearance(s, "y2", { baseColor: "#12345" })).toEqual({ ok: false, reason: 'The value of "baseColor" is not valid.' });
    expect(changeAppearance(s, "y2", { roughness: 1.5 }).ok).toBe(false);
    expect(changeAppearance(s, "nope", { roughness: 1 })).toEqual({ ok: false, reason: 'The entry "nope" is not in the document.' });
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });
});

describe("opening the dialog", () => {
  it("has its own event name and says that no window listens when none does", () => {
    expect(OPEN_MATERIALS_EVENT).toMatch(/:open-materials$/);
    expect(requestMaterialsDialog()).toEqual({ ok: false, reason: "No main window is listening." });
  });
});
