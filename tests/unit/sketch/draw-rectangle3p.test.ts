// The three point rectangle tool (screens/sketch/draw/rectangle3p.ts): two clicks for the first edge, a third for the width on the side the pointer
// is on; the typed length sets the second point when Enter is pressed, the typed width goes to the side of the pointer, and both together make
// the rectangle at once.
import { describe, expect, it } from "vitest";
import rectangle3p, { sideDistance, type Rectangle3pTool } from "../../../app/src/screens/sketch/draw/rectangle3p.ts";
import { at, mmOf, rig, shapesAdded, toolOf } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig();
  return { ...r, tool: toolOf<Rectangle3pTool>(rectangle3p, r) };
}

describe("the module", () => {
  it("is a drawing tool of the rectangle family, after the rectangle", () => {
    expect(rectangle3p).toMatchObject({ id: "rectangle3p", glyph: "toolRect3P", draws: true, order: 21, repeatable: true, toolbar: { group: "create", family: "rectangle" } });
  });

  it("the signed distance is positive on the left of the way from a to b", () => {
    expect(sideDistance([0, 0], [10, 0], [3, 5])).toBe(5);
    expect(sideDistance([0, 0], [10, 0], [3, -4])).toBe(-4);
    expect(sideDistance([0, 0], [0, 10], [-2, 3])).toBe(2);
    expect(sideDistance([1, 1], [1, 1], [5, 5])).toBe(0);
  });
});

describe("drawing", () => {
  it("makes the rectangle from the two ends of the first edge and the width of the third click", async () => {
    const { tool, editor, actions, done } = setup();
    expect(tool.prompt()).toBe("rectangle3pStart");
    await tool.down(at(0, 0));
    expect(tool.prompt()).toBe("rectangle3pEdge");
    await tool.down(at(10, 0));
    expect(tool.prompt()).toBe("rectangle3pWidth");
    await tool.down(at(4, 5));
    expect(shapesAdded(editor)).toEqual([["rectangle3p", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, width: 5 }]]);
    expect(actions).toEqual([{ kind: "rectangle3p" }]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("a click on the other side of the first edge makes the width negative", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    await tool.down(at(10, 0));
    await tool.down(at(4, -3));
    expect((shapesAdded(editor)[0]![1] as { width: number }).width).toBe(-3);
  });

  it("works with a turned first edge: the width is the distance across it", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    await tool.down(at(10, 10));
    await tool.down(at(0, 10));
    expect((shapesAdded(editor)[0]![1] as { width: number }).width).toBeCloseTo(10 * Math.SQRT1_2, 9);
  });

  it("a drag from the first point sets the second one on release", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    await tool.up(at(10, 0));
    expect(tool.prompt()).toBe("rectangle3pWidth");
    await tool.down(at(5, 2));
    expect(shapesAdded(editor)[0]![1]).toEqual({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, width: 2 });
  });

  it("does not make a rectangle while the pointer is on the line of the first edge; the edge stays", async () => {
    const { tool, editor, done } = setup();
    await tool.down(at(0, 0));
    await tool.down(at(10, 0));
    await tool.down(at(5, 0));
    expect(shapesAdded(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.prompt()).toBe("rectangle3pWidth");
    await tool.down(at(5, 4));
    expect(shapesAdded(editor)).toHaveLength(1);
  });

  it("shows the edge first and the whole rectangle with the third point", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(10, 0));
    expect(tool.preview()!.lines).toEqual([{ a: [0, 0], b: [10, 0] }]);
    await tool.down(at(10, 0));
    tool.hover(at(5, 4));
    const lines = tool.preview()!.lines!;
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => l.a)).toEqual([[0, 0], [10, 0], [10, 4], [0, 4]]);
  });
});

describe("typed values", () => {
  it("Enter with a typed length sets the second point that far away, towards the pointer, and waits for the width", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(3, 0));
    tool.typed.setText("length", "20");
    await tool.commitTyped();
    expect(shapesAdded(editor)).toEqual([]);
    expect(tool.prompt()).toBe("rectangle3pWidth");
    expect(tool.liveFields().map((f) => f.id)).toEqual(["length", "width"]);
    tool.hover(at(8, 6));
    await tool.down(at(8, 6));
    const [, input] = shapesAdded(editor)[0] as [string, { b: { x: number; y: number }; width: number; lengthValue: unknown }];
    expect(input.b.x).toBeCloseTo(20, 9);
    expect(input.b.y).toBeCloseTo(0, 9);
    expect(input.width).toBe(6);
    expect(input.lengthValue).toEqual(mmOf(20));
  });

  it("a typed width keeps the side of the pointer, and with the length typed too Enter makes the rectangle", async () => {
    const { tool, editor, done } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(5, -2));
    tool.typed.setText("length", "20");
    tool.typed.setText("width", "8");
    await tool.commitTyped();
    const [id, input] = shapesAdded(editor)[0] as [string, { b: { x: number; y: number }; width: number; lengthValue: unknown; widthValue: unknown }];
    expect(id).toBe("rectangle3p");
    expect(input.b.x).toBeCloseTo(20 * Math.cos(Math.atan2(-2, 5)), 9);
    expect(input.width).toBe(-8);
    expect(input.lengthValue).toEqual(mmOf(20));
    expect(input.widthValue).toEqual(mmOf(8));
    expect(done).toHaveBeenCalledOnce();
  });

  it("the length field shows from the first point on, the width field from the second", async () => {
    const { tool } = setup();
    expect(tool.liveFields()).toEqual([]);
    await tool.down(at(0, 0));
    tool.hover(at(6, 8));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["length", 10]]);
    await tool.down(at(10, 0));
    tool.hover(at(5, 3));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["length", 10], ["width", 3]]);
  });

  it("Esc forgets everything, the typed length included", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.typed.setText("length", "20");
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.typed.isOpen).toBe(false);
  });
});
