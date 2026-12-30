// The dot of a body row of the browser tree: which rows have one, what it and its tip say (material, density, appearance, faces, see-through value),
// and that the rows of the tree carry it through buildTree.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Appearance, Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { lookOf } from "../../../app/src/materials/appearance.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { dotTipParts } from "../../../app/src/screens/main/AppearanceDot.tsx";
import { buildTree, rowAppearanceOf } from "../../../app/src/screens/main/tree-model.ts";

const brass: Appearance = { id: "y1", name: "Messing", baseColor: "#c8a23a", metalness: 1, roughness: 0.3, source: "custom" };
const red: Appearance = { id: "y2", name: "Rot", baseColor: "#c0392b", metalness: 0, roughness: 0.6, source: "custom" };
const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: "f1", visible: true, ...extra });
const make = (bodies: Body[]): HalfCubeDocument => ({
  ...createEmptyDocument({ rootName: "Teil", documentId: "doc-tree" }),
  appearances: [brass, red],
  materials: [
    { id: "m1", name: "Messing CuZn37", density: 8.47, source: "custom", appearance: "y1" },
    { id: "m2", name: "Ohne", density: 1.5, source: "custom" },
  ],
  components: [{ id: "root", name: "Teil", bodies }],
});
const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

describe("rowAppearanceOf", () => {
  const doc = make([]);
  it("has nothing for a body without appearance and material", () => {
    expect(rowAppearanceOf(doc, body("b1"))).toBeUndefined();
  });
  it("shows the body's own appearance", () => {
    expect(rowAppearanceOf(doc, body("b1", { appearance: "y2" }))).toEqual({ look: lookOf(red), name: "Rot", fromMaterial: false, faces: 0, material: null });
  });
  it("shows the appearance of the material, with the material for the tip", () => {
    expect(rowAppearanceOf(doc, body("b1", { material: "m1" }))).toEqual({ look: lookOf(brass), name: "Messing", fromMaterial: true, faces: 0, material: { name: "Messing CuZn37", density: 8.47 } });
  });
  it("keeps a material without an appearance for the tip only", () => {
    expect(rowAppearanceOf(doc, body("b1", { material: "m2" }))).toMatchObject({ look: null, name: null, material: { name: "Ohne", density: 1.5 } });
  });
  it("counts the faces with an appearance of their own", () => {
    expect(rowAppearanceOf(doc, body("b1", { faceAppearances: [{ face: "a", appearance: "y1" }, { face: "b", appearance: "y2" }] }))).toMatchObject({ look: null, faces: 2 });
  });
});

describe("the tip of the dot", () => {
  const doc = make([]);
  it("names material, density, appearance and the see-through value, in the language", () => {
    const appearance = rowAppearanceOf(doc, body("b1", { appearance: "y2", material: "m2" }))!;
    expect(dotTipParts(de, { label: "Deckel", transparency: 25 }, appearance, true)).toEqual(["Deckel", "Material: Ohne", "Dichte 1,5 g/cm³", "Erscheinungsbild: Rot", "Durchsichtigkeit 25 %"]);
    expect(dotTipParts(en, { label: "Lid" }, appearance, false)).toEqual(["Lid", "Material: Ohne", "Density 1.5 g/cm³", "Appearance: Rot"]);
  });
  it("says where the appearance comes from and how many faces have their own", () => {
    const fromMaterial = rowAppearanceOf(doc, body("b1", { material: "m1" }))!;
    expect(dotTipParts(de, { label: "A" }, fromMaterial, true).at(-1)).toBe("Erscheinungsbild: Messing, vom Erscheinungsbild des Materials");
    const faces = rowAppearanceOf(doc, body("b1", { faceAppearances: [{ face: "a", appearance: "y1" }] }))!;
    expect(dotTipParts(de, { label: "A" }, faces, true)).toEqual(["A", "1 Fläche mit eigenem Erscheinungsbild"]);
  });
  it("says the theme colour for a material without an appearance", () => {
    expect(dotTipParts(de, { label: "A" }, rowAppearanceOf(doc, body("b1", { material: "m2" }))!, true).at(-1)).toBe("Farbe des Themas");
  });
});

describe("the tree rows", () => {
  it("give a body row its dot data and a body without appearance none", () => {
    const doc = make([body("b1", { appearance: "y1" }), body("b2"), body("b3", { appearance: "y2" })]);
    const rows = buildTree({
      doc,
      steps: [],
      expanded: new Set(["component:root", "folder:bodies"]),
      text: { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper" },
    }).filter((r) => r.kind === "body");
    expect(rows.map((r) => r.appearance?.look?.color ?? null)).toEqual(["#c8a23a", null, "#c0392b"]);
  });
});
