// Dragging a dimension in the select tool (screens/sketch/select-tool.ts, SketchSession): a press on the number or the line and a move carries the
// number (and with it the dimension line) along; length dimensions snap to the rows and numbers of their neighbours with a dashed guide, Ctrl
// switches that off, ONE undo step on release, Esc and the right mouse button put the number back, and the value is never touched (no solve, no
// value edit). The editor and the layer are the fakes of fakes.ts; the real editor's side is tests/unit/model/dimension-drag.test.ts and the page
// is tests/e2e/specs/sketch-dimension-drag.spec.ts.
import { beforeEach, describe, expect, it } from "vitest";
import type { EditOutcome, SketchView } from "../../../app/src/model/index.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

type DimView = SketchView["dimensions"][number];
const dim = (id: string, over: Partial<DimView> = {}): DimView => ({ id, kind: "distance", refs: ["l1"], value: { value: 40, unit: "mm" }, driving: true, label: { x: 20, y: 5 }, state: "ok", ...over });

let editor: FakeEditor;
let layer: FakeLayer;
let session: SketchSession;
let refusals: number;

/** Two horizontal lines (l1 below, l2 above) with a length each, and two horizontal lengths between loose points: the neighbours to snap to. */
function start(dimensions: DimView[]): void {
  editor = new FakeEditor();
  editor.seed({
    points: [["p1", 0, 0], ["p2", 40, 0], ["p3", 0, 30], ["p4", 40, 30], ["p5", 60, 0], ["p6", 90, 0]],
    lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]],
  });
  editor.view.dimensions.push(...dimensions);
  layer = new FakeLayer(editor);
  refusals = 0;
  session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => {
      refusals += 1;
      return Promise.resolve("cancel");
    },
    decimalComma: false,
  });
}
const calls = (name: string) => editor.calls.filter((c) => c.name === name);
const labelOf = (id: string) => editor.view.dimensions.find((d) => d.id === id)!.label;
const near = (a: { x: number; y: number }, x: number, y: number) => {
  expect(a.x).toBeCloseTo(x, 9);
  expect(a.y).toBeCloseTo(y, 9);
};

/** Presses on the number of a dimension (what the overlay does), at its label, and moves the pointer to (u, v); the button stays down. */
async function grab(id: string, ctrl = false): Promise<{ x: number; y: number }> {
  const l = labelOf(id);
  const [x, y] = px(l.x, l.y);
  session.pointerMove(x, y, false, ctrl);
  await session.pointerDown(x, y, false, ctrl, { kind: "dimension", id });
  return l;
}
const dragTo = (u: number, v: number, ctrl = false): void => {
  const [x, y] = px(u, v);
  session.pointerMove(x, y, false, ctrl);
};
const release = async (u: number, v: number, ctrl = false): Promise<void> => {
  const [x, y] = px(u, v);
  await session.pointerUp(x, y, false, ctrl);
};

describe("dragging a dimension", () => {
  beforeEach(() => start([dim("d1")]));

  it("carries the number along with the pointer and changes the document once, on release, as one undo step", async () => {
    await grab("d1");
    expect(session.getState().selection).toEqual(["d1"]);
    dragTo(26, 9);
    dragTo(30, 12);
    near(labelOf("d1"), 30, 12);
    expect(session.getState().inProgress).toBe(true);
    expect(session.getState().prompt).toBe("dragLabel");
    expect(calls("moveLabel")).toHaveLength(0);
    expect(editor.undoSteps).toBe(0);
    await release(30, 12);
    expect(calls("moveLabel")).toHaveLength(1);
    expect(calls("moveLabel")[0]!.args[0]).toBe("d1");
    near(calls("moveLabel")[0]!.args[1] as { x: number; y: number }, 30, 12);
    expect(editor.undoSteps).toBe(1);
    expect(session.getState().inProgress).toBe(false);
    expect(session.getState().prompt).toBe("select");
  });

  it("keeps where the number was grabbed: it moves by the distance the pointer moved", async () => {
    // Grabbed 3 mm beside the middle of the number.
    const [gx, gy] = px(23, 5);
    session.pointerMove(gx, gy);
    await session.pointerDown(gx, gy, false, false, { kind: "dimension", id: "d1" });
    dragTo(33, 15);
    expect(session.getState().inProgress).toBe(true);
    near(labelOf("d1"), 30, 15);
  });

  it("changes neither the value nor the sketch: no dimension call, no solve, no point edit", async () => {
    await grab("d1");
    dragTo(35, -12);
    await release(35, -12);
    const names = new Set(editor.calls.map((c) => c.name));
    expect([...names].sort()).toEqual(["moveLabel", "previewLabel"]);
    expect(editor.view.dimensions[0]!.value).toEqual({ value: 40, unit: "mm" });
    expect(editor.drags).toHaveLength(0);
  });

  it("a press that moves less than the drag distance is a click: it selects and changes nothing", async () => {
    await grab("d1");
    dragTo(20.3, 5.2);
    await release(20.3, 5.2);
    expect(session.getState().selection).toEqual(["d1"]);
    expect(editor.calls).toEqual([]);
    near(labelOf("d1"), 20, 5);
  });

  it("brought back to where it was, nothing is committed", async () => {
    await grab("d1");
    dragTo(30, 12);
    dragTo(20, 5);
    await release(20, 5);
    expect(calls("moveLabel")).toHaveLength(0);
    expect(calls("cancelPreview")).toHaveLength(1);
    expect(editor.undoSteps).toBe(0);
  });

  it("Esc puts the number back, commits nothing, and the release afterwards does nothing", async () => {
    await grab("d1");
    dragTo(30, 12);
    near(labelOf("d1"), 30, 12);
    expect(session.escape()).toBe(true);
    near(labelOf("d1"), 20, 5);
    expect(session.getState().inProgress).toBe(false);
    dragTo(40, 20);
    await release(40, 20);
    expect(calls("moveLabel")).toHaveLength(0);
    near(labelOf("d1"), 20, 5);
    expect(editor.undoSteps).toBe(0);
  });

  it("the right mouse button cancels it like Esc (E101) and leaves the tool and the selection alone", async () => {
    await grab("d1");
    dragTo(30, 12);
    expect(session.cancelOpen()).toBe(true);
    near(labelOf("d1"), 20, 5);
    expect(session.getState().tool).toBe("select");
    expect(session.getState().selection).toEqual(["d1"]);
    await release(30, 12);
    expect(calls("moveLabel")).toHaveLength(0);
    // With nothing open the right button changes nothing.
    expect(session.cancelOpen()).toBe(false);
  });

  it("a refused move shows the message and puts the number back", async () => {
    editor.refuse = (name): EditOutcome | undefined => (name === "moveLabel" ? { ok: false, reason: "invalid", message: "No." } : undefined);
    await grab("d1");
    dragTo(30, 12);
    await release(30, 12);
    expect(refusals).toBe(1);
    near(labelOf("d1"), 20, 5);
  });

  it("only the select tool drags: with another tool a press on the number is no drag", async () => {
    session.setTool("line");
    await grab("d1");
    dragTo(30, 12);
    expect(calls("previewLabel")).toHaveLength(0);
  });

  it("an angle or a radius is dragged freely: no snapping, no guide", async () => {
    start([dim("d1", { kind: "angle", refs: ["l1", "l2"], label: { x: 30, y: 10 } }), dim("d2", { label: { x: 60, y: -8 } })]);
    await grab("d1");
    dragTo(60.3, -8.3);
    near(labelOf("d1"), 60.3, -8.3);
    expect(layer.preview?.dimensionGuides).toBeUndefined();
  });
});

describe("snapping while a dimension is dragged", () => {
  // d1 (length of l1) is dragged; d2 and d3 are horizontal lengths between loose points whose numbers sit on the row v = -8 and v = -16.
  beforeEach(() =>
    start([
      dim("d1"),
      dim("d2", { kind: "distanceX", refs: ["p5", "p6"], label: { x: 75, y: -8 } }),
      dim("d3", { kind: "distanceX", refs: ["p5", "p6"], label: { x: 75, y: -16 } }),
    ]));

  it("rests on the row of a neighbour within the fixed pixel tolerance and shows a guide", async () => {
    await grab("d1");
    dragTo(20, -7.3); // 7 px from the row of d2
    near(labelOf("d1"), 20, -8);
    const guides = layer.preview?.dimensionGuides;
    expect(guides?.length).toBeGreaterThan(0);
    for (const g of guides!) expect([g.a[1], g.b[1]]).toEqual([-8, -8]);
    await release(20, -7.3);
    near(calls("moveLabel")[0]!.args[1] as { x: number; y: number }, 20, -8);
    expect(layer.preview?.dimensionGuides).toBeUndefined();
  });

  it("is out of reach beyond 8 px and the number follows the pointer exactly", async () => {
    await grab("d1");
    dragTo(20, -7.1); // 9 px from the row of d2, 89 px from the next
    near(labelOf("d1"), 20, -7.1);
    expect(layer.preview?.dimensionGuides).toBeUndefined();
  });

  it("rests on the equal spacing of the two rows (the next row as far below as they are apart)", async () => {
    await grab("d1");
    dragTo(20, -24.4);
    near(labelOf("d1"), 20, -24);
    expect(layer.preview?.dimensionGuides).toHaveLength(3);
  });

  it("lines up with the number of a neighbour in another row", async () => {
    await grab("d1");
    dragTo(75.5, 4); // 5 px beside the number of d2 (75, -8), far from every row
    near(labelOf("d1"), 75, 4);
    expect(layer.preview?.dimensionGuides).toHaveLength(1);
  });

  it("Ctrl held switches the snapping off: the number is exactly where the pointer carries it, and no guide shows", async () => {
    await grab("d1", true);
    dragTo(20, -7.3, true);
    near(labelOf("d1"), 20, -7.3);
    expect(layer.preview?.dimensionGuides).toBeUndefined();
    await release(20, -7.3, true);
    near(calls("moveLabel")[0]!.args[1] as { x: number; y: number }, 20, -7.3);
  });

  it("Ctrl pressed and released while the pointer rests switches the snapping off and on at once", async () => {
    await grab("d1");
    dragTo(20, -7.3);
    near(labelOf("d1"), 20, -8);
    session.setCtrl(true);
    near(labelOf("d1"), 20, -7.3);
    expect(layer.preview?.dimensionGuides).toBeUndefined();
    session.setCtrl(false);
    near(labelOf("d1"), 20, -8);
    expect(layer.preview?.dimensionGuides?.length).toBeGreaterThan(0);
  });

  it("the guide goes with Esc", async () => {
    await grab("d1");
    dragTo(20, -7.3);
    expect(layer.preview?.dimensionGuides?.length).toBeGreaterThan(0);
    session.escape();
    expect(layer.preview?.dimensionGuides).toBeUndefined();
  });
});
