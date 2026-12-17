// The page side of the geometry export: which bodies go into the file by default (the shown ones), the request export.bodies with the names, colours
// and components of the document, the sketches a DXF file can hold, and the checks of the engine's answer (the bytes inside the payload, a body of an
// older rebuild). The engine itself is a stand-in here; the real one writes and reads back every format in engine/tests/unit/export/export_test.cpp.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Appearance, HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { bodiesCommand, defaultExportBodies, exportableSketches, fileName200, fileOf, sketchCommand, staleBodies, visibleBodyIds } from "../../../app/src/export/engine-export.ts";
import type { ModelView } from "../../../app/src/model/editors.ts";

const red: Appearance = { id: "y2", name: "Rot", baseColor: "#c0392b", metalness: 0, roughness: 0.6, source: "custom" };
const brass: Appearance = { id: "y1", name: "Messing", baseColor: "#C8A23A", metalness: 1, roughness: 0.3, source: "custom" };
const steel: PhysicalMaterial = { id: "m1", name: "Stahl", density: 7.85, source: "custom", appearance: "y1" };

function document(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Halter", documentId: "doc" });
  return {
    ...base,
    appearances: [red, brass],
    materials: [steel],
    components: [
      {
        id: "root",
        name: "Halter",
        bodies: [
          { id: "b1", name: "Platte", createdBy: "f1", visible: true, appearance: "y2" },
          { id: "b2", name: "Stift", createdBy: "f2", visible: false, material: "m1" },
        ],
      },
      { id: "c2", name: "Antrieb", bodies: [{ id: "b3", name: "Welle", createdBy: "f3", visible: true }] },
    ],
  };
}
const view = {
  bodies: [
    { id: "b1", preview: false, meshKey: "k1" },
    { id: "b2", preview: false, meshKey: "k2" },
    { id: "b3", preview: false, meshKey: "k3" },
  ],
  steps: [
    { featureId: "f6", state: "ok" },
    { featureId: "f7", state: "error" },
    { featureId: "f8", state: "warning" },
  ],
} as unknown as ModelView;

describe("which bodies", () => {
  it("are the shown ones by default, in document order; all of them when every body is hidden", () => {
    expect(visibleBodyIds(document(), view)).toEqual(["b1", "b3"]);
    expect(defaultExportBodies(document(), view)).toEqual(["b1", "b3"]);
    const hidden = document();
    hidden.components = hidden.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, visible: false })) }));
    expect(defaultExportBodies(hidden, view)).toEqual(["b1", "b2", "b3"]);
  });

  it("leave out a body the model does not have now (a preview body or one a step used up)", () => {
    const fewer = { ...view, bodies: [{ id: "b1", preview: true, meshKey: "k1" }, { id: "b3", preview: false, meshKey: "k3" }] } as unknown as ModelView;
    expect(defaultExportBodies(document(), fewer)).toEqual(["b3"]);
  });
});

describe("the request", () => {
  it("names each body with its name, its own or its material's colour (none follows the theme) and its component, the file after the top component", () => {
    expect(bodiesCommand(document(), ["b3", "b1", "b2"], "step", "fine")).toEqual({
      type: "export.bodies",
      format: "step",
      bodies: [
        { body: "b1", name: "Platte", color: "#c0392b", component: "Halter", componentId: "root" },
        { body: "b2", name: "Stift", color: "#c8a23a", component: "Halter", componentId: "root" },
        { body: "b3", name: "Welle", component: "Antrieb", componentId: "c2" },
      ],
      components: [
        { id: "root", name: "Halter" },
        { id: "c2", name: "Antrieb", parent: "root" },
      ],
      title: "Halter",
    });
  });

  it("says how the components lie in each other: parents first, only those around a chosen body, the top one only in STEP", () => {
    const doc = document();
    // c3 stands before the component it lies in, as after moving one into another.
    doc.components.splice(1, 0, { id: "c3", name: "Lager", parent: "c2", bodies: [] }, { id: "c4", name: "Leer", bodies: [] });
    doc.components[1]!.bodies = doc.components.find((c) => c.id === "c2")!.bodies.splice(0);
    expect(bodiesCommand(doc, ["b1", "b3"], "step", "fine").components).toEqual([
      { id: "root", name: "Halter" },
      { id: "c2", name: "Antrieb", parent: "root" },
      { id: "c3", name: "Lager", parent: "c2" },
    ]);
    const mesh = bodiesCommand(doc, ["b1", "b3"], "3mf", "fine");
    expect(mesh.components).toEqual([
      { id: "c2", name: "Antrieb" },
      { id: "c3", name: "Lager", parent: "c2" },
    ]);
    // A body of the top component lies at the top of the file.
    expect(mesh.bodies.map((b) => b.componentId)).toEqual([undefined, "c3"]);
    expect(bodiesCommand(doc, ["b3"], "obj", "fine").components).toHaveLength(2);
  });

  it("names no tree where there is none to tell: bodies of the top component alone, STL, IGES, and a file for a slicer", () => {
    expect(bodiesCommand(document(), ["b1", "b2"], "step", "fine")).not.toHaveProperty("components");
    expect(bodiesCommand(document(), ["b1", "b3"], "stl", "fine")).not.toHaveProperty("components");
    expect(bodiesCommand(document(), ["b1", "b3"], "iges", "fine")).not.toHaveProperty("components");
    expect(bodiesCommand(document(), ["b1", "b3"], "3mf", "fine", false)).not.toHaveProperty("components");
  });

  it("sends the id of each component with its name, so two components of one name stay two assemblies", () => {
    const doc = document();
    doc.components[1]!.name = "Halter";
    const sent = bodiesCommand(doc, ["b1", "b3"], "step", "normal").bodies;
    expect(sent.map((b) => [b.component, b.componentId])).toEqual([
      ["Halter", "root"],
      ["Halter", "c2"],
    ]);
  });

  it("sends the quality only for the mesh formats", () => {
    expect(bodiesCommand(document(), ["b1"], "3mf", "coarse")).toMatchObject({ quality: "coarse" });
    expect(bodiesCommand(document(), ["b1"], "stl", "fine")).toMatchObject({ quality: "fine" });
    expect(bodiesCommand(document(), ["b1"], "obj", "normal")).toMatchObject({ quality: "normal" });
    expect(bodiesCommand(document(), ["b1"], "iges", "fine")).not.toHaveProperty("quality");
  });

  it("makes every name one the engine takes: control characters become blanks, at most 200 characters", () => {
    expect(fileName200("a\u0000b\u007fc\u0085d\te")).toBe("a b c d e");
    expect(Array.from(fileName200("ä".repeat(300)))).toHaveLength(200);
    expect(fileName200("😀".repeat(201))).toBe("😀".repeat(200));
    const doc = document();
    doc.components[0]!.name = "";
    expect(bodiesCommand(doc, ["b1"], "stl", "normal")).not.toHaveProperty("title");
  });

  it("DXF asks for one sketch; the sketches on offer are those that worked in the model, in timeline order", () => {
    expect(sketchCommand("f6")).toEqual({ type: "export.sketch", format: "dxf", sketch: "f6" });
    const sketch = (id: string, name: string) => ({ id, type: "sketch", name, component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] } });
    const doc = { timeline: [sketch("f6", "Grundriss"), sketch("f7", "Kaputt"), { id: "f9", type: "extrude", name: "Extrusion" }, sketch("f8", "Warnung")] } as unknown as HalfCubeDocument;
    expect(exportableSketches(doc, view)).toEqual([
      { id: "f6", name: "Grundriss" },
      { id: "f8", name: "Warnung" },
    ]);
  });
});

describe("the answer", () => {
  it("is the bytes of the file, copied out of the payload", () => {
    const payload = new Uint8Array([9, 9, 1, 2, 3, 9]).buffer;
    const bytes = fileOf({ file: { offset: 2, byteLength: 3 } }, payload);
    expect([...bytes]).toEqual([1, 2, 3]);
    expect(bytes.buffer).not.toBe(payload);
  });

  it("refuses a file outside the payload, an empty one and a missing payload", () => {
    const payload = new Uint8Array(4).buffer;
    expect(() => fileOf({ file: { offset: 2, byteLength: 3 } }, payload)).toThrow(/outside its bytes/);
    expect(() => fileOf({ file: { offset: 0, byteLength: 0 } }, payload)).toThrow(/outside its bytes/);
    expect(() => fileOf({ file: { offset: 0, byteLength: 1 } }, null)).toThrow(/outside its bytes/);
  });

  it("names the bodies the engine wrote from another rebuild than the shown one", () => {
    expect(staleBodies({ bodies: [{ body: "b1", meshKey: "k1" }, { body: "b3", meshKey: "old" }, { body: "b9", meshKey: "k9" }] }, view)).toEqual(["b3", "b9"]);
    expect(staleBodies({ bodies: [{ body: "b1", meshKey: "k1" }] }, view)).toEqual([]);
  });
});
