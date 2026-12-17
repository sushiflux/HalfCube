// What the dialog "Physisches Material" works on and says: the bodies and components the selection stands for, what they are made of now, the list of
// materials with the search, and the mass a material would give them.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Body, HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import {
  NO_MATERIAL,
  choiceOf,
  currentMaterial,
  densityOfChoice,
  densityText,
  documentValue,
  libraryValue,
  massOfBodies,
  materialOptions,
  matchesSearch,
  targetsOf,
} from "../../../app/src/screens/main/material-model.ts";

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: "f1", visible: true, ...extra });
const material = (id: string, name: string, density: number): PhysicalMaterial => ({ id, name, density, source: "custom" });

function documentWith(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-dialog" });
  return {
    ...base,
    components: [
      { id: "root", name: "Teil", bodies: [body("b1", { material: "x1" }), body("b2", { material: "x2" })] },
      { id: "c2", name: "Halter", bodies: [body("b3"), body("b4")] },
    ],
    materials: [material("x1", "Stahl", 7.85), material("x2", "Messing", 8.47)],
  };
}
const library = shippedLibrary();

describe("the targets", () => {
  const doc = documentWith();

  it("are the bodies of a selection in the view: a face, an edge or a corner counts as its body", () => {
    const t = targetsOf(doc, [{ kind: "face", bodyId: "b2", faceId: 1 }, { kind: "body", bodyId: "b1" }, { kind: "edge", bodyId: "b2", edgeId: 0 }], null);
    expect(t.targets).toEqual({ bodies: ["b2", "b1"], components: [] });
    expect(t.bodyIds).toEqual(["b1", "b2"]);
    expect(t.names).toEqual(["Körper b2", "Körper b1"]);
  });

  it("are a whole component as itself, and its bodies are not listed a second time", () => {
    const t = targetsOf(doc, [{ kind: "component", componentId: "c2" }, { kind: "body", bodyId: "b3" }, { kind: "body", bodyId: "b1" }], null);
    expect(t.targets).toEqual({ bodies: ["b1"], components: ["c2"] });
    expect(t.bodyIds).toEqual(["b1", "b3", "b4"]);
    expect(t.names).toEqual(["Körper b1", "Halter"]);
  });

  it("come from the row selected in the tree when nothing is selected in the view", () => {
    expect(targetsOf(doc, [], { kind: "body", bodyId: "b4" }).bodyIds).toEqual(["b4"]);
    expect(targetsOf(doc, [], { kind: "component", componentId: "c2" }).bodyIds).toEqual(["b3", "b4"]);
    // The top component stands for everything below it.
    expect(targetsOf(doc, [], { kind: "component", componentId: "root" }).bodyIds).toEqual(["b1", "b2", "b3", "b4"]);
    expect(targetsOf(doc, [], { kind: "sketch" }).bodyIds).toEqual([]);
    // What the view selects wins over the tree row.
    expect(targetsOf(doc, [{ kind: "body", bodyId: "b1" }], { kind: "body", bodyId: "b4" }).bodyIds).toEqual(["b1"]);
  });

  it("are empty for things that are no body (a plane, a sketch) and for ids the document does not have", () => {
    expect(targetsOf(doc, [{ kind: "plane", plane: "xy" }, { kind: "body", bodyId: "gone" }, { kind: "component", componentId: "gone" }], null).bodyIds).toEqual([]);
  });
});

describe("what the bodies are made of now", () => {
  const doc = documentWith();
  it("is one material, several, or none", () => {
    expect(currentMaterial(doc, ["b1"])).toEqual({ kind: "single", id: "x1" });
    expect(currentMaterial(doc, ["b1", "b2"])).toEqual({ kind: "mixed" });
    expect(currentMaterial(doc, ["b1", "b3"])).toEqual({ kind: "mixed" });
    expect(currentMaterial(doc, ["b3", "b4"])).toEqual({ kind: "none" });
    expect(currentMaterial(doc, [])).toEqual({ kind: "none" });
  });
});

describe("the list", () => {
  const doc = documentWith();
  const options = (section: "document" | "library", query = "", keep = "", lang: "de" | "en" = "de") => materialOptions(doc, library, section, query, lang, true, "Kein Material", keep);

  it("starts the document's list with no material, and writes the density behind each name", () => {
    expect(options("document").map((o) => o.value)).toEqual([NO_MATERIAL, "doc:x1", "doc:x2"]);
    expect(options("document")[1]!.label).toBe("Stahl · 7,85 g/cm³");
  });

  it("lists the whole library in the language of the interface", () => {
    const all = options("library");
    expect(all).toHaveLength(library.materials.length);
    expect(all.find((o) => o.value === libraryValue("brass"))!.label).toBe("Messing CW614N · 8,47 g/cm³");
    expect(options("library", "", "", "en").find((o) => o.value === libraryValue("brass"))!.label).toBe("Brass CW614N · 8,47 g/cm³");
  });

  it("narrows by the search, in either language of a library name, in any case", () => {
    expect(options("library", "alu").map((o) => o.value)).toEqual([libraryValue("al6061"), libraryValue("al6082")]);
    expect(options("library", "STAINLESS").map((o) => o.value)).toEqual([libraryValue("ss14301"), libraryValue("ss14404")]);
    expect(options("library", "6061 alu").map((o) => o.value)).toEqual([libraryValue("al6061")]);
    expect(options("library", "gibtsnicht")).toEqual([]);
    expect(options("document", "mess").map((o) => o.value)).toEqual(["doc:x2"]);
  });

  it("keeps the chosen entry in the list whatever the search says and whichever list is shown", () => {
    expect(options("document", "mess", "doc:x1").map((o) => o.value)).toEqual(["doc:x1", "doc:x2"]);
    expect(options("library", "alu", "doc:x1").map((o) => o.value)).toEqual(["doc:x1", libraryValue("al6061"), libraryValue("al6082")]);
    expect(options("library", "", "doc:x99").some((o) => o.value === "doc:x99")).toBe(false);
  });

  it("reads a value back into a choice", () => {
    expect(choiceOf(NO_MATERIAL)).toEqual({ from: "none" });
    expect(choiceOf(documentValue("x1"))).toEqual({ from: "document", id: "x1" });
    expect(choiceOf(libraryValue("pla"))).toEqual({ from: "library", key: "pla" });
    expect(choiceOf("")).toBeNull();
    expect(choiceOf("doc:")).toBeNull();
  });

  it("matches words of the search anywhere in the names", () => {
    expect(matchesSearch("", "x")).toBe(true);
    expect(matchesSearch("  a  b ", "alpha beta")).toBe(true);
    expect(matchesSearch("a c", "alpha beta")).toBe(false);
  });

  it("writes the density with the decimal sign of the language, without trailing zeros", () => {
    expect(densityText(1.24, true)).toBe("1,24 g/cm³");
    expect(densityText(2.7, false)).toBe("2.7 g/cm³");
    expect(densityText(8, false)).toBe("8 g/cm³");
  });
});

describe("the mass a choice would give", () => {
  const doc = documentWith();
  it("takes the density of the document's material or the library's entry; none for no material", () => {
    expect(densityOfChoice(doc, library, "doc:x1")).toBe(7.85);
    expect(densityOfChoice(doc, library, libraryValue("pla"))).toBe(1.24);
    expect(densityOfChoice(doc, library, NO_MATERIAL)).toBeUndefined();
    expect(densityOfChoice(doc, library, "doc:x99")).toBeUndefined();
    expect(densityOfChoice(doc, library, "")).toBeUndefined();
  });

  it("is the sum of volume times density, and no number when a volume is missing", () => {
    expect(massOfBodies([1000, 2000], 7.85)).toBeCloseTo(23.55, 12);
    expect(massOfBodies([1000, undefined], 7.85)).toBeNull();
    expect(massOfBodies([1000, 0], 7.85)).toBeNull();
    expect(massOfBodies([1000], undefined)).toBeNull();
    expect(massOfBodies([], 7.85)).toBeNull();
  });
});
