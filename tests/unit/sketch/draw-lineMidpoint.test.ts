// The line tool that starts in the middle (screens/sketch/draw/lineMidpoint.ts): the first click is the middle, the second one end, and the
// rubber band shows the whole line with the other end mirrored; a typed length is the length of the whole line.
import { describe, expect, it } from "vitest";
import lineMidpoint, { type LineMidpointTool } from "../../../app/src/screens/sketch/draw/lineMidpoint.ts";
import { at, mmOf, rig, shapesAdded, toolOf } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig({ points: [["p1", 5, 5]] });
  return { ...r, tool: toolOf<LineMidpointTool>(lineMidpoint, r) };
}

describe("the module", () => {
  it("is a drawing tool of the line family, after the centre line", () => {
    expect(lineMidpoint).toMatchObject({ id: "lineMidpoint", glyph: "toolLineMidpoint", draws: true, order: 12, repeatable: true, toolbar: { group: "create", family: "line" } });
  });
});

describe("drawing", () => {
  it("makes the line from the middle and one end through the shape 'line-midpoint'", async () => {
    const { tool, editor, actions, done } = setup();
    await tool.down(at(0, 0));
    expect(tool.prompt()).toBe("lineMidpointEnd");
    await tool.down(at(10, 5));
    expect(shapesAdded(editor)).toEqual([["line-midpoint", { mid: { x: 0, y: 0 }, end: { x: 10, y: 5 } }]]);
    expect(actions).toEqual([{ kind: "lineMidpoint" }]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows the whole line: from the mirror image of the pointer to the pointer", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(10, 5));
    expect(tool.preview()!.lines).toEqual([{ a: [-10, -5], b: [10, 5] }]);
    expect(tool.preview()!.points).toEqual([[0, 0]]);
    expect(tool.preview()!.lines![0]).not.toHaveProperty("centerline");
  });

  it("the middle may be an existing point", async () => {
    const { tool, editor } = setup();
    await tool.down(at(5, 5, { kind: "point", id: "p1" }));
    await tool.down(at(15, 5));
    expect(shapesAdded(editor)[0]![1]).toEqual({ mid: { snap: "p1" }, end: { x: 15, y: 5 }, angle: { value: 0, unit: "deg" } });
  });

  it("an end on the horizontal through the middle is taken onto it", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(12, 0.2));
    expect(tool.preview()!.lines).toEqual([{ a: [-12, 0], b: [12, 0] }]);
    await tool.down(at(12, 0.2));
    expect(shapesAdded(editor)[0]![1]).toEqual({ mid: { x: 0, y: 0 }, end: { x: 12, y: 0 }, angle: { value: 0, unit: "deg" } });
  });
});

describe("typed values", () => {
  it("the typed length is the length of the whole line: the end is half of it from the middle", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(7, 0.1));
    tool.typed.setText("length", "40");
    expect(tool.preview()!.lines).toEqual([{ a: [-20 * Math.cos(Math.atan2(0.1, 7)), -20 * Math.sin(Math.atan2(0.1, 7))], b: [20 * Math.cos(Math.atan2(0.1, 7)), 20 * Math.sin(Math.atan2(0.1, 7))] }]);
    await tool.commitTyped();
    const [id, input] = shapesAdded(editor)[0] as [string, { end: { x: number; y: number }; length: unknown }];
    expect(id).toBe("line-midpoint");
    expect(Math.hypot(input.end.x, input.end.y)).toBeCloseTo(20, 9);
    expect(input.length).toEqual(mmOf(40));
  });

  it("the length field shows the whole line, twice the distance from the middle", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(30, 40));
    const [length, angle] = tool.liveFields();
    expect(length!.id).toBe("length");
    expect(length!.value).toBeCloseTo(100, 9);
    expect(angle!.value).toBeCloseTo(53.130102354156, 9);
  });
});
