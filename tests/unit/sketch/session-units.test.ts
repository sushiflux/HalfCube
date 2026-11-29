// The document unit in the sketch session: the value box of a dimension opens with the number in the document unit, typed
// numbers mean that unit, and pressing Enter on text that was not changed never changes the value (40 mm shown as 1.575 in
// stays 40 mm).
import { beforeEach, describe, expect, it } from "vitest";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

let editor: FakeEditor;
let layer: FakeLayer;
let session: SketchSession;
let settings: DocumentSettings;

function start(): void {
  editor = new FakeEditor();
  layer = new FakeLayer(editor);
  session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => Promise.resolve("cancel"),
    decimalComma: false,
    settings: () => settings,
  });
  editor.seed({ points: [["p1", 0, 0], ["p2", 40, 0], ["p3", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"]], circles: [["c1", "p1", 5]] });
  layer.setSketch(editor.view, { highlight: "band", colour: "green", showConstraints: true, showDimensions: true });
}

async function click(u: number, v: number): Promise<void> {
  const [x, y] = px(u, v);
  session.pointerMove(x, y, false);
  await session.pointerDown(x, y, false);
  await session.pointerUp(x, y, false);
}
const calls = (name: string) => editor.calls.filter((c) => c.name === name);

async function placeDimension(): Promise<void> {
  session.setTool("dimension");
  await click(20, 0);
  await click(20, 8);
}

beforeEach(() => {
  settings = { lengthUnit: "in", lengthDecimals: 3, angleDecimals: 3 };
  start();
});

describe("the value box of a dimension in the document unit", () => {
  it("opens with the measured length as a number of the document unit", async () => {
    await placeDimension();
    expect(session.getState().dimEdit?.text).toBe("1.575");
  });

  it("Enter on the text as it opened changes nothing", async () => {
    await placeDimension();
    await session.commitDimEdit();
    expect(calls("setDimension")).toHaveLength(0);
  });

  it("a typed number means the document unit, a typed unit wins", async () => {
    await placeDimension();
    const id = session.getState().dimEdit!.id;
    session.setDimText("2");
    expect(calls("previewDimension").at(-1)!.args).toEqual([id, { value: 50.8, unit: "mm" }]);
    session.setDimText("3 cm");
    expect(calls("previewDimension").at(-1)!.args).toEqual([id, { value: 30, unit: "mm" }]);
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args).toEqual([id, { value: 30, unit: "mm" }]);
  });

  it("an existing dimension whose text was not touched keeps its exact value, even when the display is rounded", async () => {
    await placeDimension();
    const id = session.getState().dimEdit!.id!;
    await session.commitDimEdit();
    // Edit the same dimension again from the sketch: the box shows 1.575, the value is 40 mm exactly.
    session.escape();
    session.editDimension(id);
    expect(session.getState().dimEdit?.text).toBe("1.575");
    await session.commitDimEdit();
    expect(calls("setDimension")).toHaveLength(0);
    // Text that differs, even only by a trailing zero, is a typed value: 1.5750 in is 40.005 mm.
    session.editDimension(id);
    session.setDimText("1.5750");
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args).toEqual([id, { value: 40.005, unit: "mm" }]);
  });

  it("with millimetres the box shows the plain number as before", async () => {
    settings = { lengthUnit: "mm", lengthDecimals: 3, angleDecimals: 3 };
    await placeDimension();
    expect(session.getState().dimEdit?.text).toBe("40");
  });
});

describe("the fields of a shape being drawn", () => {
  it("a typed length means the document unit", async () => {
    session.setTool("line");
    await click(0, 0);
    const [x, y] = px(10, 0);
    session.pointerMove(x, y, false);
    session.key({ key: "2", ctrl: false, alt: false, meta: false, shift: false });
    const length = session.getState().typed!.fields.find((f) => f.id === "length")!;
    expect(length.text).toBe("2");
    expect(length.error).toBeNull();
    await session.commitTyped();
    const added = editor.calls.find((c) => c.name === "addLine");
    expect(added).toBeDefined();
    expect(JSON.stringify(added!.args)).toContain("50.8");
  });
});
