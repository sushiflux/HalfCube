// A coordinate system in the browser folder "Konstruktion": one row with one eye, and its seven parts below it.
import { describe, expect, it } from "vitest";
import { constructionStepIds, withConstructionVisible } from "../../../app/src/document/construction-visible.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { CoordinateSystemFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { buildTree, initiallyExpanded, pickRefOfRow, rowMenuOf, selectedRowGone, viewRefOfRow, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { systemStates } from "../../../app/src/viewport/coordinate-system-view.ts";
import { okResult, setup } from "../commands/helpers.ts";

const text: TreeText = {
  origin: "Ursprung",
  planes: { xy: "Oben (XY)", xz: "Vorne (XZ)", yz: "Rechts (YZ)" },
  axes: { x: "X-Achse", y: "Y-Achse", z: "Z-Achse" },
  sketches: "Skizzen",
  bodies: "Körper",
  construction: "Konstruktion",
  systemParts: { xy: "XY-Ebene", xz: "XZ-Ebene", yz: "YZ-Ebene", x: "X-Achse", y: "Y-Achse", z: "Z-Achse", origin: "Ursprung" },
};
const system = (id: string, visible = true): CoordinateSystemFeature => ({
  id,
  type: "coordinateSystem",
  name: `System ${id}`,
  component: "root",
  visible,
  definition: { kind: "axes", origin: { kind: "originPoint" }, xAxis: { kind: "originAxis", axis: "x" }, second: "y", secondAxis: { kind: "originAxis", axis: "y" } },
});
const docWith = (...f: CoordinateSystemFeature[]): HalfCubeDocument => ({ ...createEmptyDocument({ rootName: "Teil" }), timeline: f });
const rowsOf = (doc: HalfCubeDocument, ...opened: string[]) => buildTree({ doc, steps: [], expanded: new Set([...initiallyExpanded, ...opened]), text }).filter((r) => r.kind === "datum");

describe("a coordinate system in the tree", () => {
  it("is one closed row with its eye and the symbol of the kind", () => {
    expect(rowsOf(docWith(system("f1"), system("f2", false)))).toEqual([
      expect.objectContaining({ id: "datum:f1", label: "System f1", depth: 2, hasChildren: true, expanded: false, datum: "fnCoordSystem", eye: { shown: true, covered: false } }),
      expect.objectContaining({ id: "datum:f2", eye: { shown: false, covered: false } }),
    ]);
  });

  it("opens into its seven parts, each a row of its own without an eye, named by its own words and never by the origin planes' words", () => {
    const rows = rowsOf(docWith(system("f1"), system("f2")), "datum:f1");
    expect(rows.map((r) => r.id)).toEqual(["datum:f1", "datum:f1:xy", "datum:f1:xz", "datum:f1:yz", "datum:f1:x", "datum:f1:y", "datum:f1:z", "datum:f1:origin", "datum:f2"]);
    const parts = rows.slice(1, 8);
    expect(parts.map((r) => [r.part, r.label, r.datum])).toEqual([
      ["xy", "XY-Ebene", "plane"],
      ["xz", "XZ-Ebene", "plane"],
      ["yz", "YZ-Ebene", "plane"],
      ["x", "X-Achse", "axis"],
      ["y", "Y-Achse", "axis"],
      ["z", "Z-Achse", "axis"],
      ["origin", "Ursprung", "point"],
    ]);
    for (const r of parts) expect(r).toMatchObject({ depth: 3, hasChildren: false, featureId: "f1" });
    expect(parts.some((r) => r.eye !== undefined)).toBe(false);
    expect(parts.some((r) => r.label.includes("Oben") || r.label.includes("(") || r.label.includes("System"))).toBe(false);
  });

  it("has the menu of its step on the system row and none on a part: a part is no step of its own", () => {
    const rows = rowsOf(docWith(system("f1")), "datum:f1");
    for (const r of rows) expect(rowMenuOf(r)).toBe(r.id === "datum:f1" ? "step" : null);
  });

  it("drops the selection of a part when its system is gone, and keeps it while the system exists", () => {
    const doc = docWith(system("f1"));
    expect(selectedRowGone("datum:f1:xy", doc)).toBe(false);
    expect(selectedRowGone("datum:f1", doc)).toBe(false);
    expect(selectedRowGone("datum:f1:xy", docWith())).toBe(true);
    expect(selectedRowGone("datum:f1", docWith())).toBe(true);
    expect(selectedRowGone("origin", docWith())).toBe(false);
  });
});

describe("what the 3D view marks for a selected tree row", () => {
  const rows = buildTree({ doc: docWith(system("f1")), steps: [], expanded: new Set([...initiallyExpanded, "datum:f1"]), text });
  const row = (id: string) => rows.find((r) => r.id === id);

  it("is the whole coordinate system for its row, by the bare step id", () => {
    expect(viewRefOfRow(row("datum:f1"))).toEqual({ kind: "construction", stepId: "f1" });
  });

  it("is the one part for a part row", () => {
    expect(viewRefOfRow(row("datum:f1:xy"))).toEqual({ kind: "construction", stepId: "f1:xy" });
    expect(viewRefOfRow(row("datum:f1:origin"))).toEqual({ kind: "construction", stepId: "f1:origin" });
  });

  it("is the step itself for a plane, axis or point row, and nothing for other rows", () => {
    const plain = buildTree({ doc: { ...createEmptyDocument({ rootName: "Teil" }), timeline: [{ id: "f2", type: "constructionPlane", name: "Ebene", component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } } }] }, steps: [], expanded: new Set(initiallyExpanded), text });
    expect(viewRefOfRow(plain.find((r) => r.id === "datum:f2"))).toEqual({ kind: "construction", stepId: "f2" });
    expect(viewRefOfRow(plain.find((r) => r.id === "folder:construction"))).toBeNull();
    expect(viewRefOfRow(plain.find((r) => r.kind === "component"))).toBeNull();
    expect(viewRefOfRow(undefined)).toBeNull();
  });

  it("names for a running command an origin plane and every construction row, and nothing for other rows", () => {
    const open = buildTree({ doc: docWith(system("f1")), steps: [], expanded: new Set([...initiallyExpanded, "origin", "datum:f1"]), text });
    const at = (id: string) => open.find((r) => r.id === id)!;
    expect(pickRefOfRow(at("plane:xz"))).toEqual({ kind: "plane", plane: "xz" });
    expect(pickRefOfRow(at("datum:f1:xy"))).toEqual({ kind: "construction", stepId: "f1:xy" });
    expect(pickRefOfRow(open.find((r) => r.kind === "component")!)).toBeNull();
  });

  it("makes the view draw the system selected: all seven parts for the row, one part for a part row", () => {
    const whole = systemStates("f1", null, [viewRefOfRow(row("datum:f1"))!]);
    expect(Object.values(whole).every((s) => s === "selected")).toBe(true);
    const one = systemStates("f1", null, [viewRefOfRow(row("datum:f1:yz"))!]);
    expect(one.yz).toBe("selected");
    expect(one.xy).toBe("rest");
    expect(one.x).toBe("rest");
    expect(systemStates("f2", null, [viewRefOfRow(row("datum:f1"))!]).xy).toBe("rest");
  });
});

describe("the eye of a coordinate system", () => {
  it("is one of the construction eyes", () => {
    const doc = docWith(system("f1"), system("f2"));
    expect(constructionStepIds(doc)).toEqual(["f1", "f2"]);
    expect(withConstructionVisible(doc, ["f2"], false).timeline.map((f) => "visible" in f && f.visible)).toEqual([true, false]);
  });

  it("is switched by the command of the construction eyes", async () => {
    const { commands, store } = setup();
    store.commit({ ...store.getSnapshot(), timeline: [system("f7")] });
    expect(okResult(await commands.run("construction.setVisible", { steps: ["f7"], visible: false }))).toEqual({ steps: ["f7"], visible: false, changed: true });
    expect(store.getSnapshot().timeline[0]).toMatchObject({ visible: false });
  });
});
