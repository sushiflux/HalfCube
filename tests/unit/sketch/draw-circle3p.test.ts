// The three point circle tool (screens/sketch/draw/circle3p.ts): three clicks, the circle through them is shown from the second point on, and
// three points on one line are refused by the shape with its own message.
import { describe, expect, it } from "vitest";
import circle3p, { type Circle3pTool } from "../../../app/src/screens/sketch/draw/circle3p.ts";
import { at, rig, shapesAdded, toolOf } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig({ points: [["p1", 5, 5]] });
  return { ...r, tool: toolOf<Circle3pTool>(circle3p, r) };
}

describe("the module", () => {
  it("is a drawing tool of the circle family, with no typed value", () => {
    expect(circle3p).toMatchObject({ id: "circle3p", glyph: "toolCircle3P", draws: true, order: 32, repeatable: true, toolbar: { group: "create", family: "circle" } });
    const { tool } = setup();
    expect(tool.typed).toBeNull();
    expect(tool.liveFields()).toEqual([]);
  });
});

describe("drawing", () => {
  it("makes the circle from three points through the shape 'circle3p', each prompt in its turn", async () => {
    const { tool, editor, actions, done } = setup();
    expect(tool.prompt()).toBe("circle3pFirst");
    await tool.down(at(0, 0));
    expect(tool.prompt()).toBe("circle3pSecond");
    await tool.down(at(10, 0));
    expect(tool.prompt()).toBe("circle3pThird");
    await tool.down(at(5, 5));
    expect(shapesAdded(editor)).toEqual([["circle3p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, p3: { x: 5, y: 5 } }]]);
    expect(actions).toEqual([{ kind: "circle3p" }]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("shows a line to the pointer after the first point and the circle through the pointer after the second", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(10, 0));
    expect(tool.preview()!.lines).toEqual([{ a: [0, 0], b: [10, 0] }]);
    await tool.down(at(10, 0));
    tool.hover(at(5, 5));
    const circle = tool.preview()!.circles![0]!;
    expect(circle.c[0]).toBeCloseTo(5, 9);
    expect(circle.c[1]).toBeCloseTo(0, 9);
    expect(circle.r).toBeCloseTo(5, 9);
  });

  it("shows no circle while the pointer is on the line through the first two points", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    await tool.down(at(10, 0));
    tool.hover(at(20, 0));
    expect(tool.preview()!.circles).toBeUndefined();
    expect(tool.preview()!.points).toEqual([[0, 0], [10, 0]]);
  });

  it("a point may be an existing point, the origin or a place on a curve", async () => {
    const { tool, editor } = setup();
    await tool.down(at(5, 5, { kind: "point", id: "p1" }));
    await tool.down(at(0, 0, { kind: "origin" }));
    await tool.down(at(8, 1, { kind: "line", id: "l7", u: 8, v: 1 }));
    expect(shapesAdded(editor)[0]![1]).toEqual({ p1: { snap: "p1" }, p2: { snap: "@origin" }, p3: { x: 8, y: 1, onCurve: "l7" } });
  });

  it("three points on a line are handed on, and the refusal is the editor's: nothing is made, the tool starts over", async () => {
    const { tool, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "The three points lie on one line, so no circle passes through them." });
    await tool.down(at(0, 0));
    await tool.down(at(10, 0));
    await tool.down(at(20, 0));
    expect(shapesAdded(editor)).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
  });
});
