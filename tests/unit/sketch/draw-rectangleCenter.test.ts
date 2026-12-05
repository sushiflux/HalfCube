// The centre rectangle tool (screens/sketch/draw/rectangleCenter.ts): the centre, then a corner; the rubber band shows the whole rectangle with the
// diagonal; typed width and height are the sizes of the whole rectangle and go to the quadrant the pointer is in.
import { describe, expect, it } from "vitest";
import rectangleCenter, { type RectangleCenterTool } from "../../../app/src/screens/sketch/draw/rectangleCenter.ts";
import { at, mmOf, rig, shapesAdded, toolOf } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig();
  return { ...r, tool: toolOf<RectangleCenterTool>(rectangleCenter, r) };
}

describe("the module", () => {
  it("is a drawing tool of the rectangle family, after the three point rectangle", () => {
    expect(rectangleCenter).toMatchObject({ id: "rectangleCenter", glyph: "toolRectCenter", draws: true, order: 22, repeatable: true, toolbar: { group: "create", family: "rectangle" } });
  });
});

describe("drawing", () => {
  it("makes the rectangle from the centre and a corner through the shape 'rectangle-center'", async () => {
    const { tool, editor, actions, done } = setup();
    expect(tool.prompt()).toBe("rectangleCenterStart");
    await tool.down(at(0, 0));
    expect(tool.prompt()).toBe("rectangleCenterCorner");
    await tool.down(at(10, 5));
    expect(shapesAdded(editor)).toEqual([["rectangle-center", { center: { x: 0, y: 0 }, corner: { x: 10, y: 5 } }]]);
    expect(actions).toEqual([{ kind: "rectangleCenter" }]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows the four sides round the centre and the diagonal as a construction line", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(10, 5));
    const lines = tool.preview()!.lines!;
    expect(lines.slice(0, 4)).toEqual([
      { a: [-10, -5], b: [10, -5] },
      { a: [10, -5], b: [10, 5] },
      { a: [10, 5], b: [-10, 5] },
      { a: [-10, 5], b: [-10, -5] },
    ]);
    expect(lines[4]).toEqual({ a: [-10, -5], b: [10, 5], construction: true });
    expect(tool.preview()!.points).toEqual([[0, 0]]);
  });

  it("makes nothing while the pointer is on the centre's row or column; the centre stays", async () => {
    const { tool, editor, done } = setup();
    await tool.down(at(0, 0));
    await tool.down(at(10, 0));
    expect(shapesAdded(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    await tool.down(at(10, 5));
    expect(shapesAdded(editor)).toHaveLength(1);
  });

  it("a drag from the centre sets the corner on release", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    await tool.up(at(-6, 4));
    expect(shapesAdded(editor)[0]![1]).toEqual({ center: { x: 0, y: 0 }, corner: { x: -6, y: 4 } });
  });
});

describe("typed values", () => {
  it("the typed sizes are those of the whole rectangle; the corner is half of them away, in the quadrant of the pointer", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(-3, 2));
    tool.typed.setText("width", "20");
    tool.typed.setText("height", "8");
    await tool.commitTyped();
    expect(shapesAdded(editor)).toEqual([
      ["rectangle-center", { center: { x: 0, y: 0 }, corner: { x: -10, y: 4 }, width: mmOf(20), height: mmOf(8) }],
    ]);
  });

  it("one typed size leaves the other to the pointer: the pointer's distance from the centre, doubled", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(3, 2));
    tool.typed.setText("width", "20");
    await tool.commitTyped();
    expect(shapesAdded(editor)[0]![1]).toEqual({ center: { x: 0, y: 0 }, corner: { x: 10, y: 2 }, width: mmOf(20) });
  });

  it("shows the width and the height of the whole rectangle", async () => {
    const { tool } = setup();
    expect(tool.liveFields()).toEqual([]);
    await tool.down(at(0, 0));
    tool.hover(at(10, 5));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["width", 20], ["height", 10]]);
  });
});
