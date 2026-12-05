// The browser folder "Konstruktion": the construction steps with the eye of each and of the folder.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { buildTree, CONSTRUCTION_FOLDER_ID, initiallyExpanded, type TreeText } from "../../../app/src/screens/main/tree-model.ts";

const text: TreeText = {
  origin: "Ursprung",
  planes: { xy: "Oben (XY)", xz: "Vorne (XZ)", yz: "Rechts (YZ)" },
  axes: { x: "X-Achse", y: "Y-Achse", z: "Z-Achse" },
  sketches: "Skizzen",
  bodies: "Körper",
  construction: "Konstruktion",
};

const plane = (id: string, visible = true): ConstructionPlaneFeature => ({ id, type: "constructionPlane", name: `Ebene ${id}`, component: "root", visible, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } } });
const axis = (id: string): ConstructionAxisFeature => ({ id, type: "constructionAxis", name: `Achse ${id}`, component: "root", visible: true, definition: { kind: "edge", edge: { body: "b1", edge: "e" } } });
const point = (id: string): ConstructionPointFeature => ({ id, type: "constructionPoint", name: `Punkt ${id}`, component: "root", visible: true, definition: { kind: "vertex", vertex: { body: "b1", vertex: "v" } } });
const docWith = (...f: (ConstructionPlaneFeature | ConstructionAxisFeature | ConstructionPointFeature)[]): HalfCubeDocument => ({ ...createEmptyDocument({ rootName: "Teil" }), timeline: f });
const open = new Set(initiallyExpanded);

describe("the folder Konstruktion", () => {
  it("is open when the window starts and lists the construction steps in timeline order, each with its symbol and its eye", () => {
    const rows = buildTree({ doc: docWith(plane("f1"), axis("f2"), point("f3")), steps: [], expanded: open, text });
    const at = rows.findIndex((r) => r.id === CONSTRUCTION_FOLDER_ID);
    expect(at).toBeGreaterThan(0);
    expect(rows[at]).toMatchObject({ kind: "folder", label: "Konstruktion", depth: 1, hasChildren: true, expanded: true });
    expect(rows.slice(at + 1).map((r) => [r.id, r.kind, r.datum, r.depth, r.featureId, r.eye])).toEqual([
      ["datum:f1", "datum", "plane", 2, "f1", { shown: true, covered: false }],
      ["datum:f2", "datum", "axis", 2, "f2", { shown: true, covered: false }],
      ["datum:f3", "datum", "point", 2, "f3", { shown: true, covered: false }],
    ]);
  });

  it("has an eye that is on while any step is shown and off only when every one is hidden", () => {
    const eye = (...f: ConstructionPlaneFeature[]) => buildTree({ doc: docWith(...f), steps: [], expanded: open, text }).find((r) => r.id === CONSTRUCTION_FOLDER_ID)?.eye;
    expect(eye(plane("f1"), plane("f2", false))).toEqual({ shown: true, covered: false });
    expect(eye(plane("f1", false), plane("f2", false))).toEqual({ shown: false, covered: false });
  });

  it("is not in the tree without a construction step, nor without its name", () => {
    expect(buildTree({ doc: docWith(), steps: [], expanded: open, text }).some((r) => r.id === CONSTRUCTION_FOLDER_ID)).toBe(false);
    const { construction: _name, ...withoutName } = text;
    expect(buildTree({ doc: docWith(plane("f1")), steps: [], expanded: open, text: withoutName }).some((r) => r.id === CONSTRUCTION_FOLDER_ID || r.kind === "datum")).toBe(false);
  });

  it("hides its rows when closed", () => {
    const rows = buildTree({ doc: docWith(plane("f1")), steps: [], expanded: new Set(["component:root"]), text });
    expect(rows.find((r) => r.id === CONSTRUCTION_FOLDER_ID)).toMatchObject({ expanded: false });
    expect(rows.some((r) => r.kind === "datum")).toBe(false);
  });

  it("marks a failed step like a sketch row", () => {
    const rows = buildTree({ doc: docWith(plane("f1")), steps: [{ featureId: "f1", state: "error", cached: false, ms: 0 }], expanded: open, text });
    expect(rows.find((r) => r.kind === "datum")?.state).toBe("error");
  });
});
