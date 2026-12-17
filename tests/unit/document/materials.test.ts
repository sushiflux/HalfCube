// Physical materials and appearances of the document: the rules the schema cannot say, assigning to bodies and components as one undo step,
// deleting an entry together with every use of it, that old documents stay valid and that the engine's input does not change.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import {
  MAX_MATERIAL_DENSITY,
  addAppearance,
  addMaterial,
  appearanceUsage,
  deleteAppearance,
  deleteMaterial,
  findAppearance,
  findMaterial,
  isDensity,
  isHexColour,
  materialUsage,
  materialsProblems,
  setBodyAppearance,
  setBodyMaterial,
  setFaceAppearances,
  updateAppearance,
  updateMaterial,
  withBodyMaterial,
  withFaceAppearances,
} from "../../../app/src/document/materials.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Appearance, Body, HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: id === "b3" || id === "b4" ? "f2" : "f1", visible: true, ...extra });
const material = (id: string, extra: Partial<PhysicalMaterial> = {}): PhysicalMaterial => ({ id, name: `Stoff ${id}`, density: 7.85, source: "custom", ...extra });
const appearance = (id: string, extra: Partial<Appearance> = {}): Appearance => ({ id, name: `Look ${id}`, baseColor: "#336699", metalness: 0, roughness: 0.5, source: "custom", ...extra });

function documentWith(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-materials" });
  return {
    ...base,
    nextId: 20,
    components: [
      { id: "root", name: "Teil", bodies: [body("b1", { material: "x1", appearance: "y2" }), body("b2")] },
      { id: "c2", name: "Halter", bodies: [body("b3", { material: "x1", faceAppearances: [{ face: "f2:end", appearance: "y2" }, { face: "f2:side:l1", appearance: "y3" }] }), body("b4")] },
    ],
    materials: [material("x1", { appearance: "y2" }), material("x5", { density: 1.24 })],
    appearances: [appearance("y2"), appearance("y3", { baseColor: "#C03020" })],
  };
}

const store = () => new DocumentStore(documentWith());

function undoDepth(s: DocumentStore): number {
  let n = 0;
  while (s.undo()) n += 1;
  for (let i = 0; i < n; i++) s.redo();
  return n;
}

const bodyOf = (s: DocumentStore, id: string): Body => s.getSnapshot().components.flatMap((c) => c.bodies).find((b) => b.id === id)!;

describe("the document with materials", () => {
  it("is valid, and so is a document from before the fields", () => {
    expect(documentProblems(documentWith())).toEqual([]);
    const old = createEmptyDocument({ rootName: "Teil", documentId: "doc-old" });
    expect(documentProblems(old)).toEqual([]);
    expect(old.materials).toBeUndefined();
    expect(old.appearances).toBeUndefined();
    expect(old.settings.massUnit).toBeUndefined();
  });

  it("keeps the order of the fields in the file: the lists after the analyses, the body fields after the transparency", () => {
    const doc: HalfCubeDocument = { ...documentWith(), analyses: [], views: [] };
    const text = serializeDocument(doc);
    expect(text.indexOf('"materials"')).toBeGreaterThan(text.indexOf('"analyses"'));
    expect(text.indexOf('"appearances"')).toBeGreaterThan(text.indexOf('"materials"'));
    expect(JSON.parse(serializeDocument(JSON.parse(text) as HalfCubeDocument))).toEqual(JSON.parse(text));
  });

  it("refuses an unknown field of an entry and a mass unit that does not exist (the schema is strict)", () => {
    const doc = documentWith();
    expect(documentProblems({ ...doc, appearances: [{ ...appearance("y2"), opacity: 0.5 }, appearance("y3")] }).join()).toContain("document.appearances[0].opacity is not a field");
    expect(documentProblems({ ...doc, materials: [{ ...material("x1"), colour: "#fff" }, material("x5")] }).join()).toContain("document.materials[0].colour is not a field");
    expect(documentProblems({ ...doc, settings: { ...doc.settings, massUnit: "oz" } }).join()).toContain("document.settings.massUnit");
    for (const unit of ["g", "kg", "lb"] as const) expect(documentProblems({ ...doc, settings: { ...doc.settings, massUnit: unit } })).toEqual([]);
  });
});

describe("the values", () => {
  it("takes a density above 0 up to the limit and nothing else", () => {
    for (const v of [0.001, 1, 1.24, 7.85, 22.6, MAX_MATERIAL_DENSITY]) expect(isDensity(v), `${v}`).toBe(true);
    for (const v of [0, -1, 25.0001, 1000, Number.NaN, Infinity, "7", null, undefined]) expect(isDensity(v), `${String(v)}`).toBe(false);
  });

  it("takes a colour written #rrggbb", () => {
    for (const v of ["#000000", "#ffffff", "#C03020", "#e8c76b"]) expect(isHexColour(v), `${v}`).toBe(true);
    for (const v of ["000000", "#fff", "#12345", "#1234567", "#gggggg", "red", "", "#e8c76bff", null, 3]) expect(isHexColour(v), `${String(v)}`).toBe(false);
  });
});

describe("materialsProblems", () => {
  const problems = (patch: Partial<HalfCubeDocument>): string => materialsProblems({ ...documentWith(), ...patch }).join("\n");

  it("has nothing to say about a good document", () => {
    expect(materialsProblems(documentWith())).toEqual([]);
  });

  it("names a density outside the range and a colour that is not #rrggbb, with the path", () => {
    expect(problems({ materials: [material("x1", { density: 0 })] })).toContain("document.materials[0].density (x1)");
    expect(problems({ materials: [material("x1", { density: 26 })] })).toContain("document.materials[0].density (x1)");
    expect(problems({ appearances: [appearance("y2", { baseColor: "blue" })] })).toContain('document.appearances[0].baseColor (y2) is "blue"');
    expect(problems({ appearances: [appearance("y2", { metalness: 1.5 })] })).toContain("document.appearances[0].metalness (y2)");
    expect(problems({ appearances: [appearance("y2", { roughness: -0.1 })] })).toContain("document.appearances[0].roughness (y2)");
  });

  it("names an empty name and an id used twice (also across the two lists)", () => {
    expect(problems({ materials: [material("x1", { name: "  " })] })).toContain("document.materials[0].name (x1) is empty");
    expect(problems({ appearances: [appearance("y2"), appearance("y2")] })).toContain('document.appearances[1] uses the id "y2"');
    expect(problems({ materials: [material("x1"), material("y2")] })).toContain('document.materials[1] uses the id "y2"');
  });

  it("keeps a name to 200 characters (code points) and a list to 4096 entries, in the check of the document and in the edits", () => {
    const long = "ä".repeat(201);
    expect(problems({ materials: [material("x1", { name: "ä".repeat(200) })] })).toBe("");
    expect(problems({ materials: [material("x1", { name: long })] })).toContain("document.materials[0].name (x1) has 201 characters; a name has at most 200.");
    expect(problems({ appearances: [appearance("y2", { name: long })] })).toContain("document.appearances[0].name (y2) has 201 characters");
    // An emoji is one character, not two.
    expect(problems({ materials: [material("x1", { name: "😀".repeat(200) })] })).toBe("");
    const manyMaterials = (n: number): PhysicalMaterial[] => Array.from({ length: n }, (_, i) => material(`m${i}`));
    const manyAppearances = (n: number): Appearance[] => Array.from({ length: n }, (_, i) => appearance(`a${i}`));
    expect(problems({ materials: manyMaterials(4096) })).not.toContain("entries");
    expect(problems({ materials: manyMaterials(4097) })).toContain("document.materials has 4097 entries; a document has at most 4096 materials.");
    expect(problems({ appearances: manyAppearances(4097) })).toContain("document.appearances has 4097 entries; a document has at most 4096 appearances.");
    const s = store();
    expect(addMaterial(s, { name: long, density: 1, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "name" });
    expect(addAppearance(s, { name: long, baseColor: "#336699", metalness: 0, roughness: 0.5, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "name" });
    expect(updateMaterial(s, "x1", { name: long })).toEqual({ ok: false, reason: "invalid", field: "name" });
    expect(updateAppearance(s, "y2", { name: long })).toEqual({ ok: false, reason: "invalid", field: "name" });
    const full = new DocumentStore({ ...documentWith(), materials: manyMaterials(4096), appearances: manyAppearances(4096), components: [{ id: "root", name: "Teil", bodies: [] }] });
    expect(addMaterial(full, { name: "Neu", density: 1, source: "custom" })).toEqual({ ok: false, reason: "too_many", max: 4096 });
    expect(addAppearance(full, { name: "Neu", baseColor: "#336699", metalness: 0, roughness: 0.5, source: "custom" })).toEqual({ ok: false, reason: "too_many", max: 4096 });
    expect(full.getSnapshot().materials).toHaveLength(4096);
  });

  it("takes a colour written in another letter case for the same colour: no change, no undo step", () => {
    const s = store();
    const before = undoDepth(s);
    expect(updateAppearance(s, "y3", { baseColor: "#c03020" })).toEqual({ ok: true, id: "y3", changed: false });
    expect(updateAppearance(s, "y3", { baseColor: "#C03020" })).toEqual({ ok: true, id: "y3", changed: false });
    expect(undoDepth(s)).toBe(before);
    expect(updateAppearance(s, "y3", { baseColor: "#c03021" })).toMatchObject({ ok: true, changed: true });
    expect(undoDepth(s)).toBe(before + 1);
  });

  it("names an id of a material or an appearance that a component, a body or a step uses as well, as the engine does", () => {
    const base = documentWith();
    const all = (doc: HalfCubeDocument): string => documentProblems(doc).join(" ");
    expect(all(base)).toBe("");
    const withMaterialId = (id: string): HalfCubeDocument => ({ ...base, materials: [material(id)], components: base.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: undefined, appearance: undefined, faceAppearances: undefined })) })) });
    expect(all(withMaterialId("root"))).toContain('document.materials[0] uses the id "root", which is already used elsewhere in the document (document.components[0])');
    expect(all(withMaterialId("c2"))).toContain('document.materials[0] uses the id "c2"');
    expect(all(withMaterialId("b3"))).toContain('which is already used elsewhere in the document (document.materials[0])');
    const stepped: HalfCubeDocument = { ...withMaterialId("x9"), timeline: [{ id: "x9", type: "sketch", name: "S", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] } } as never] };
    expect(all(stepped)).toContain('document.timeline[0] uses the id "x9", which is already used elsewhere in the document (document.materials[0])');
    const look: HalfCubeDocument = { ...base, appearances: [appearance("b4")] , materials: [], components: base.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: undefined, appearance: undefined, faceAppearances: undefined })) })) };
    expect(all(look)).toContain('document.components[1].bodies[1] uses the id "b4"');
  });

  it("does not say a material and an appearance with one id twice: materialsProblems names that one", () => {
    const doc = { ...documentWith(), materials: [material("y2")], appearances: [appearance("y2")] };
    expect(documentProblems({ ...doc, components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: undefined, appearance: undefined, faceAppearances: undefined })) })) }).filter((p) => p.includes('"y2"'))).toHaveLength(1);
  });

  it("names every id that leads nowhere: of a body, of a face, of a material", () => {
    const doc = documentWith();
    const withBody = (extra: Partial<Body>): HalfCubeDocument => ({ ...doc, components: [{ ...doc.components[0]!, bodies: [body("b1", extra)] }] });
    expect(materialsProblems(withBody({ material: "x9" })).join()).toContain('document.components[0].bodies[0].material (b1) names "x9"');
    expect(materialsProblems(withBody({ appearance: "y9" })).join()).toContain('document.components[0].bodies[0].appearance (b1) names "y9"');
    expect(materialsProblems(withBody({ faceAppearances: [{ face: "f2:end", appearance: "y9" }] })).join()).toContain("document.components[0].bodies[0].faceAppearances[0].appearance");
    expect(materialsProblems(withBody({ appearance: "x1" })).join()).toContain('names "x1", which is no appearance');
    expect(problems({ materials: [material("x1", { appearance: "y9" })] })).toContain('document.materials[0].appearance (x1) names "y9"');
  });

  it("keeps one stored form: no empty lists, no face twice", () => {
    expect(problems({ materials: [] })).toContain("document.materials is empty");
    expect(problems({ appearances: [] })).toContain("document.appearances is empty");
    const doc = documentWith();
    const withFaces = (faceAppearances: Body["faceAppearances"]): HalfCubeDocument => ({ ...doc, components: [{ ...doc.components[0]!, bodies: [body("b1", { faceAppearances })] }] });
    expect(materialsProblems(withFaces([])).join()).toContain("faceAppearances (b1) is empty");
    expect(materialsProblems(withFaces([{ face: "f2:end", appearance: "y2" }, { face: "f2:end", appearance: "y3" }])).join()).toContain('lists the face "f2:end" a second time');
  });

  it("is part of the document check, which runs it only on a document that matches the schema", () => {
    expect(documentProblems({ ...documentWith(), materials: [material("x1", { density: 99 })] }).join()).toContain("document.materials[0].density");
    expect(documentProblems({ ...documentWith(), materials: [material("x1", { density: 99 })] }).filter((p) => p.includes("density"))).toHaveLength(1);
  });

  it("is not told about a face name that the body no longer has: the entry stays", () => {
    const doc = documentWith();
    const gone: HalfCubeDocument = { ...doc, components: [{ ...doc.components[0]!, bodies: [body("b1", { faceAppearances: [{ face: "f9:gone", appearance: "y2" }] })] }] };
    expect(materialsProblems(gone)).toEqual([]);
  });
});

describe("assigning a material", () => {
  it("makes a body of the material in one undo step and undoes in one", () => {
    const s = store();
    const result = setBodyMaterial(s, { bodies: ["b2"] }, "x5");
    expect(result).toEqual({ ok: true, changed: true, bodies: ["b2"] });
    expect(bodyOf(s, "b2").material).toBe("x5");
    expect(undoDepth(s)).toBe(1);
    s.undo();
    expect(bodyOf(s, "b2").material).toBeUndefined();
  });

  it("writes a component's material into all its bodies, however many, as one step", () => {
    const s = store();
    const result = setBodyMaterial(s, { components: ["c2"], bodies: ["b2"] }, "x5");
    expect(result).toEqual({ ok: true, changed: true, bodies: ["b2", "b3", "b4"] });
    expect(["b2", "b3", "b4"].map((id) => bodyOf(s, id).material)).toEqual(["x5", "x5", "x5"]);
    expect(bodyOf(s, "b1").material).toBe("x1");
    expect(undoDepth(s)).toBe(1);
  });

  it("takes the material off with null and writes no field then", () => {
    const s = store();
    setBodyMaterial(s, { bodies: ["b1"] }, null);
    expect("material" in bodyOf(s, "b1")).toBe(false);
  });

  it("makes no undo step and leaves the document clean when nothing changes", () => {
    const s = store();
    const before = s.getSnapshot();
    expect(setBodyMaterial(s, { bodies: ["b1", "b3"] }, "x1")).toEqual({ ok: true, changed: false, bodies: ["b1", "b3"] });
    expect(setBodyMaterial(s, { bodies: ["b2"] }, null)).toEqual({ ok: true, changed: false, bodies: ["b2"] });
    expect(s.getSnapshot()).toBe(before);
    expect(undoDepth(s)).toBe(0);
  });

  it("refuses an unknown material and an unknown target, and changes nothing", () => {
    const s = store();
    expect(setBodyMaterial(s, { bodies: ["b1"] }, "x9")).toEqual({ ok: false, reason: "unknown_material", id: "x9" });
    expect(setBodyMaterial(s, { bodies: ["b9"] }, "x1")).toEqual({ ok: false, reason: "unknown_target", kind: "body", id: "b9" });
    expect(setBodyMaterial(s, { components: ["c9"] }, "x1")).toEqual({ ok: false, reason: "unknown_target", kind: "component", id: "c9" });
    expect(undoDepth(s)).toBe(0);
  });

  it("leaves the identity of everything it does not touch", () => {
    const before = documentWith();
    const after = withBodyMaterial(before, ["b2"], "x5");
    expect(after.components[1]).toBe(before.components[1]);
    expect(after.components[0]!.bodies[0]).toBe(before.components[0]!.bodies[0]);
    expect(after.materials).toBe(before.materials);
    expect(withBodyMaterial(before, ["b1"], "x1")).toBe(before);
  });
});

describe("assigning an appearance", () => {
  it("sets and clears the body's own appearance as one step each", () => {
    const s = store();
    expect(setBodyAppearance(s, { bodies: ["b2", "b4"] }, "y3")).toEqual({ ok: true, changed: true, bodies: ["b2", "b4"] });
    expect(bodyOf(s, "b4").appearance).toBe("y3");
    expect(undoDepth(s)).toBe(1);
    setBodyAppearance(s, { components: ["root"] }, null);
    expect(["b1", "b2"].map((id) => "appearance" in bodyOf(s, id))).toEqual([false, false]);
    expect(undoDepth(s)).toBe(2);
  });

  it("refuses an unknown appearance", () => {
    const s = store();
    expect(setBodyAppearance(s, { bodies: ["b1"] }, "y9")).toEqual({ ok: false, reason: "unknown_appearance", id: "y9" });
    expect(setBodyAppearance(s, { bodies: ["b1"] }, "x1")).toEqual({ ok: false, reason: "unknown_appearance", id: "x1" });
  });

  it("sets faces of one body: changes the ones listed, adds the new ones, keeps the others, one step", () => {
    const s = store();
    expect(setFaceAppearances(s, "b3", ["f2:end", "f2:top"], "y3")).toEqual({ ok: true, changed: true, bodies: ["b3"] });
    expect(bodyOf(s, "b3").faceAppearances).toEqual([
      { face: "f2:end", appearance: "y3" },
      { face: "f2:side:l1", appearance: "y3" },
      { face: "f2:top", appearance: "y3" },
    ]);
    expect(undoDepth(s)).toBe(1);
  });

  it("takes faces back to the body's own and drops the field when none is left", () => {
    const s = store();
    setFaceAppearances(s, "b3", ["f2:end"], null);
    expect(bodyOf(s, "b3").faceAppearances).toEqual([{ face: "f2:side:l1", appearance: "y3" }]);
    setFaceAppearances(s, "b3", ["f2:side:l1", "f2:never-there"], null);
    expect("faceAppearances" in bodyOf(s, "b3")).toBe(false);
    expect(undoDepth(s)).toBe(2);
  });

  it("makes no step for faces that are as asked, and refuses an unknown body or appearance", () => {
    const s = store();
    expect(setFaceAppearances(s, "b3", ["f2:end"], "y2")).toEqual({ ok: true, changed: false, bodies: ["b3"] });
    expect(setFaceAppearances(s, "b3", ["f2:other"], null)).toEqual({ ok: true, changed: false, bodies: ["b3"] });
    expect(setFaceAppearances(s, "b9", ["f2:end"], "y2")).toEqual({ ok: false, reason: "unknown_target", kind: "body", id: "b9" });
    expect(setFaceAppearances(s, "b3", ["f2:end"], "y9")).toEqual({ ok: false, reason: "unknown_appearance", id: "y9" });
    expect(undoDepth(s)).toBe(0);
  });

  it("never guesses a face: a body that lost a face keeps the entry", () => {
    const doc = withFaceAppearances(documentWith(), "b1", ["f9:gone"], "y2");
    expect(doc.components[0]!.bodies[0]!.faceAppearances).toEqual([{ face: "f9:gone", appearance: "y2" }]);
    expect(documentProblems(doc)).toEqual([]);
  });
});

describe("deleting a material", () => {
  it("takes it off every body in the same one undo step, and says how many it was on", () => {
    const s = store();
    expect(materialUsage(s.getSnapshot(), "x1")).toBe(2);
    expect(deleteMaterial(s, "x1")).toEqual({ ok: true, bodies: 2 });
    expect(findMaterial(s.getSnapshot(), "x1")).toBeUndefined();
    expect(["b1", "b3"].map((id) => "material" in bodyOf(s, id))).toEqual([false, false]);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
    expect(undoDepth(s)).toBe(1);
    s.undo();
    expect(bodyOf(s, "b1").material).toBe("x1");
    expect(findMaterial(s.getSnapshot(), "x1")).toBeDefined();
  });

  it("leaves the appearance the material named, and the other materials", () => {
    const s = store();
    deleteMaterial(s, "x1");
    expect(findAppearance(s.getSnapshot(), "y2")).toBeDefined();
    expect(findMaterial(s.getSnapshot(), "x5")).toBeDefined();
  });

  it("drops the list when the last material goes", () => {
    const s = store();
    deleteMaterial(s, "x1");
    deleteMaterial(s, "x5");
    expect("materials" in s.getSnapshot()).toBe(false);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });

  it("refuses an unknown id without a step", () => {
    const s = store();
    expect(deleteMaterial(s, "x9")).toEqual({ ok: false, reason: "unknown_entry", id: "x9" });
    expect(undoDepth(s)).toBe(0);
  });
});

describe("deleting an appearance", () => {
  it("takes it off every body, face and material in one undo step", () => {
    const s = store();
    expect(appearanceUsage(s.getSnapshot(), "y2")).toBe(2);
    expect(deleteAppearance(s, "y2")).toEqual({ ok: true, bodies: 2 });
    const doc = s.getSnapshot();
    expect(findAppearance(doc, "y2")).toBeUndefined();
    expect("appearance" in bodyOf(s, "b1")).toBe(false);
    expect(bodyOf(s, "b3").faceAppearances).toEqual([{ face: "f2:side:l1", appearance: "y3" }]);
    expect("appearance" in findMaterial(doc, "x1")!).toBe(false);
    expect(documentProblems(doc)).toEqual([]);
    expect(undoDepth(s)).toBe(1);
    s.undo();
    expect(bodyOf(s, "b1").appearance).toBe("y2");
    expect(findMaterial(s.getSnapshot(), "x1")!.appearance).toBe("y2");
  });

  it("drops the face field when its last entry goes and the list when the last appearance goes", () => {
    const s = store();
    deleteAppearance(s, "y3");
    expect(bodyOf(s, "b3").faceAppearances).toEqual([{ face: "f2:end", appearance: "y2" }]);
    deleteAppearance(s, "y2");
    expect("faceAppearances" in bodyOf(s, "b3")).toBe(false);
    expect("appearances" in s.getSnapshot()).toBe(false);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });

  it("refuses an unknown id without a step", () => {
    const s = store();
    expect(deleteAppearance(s, "y9")).toEqual({ ok: false, reason: "unknown_entry", id: "y9" });
    expect(deleteAppearance(s, "x1")).toEqual({ ok: false, reason: "unknown_entry", id: "x1" });
    expect(undoDepth(s)).toBe(0);
  });
});

describe("adding and changing entries", () => {
  it("adds a material with a new id of kind x as one step", () => {
    const s = store();
    const result = addMaterial(s, { name: "Messing", density: 8.47, source: "library", libraryId: "brass", appearance: "y2" });
    expect(result).toMatchObject({ ok: true, changed: true });
    const id = (result as { id: string }).id;
    expect(id).toMatch(/^x\d+$/);
    expect(findMaterial(s.getSnapshot(), id)).toEqual({ id, name: "Messing", density: 8.47, source: "library", libraryId: "brass", appearance: "y2" });
    expect(documentProblems(s.getSnapshot())).toEqual([]);
    expect(undoDepth(s)).toBe(1);
  });

  it("adds an appearance with a new id of kind y, and the first entry makes the list", () => {
    const s = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-empty" }));
    const first = addAppearance(s, { name: "Rot", baseColor: "#ff0000", metalness: 0, roughness: 1, source: "custom" });
    expect(first).toMatchObject({ ok: true });
    expect((first as { id: string }).id).toMatch(/^y\d+$/);
    expect(s.getSnapshot().appearances).toHaveLength(1);
    const second = addAppearance(s, { name: "Blau", baseColor: "#0000ff", metalness: 0, roughness: 1, source: "custom" });
    expect((second as { id: string }).id).not.toBe((first as { id: string }).id);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });

  it("refuses wrong input and names the field, without a step", () => {
    const s = store();
    expect(addMaterial(s, { name: "", density: 1, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "name" });
    expect(addMaterial(s, { name: "Gold", density: 0, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "density" });
    expect(addMaterial(s, { name: "Gold", density: 30, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "density" });
    expect(addMaterial(s, { name: "Gold", density: 19.3, source: "custom", appearance: "y9" })).toEqual({ ok: false, reason: "unknown_appearance", id: "y9" });
    expect(addAppearance(s, { name: "x", baseColor: "red", metalness: 0, roughness: 0, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "baseColor" });
    expect(addAppearance(s, { name: "x", baseColor: "#ff0000", metalness: 2, roughness: 0, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "metalness" });
    expect(addAppearance(s, { name: "x", baseColor: "#ff0000", metalness: 0, roughness: -1, source: "custom" })).toEqual({ ok: false, reason: "invalid", field: "roughness" });
    expect(undoDepth(s)).toBe(0);
  });

  it("changes a material's density and appearance link as one step; the same values are no step", () => {
    const s = store();
    expect(updateMaterial(s, "x5", { density: 1.27 })).toEqual({ ok: true, id: "x5", changed: true });
    expect(findMaterial(s.getSnapshot(), "x5")!.density).toBe(1.27);
    expect(updateMaterial(s, "x5", { density: 1.27, name: "Stoff x5" })).toEqual({ ok: true, id: "x5", changed: false });
    expect(updateMaterial(s, "x5", { appearance: "y3" })).toMatchObject({ changed: true });
    expect(updateMaterial(s, "x5", { appearance: null })).toMatchObject({ changed: true });
    expect("appearance" in findMaterial(s.getSnapshot(), "x5")!).toBe(false);
    expect(updateMaterial(s, "x5", { density: -3 })).toEqual({ ok: false, reason: "invalid", field: "density" });
    expect(updateMaterial(s, "x5", { appearance: "y9" })).toEqual({ ok: false, reason: "unknown_appearance", id: "y9" });
    expect(updateMaterial(s, "x9", { density: 2 })).toEqual({ ok: false, reason: "unknown_entry", id: "x9" });
    expect(undoDepth(s)).toBe(3);
  });

  it("changes an appearance's values as one step", () => {
    const s = store();
    expect(updateAppearance(s, "y3", { baseColor: "#00FF00", roughness: 0.1 })).toEqual({ ok: true, id: "y3", changed: true });
    expect(findAppearance(s.getSnapshot(), "y3")).toMatchObject({ baseColor: "#00FF00", roughness: 0.1 });
    expect(updateAppearance(s, "y3", { baseColor: "#00FF00" })).toMatchObject({ changed: false });
    expect(updateAppearance(s, "y3", { baseColor: "green" })).toEqual({ ok: false, reason: "invalid", field: "baseColor" });
    expect(undoDepth(s)).toBe(1);
  });
});
