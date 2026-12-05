// The two point circle tool (screens/sketch/draw/circle2p.ts): two clicks are the ends of a diameter; the rubber band is the circle through
// both; a typed diameter puts the second point that far from the first one, towards the pointer.
import { describe, expect, it } from "vitest";
import circle2p, { type Circle2pTool } from "../../../app/src/screens/sketch/draw/circle2p.ts";
import { at, mmOf, rig, shapesAdded, toolOf } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig({ points: [["p1", 5, 5]] });
  return { ...r, tool: toolOf<Circle2pTool>(circle2p, r) };
}

describe("the module", () => {
  it("is a drawing tool of the circle family, after the circle", () => {
    expect(circle2p).toMatchObject({ id: "circle2p", glyph: "toolCircle2P", draws: true, order: 31, repeatable: true, toolbar: { group: "create", family: "circle" } });
  });
});

describe("drawing", () => {
  it("makes the circle from the two ends of a diameter through the shape 'circle2p'", async () => {
    const { tool, editor, actions, done } = setup();
    expect(tool.prompt()).toBe("circle2pFirst");
    await tool.down(at(0, 0));
    expect(tool.prompt()).toBe("circle2pSecond");
    await tool.down(at(10, 0));
    expect(shapesAdded(editor)).toEqual([["circle2p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }]]);
    expect(actions).toEqual([{ kind: "circle2p" }]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows the circle whose diameter is the distance of the two points", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(6, 8));
    expect(tool.preview()!.circles).toEqual([{ c: [3, 4], r: 5 }]);
    expect(tool.preview()!.points).toEqual([[0, 0], [6, 8]]);
  });

  it("a drag from the first point sets the second on release, and the circle is made at once", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    await tool.up(at(0, 12));
    expect(shapesAdded(editor)).toEqual([["circle2p", { p1: { x: 0, y: 0 }, p2: { x: 0, y: 12 } }]]);
  });

  it("takes both points as existing points when they are clicked", async () => {
    const { tool, editor } = setup();
    await tool.down(at(5, 5, { kind: "point", id: "p1" }));
    await tool.down(at(0, 0, { kind: "origin" }));
    expect(shapesAdded(editor)[0]![1]).toEqual({ p1: { snap: "p1" }, p2: { snap: "@origin" } });
  });

  it("makes nothing for two points that are the same place", async () => {
    const { tool, editor, done } = setup();
    await tool.down(at(1, 1));
    await tool.down(at(1, 1));
    expect(shapesAdded(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });
});

describe("the diameter typed", () => {
  it("puts the second point that far from the first one towards the pointer, and keeps the typed value as the dimension", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(0.5, 3));
    tool.typed.setText("diameter", "20");
    await tool.commitTyped();
    const [id, input] = shapesAdded(editor)[0] as [string, { p2: { x: number; y: number }; diameter: unknown }];
    expect(id).toBe("circle2p");
    expect(Math.hypot(input.p2.x, input.p2.y)).toBeCloseTo(20, 9);
    expect(input.p2.y / input.p2.x).toBeCloseTo(3 / 0.5, 9);
    expect(input.diameter).toEqual(mmOf(20));
  });

  it("shows the diameter field with the distance of the two points", async () => {
    const { tool } = setup();
    expect(tool.liveFields()).toEqual([]);
    await tool.down(at(0, 0));
    tool.hover(at(6, 8));
    const [field] = tool.liveFields();
    expect(field!.id).toBe("diameter");
    expect(field!.value).toBe(10);
    expect(field!.dim.shape).toBe("diameter");
  });
});
