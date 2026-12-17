// Making bodies of a material the user picked in the dialog: a material of the document, an entry of the library (copied in once, with its appearance), or
// none; everything is one undo step, a choice that changes nothing is none, and an unknown target or entry changes nothing.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addMaterial, appearancesOf, findMaterial, materialsOf } from "../../../app/src/document/materials.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { applyMaterial, documentCopyOfMaterial } from "../../../app/src/materials/assign.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: id === "b3" || id === "b4" ? "f2" : "f1", visible: true, ...extra });

function makeStore(): DocumentStore {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-assign" });
  const doc: HalfCubeDocument = {
    ...base,
    components: [
      { id: "root", name: "Teil", bodies: [body("b1"), body("b2")] },
      { id: "c2", name: "Halter", bodies: [body("b3"), body("b4")] },
    ],
  };
  return new DocumentStore(doc);
}

const library = shippedLibrary();
const undoDepth = (s: DocumentStore): number => {
  let n = 0;
  while (s.undo()) n++;
  for (let i = 0; i < n; i++) s.redo();
  return n;
};
const materialsOfBodies = (s: DocumentStore): (string | undefined)[] => s.getSnapshot().components.flatMap((c) => c.bodies.map((b) => b.material));

describe("a library entry", () => {
  it("is copied into the document with its appearance and the bodies are made of the copy, as one undo step", () => {
    const store = makeStore();
    const before = undoDepth(store);
    const result = applyMaterial(store, { bodies: ["b1"], components: ["c2"] }, { from: "library", key: "brass" }, library, "de");
    expect(result).toMatchObject({ ok: true, changed: true, bodies: ["b1", "b3", "b4"] });
    const doc = store.getSnapshot();
    const copy = findMaterial(doc, (result as { materialId: string }).materialId)!;
    expect(copy).toMatchObject({ name: "Messing CW614N", density: 8.47, source: "library", libraryId: "brass" });
    expect(appearancesOf(doc)).toHaveLength(1);
    expect(appearancesOf(doc)[0]).toMatchObject({ name: "Messing", source: "library", libraryId: "brass", metalness: 1 });
    expect(copy.appearance).toBe(appearancesOf(doc)[0]!.id);
    expect(materialsOfBodies(store)).toEqual([copy.id, undefined, copy.id, copy.id]);
    expect(documentProblems(doc)).toEqual([]);
    expect(undoDepth(store)).toBe(before + 1);
    store.undo();
    expect(materialsOf(store.getSnapshot())).toHaveLength(0);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(0);
  });

  it("names the copy in the language asked for", () => {
    const store = makeStore();
    const result = applyMaterial(store, { bodies: ["b1"] }, { from: "library", key: "brass" }, library, "en");
    expect(findMaterial(store.getSnapshot(), (result as { materialId: string }).materialId)!.name).toBe("Brass CW614N");
  });

  it("is copied once: choosing it again uses the copy and makes no new step when nothing changes", () => {
    const store = makeStore();
    applyMaterial(store, { bodies: ["b1"] }, { from: "library", key: "pla" }, library, "de");
    const depth = undoDepth(store);
    const again = applyMaterial(store, { bodies: ["b2"] }, { from: "library", key: "pla" }, library, "de");
    expect(again).toMatchObject({ ok: true, changed: true });
    expect(materialsOf(store.getSnapshot())).toHaveLength(1);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
    expect(undoDepth(store)).toBe(depth + 1);
    const same = applyMaterial(store, { bodies: ["b1", "b2"] }, { from: "library", key: "pla" }, library, "de");
    expect(same).toMatchObject({ ok: true, changed: false });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("two entries that share an appearance share its copy", () => {
    const store = makeStore();
    applyMaterial(store, { bodies: ["b1"] }, { from: "library", key: "al6061" }, library, "de");
    applyMaterial(store, { bodies: ["b2"] }, { from: "library", key: "al6082" }, library, "de");
    expect(materialsOf(store.getSnapshot())).toHaveLength(2);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
  });

  it("is copied again when the user edited the copy (it is another material then)", () => {
    const store = makeStore();
    applyMaterial(store, { bodies: ["b1"] }, { from: "library", key: "pla" }, library, "de");
    const copy = materialsOf(store.getSnapshot())[0]!;
    store.commit((d) => ({ ...d, materials: [{ ...copy, density: 1.3 }] }));
    expect(documentCopyOfMaterial(store.getSnapshot(), library.materials.find((m) => m.key === "pla")!, library)).toBeUndefined();
    applyMaterial(store, { bodies: ["b2"] }, { from: "library", key: "pla" }, library, "de");
    expect(materialsOf(store.getSnapshot()).map((m) => m.density)).toEqual([1.3, 1.24]);
  });

  it("changes nothing for a key the library does not have", () => {
    const store = makeStore();
    const doc = store.getSnapshot();
    expect(applyMaterial(store, { bodies: ["b1"] }, { from: "library", key: "unobtainium" }, library, "de")).toEqual({ ok: false, reason: "unknown_library_entry", id: "unobtainium" });
    expect(store.getSnapshot()).toBe(doc);
  });
});

describe("a material of the document", () => {
  it("is assigned as one undo step, and again it is no step", () => {
    const store = makeStore();
    const added = addMaterial(store, { name: "Eigen", density: 3, source: "custom" });
    const id = (added as { id: string }).id;
    const depth = undoDepth(store);
    expect(applyMaterial(store, { components: ["root"] }, { from: "document", id }, library, "de")).toMatchObject({ ok: true, changed: true, materialId: id });
    expect(materialsOfBodies(store)).toEqual([id, id, id, id]);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(applyMaterial(store, { components: ["root"] }, { from: "document", id }, library, "de")).toMatchObject({ ok: true, changed: false });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("refuses an id the document does not have", () => {
    const store = makeStore();
    expect(applyMaterial(store, { bodies: ["b1"] }, { from: "document", id: "x99" }, library, "de")).toEqual({ ok: false, reason: "unknown_material", id: "x99" });
  });
});

describe("no material, and unknown targets", () => {
  it("takes the material off as one step", () => {
    const store = makeStore();
    applyMaterial(store, { bodies: ["b1", "b2"] }, { from: "library", key: "pla" }, library, "de");
    const depth = undoDepth(store);
    expect(applyMaterial(store, { bodies: ["b1"] }, { from: "none" }, library, "de")).toMatchObject({ ok: true, changed: true, materialId: null });
    expect(materialsOfBodies(store)[0]).toBeUndefined();
    expect(undoDepth(store)).toBe(depth + 1);
    expect(applyMaterial(store, { bodies: ["b1"] }, { from: "none" }, library, "de")).toMatchObject({ ok: true, changed: false });
  });

  it("changes nothing, not even the lists, for a body or component that is not there", () => {
    const store = makeStore();
    const doc = store.getSnapshot();
    expect(applyMaterial(store, { bodies: ["zz"] }, { from: "library", key: "pla" }, library, "de")).toEqual({ ok: false, reason: "unknown_target", kind: "body", id: "zz" });
    expect(applyMaterial(store, { components: ["zz"] }, { from: "library", key: "pla" }, library, "de")).toMatchObject({ ok: false, reason: "unknown_target", kind: "component" });
    expect(store.getSnapshot()).toBe(doc);
  });
});
