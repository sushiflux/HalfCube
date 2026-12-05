// The point tool: one click places a point, free, on the origin, on a curve; an existing point is not placed again.
import { describe, expect, it } from "vitest";
import pointModule, { PointTool } from "../../../app/src/screens/sketch/draw/point.ts";
import { pointer, setup } from "./draw-curves-fixture.ts";

describe("the point tool", () => {
  it("is a drawing tool of the create group in the family of the point", () => {
    expect(pointModule).toMatchObject({ id: "point", glyph: "toolPoint", draws: true, repeatable: true, order: 78, toolbar: { group: "create", family: "mark" } });
  });

  it("places a free point at a click and is done", async () => {
    const { ctx, shapes, done } = setup();
    const tool = new PointTool(ctx);
    expect(tool.prompt()).toBe("pointPlace");
    await tool.down(pointer(3, 4));
    expect(shapes()).toEqual([["point", { at: { x: 3, y: 4 } }]]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("places a point tied to the origin or on a line", async () => {
    const { ctx, shapes } = setup();
    const tool = new PointTool(ctx);
    await tool.down(pointer(0, 0, { kind: "origin" }));
    expect(shapes()[0]).toEqual(["point", { at: { snap: "@origin" } }]);
    await tool.down(pointer(2, 0, { kind: "line", id: "l1", u: 2, v: 0 }));
    expect(shapes()[1]).toEqual(["point", { at: { x: 2, y: 0, onCurve: "l1" } }]);
  });

  it("places nothing on a point that is in the sketch already", async () => {
    const { ctx, shapes, done } = setup();
    const tool = new PointTool(ctx);
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    expect(shapes()).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it("waits while an undo group is open", async () => {
    const { ctx, editor, shapes } = setup();
    const group = editor.beginGroup();
    await new PointTool(ctx).down(pointer(3, 4));
    expect(shapes()).toEqual([]);
    group.close();
  });

  it("is not done when the editor refuses", async () => {
    const { ctx, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "no" });
    await new PointTool(ctx).down(pointer(3, 4));
    expect(done).not.toHaveBeenCalled();
  });

  it("has nothing in progress and puts the square on the snapped place", async () => {
    const { ctx } = setup();
    const tool = new PointTool(ctx);
    expect(tool.inProgress()).toBe(false);
    expect(tool.cursorAt()).toBeNull();
    tool.hover(pointer(1, 2));
    expect(tool.cursorAt()).toEqual({ at: [1, 2], snapped: false });
    tool.hover(pointer(0, 0, { kind: "origin" }));
    expect(tool.cursorAt()).toEqual({ at: [0, 0], snapped: true });
    expect(tool.preview()).toEqual({ hints: [{ kind: "coincident", at: [0, 0] }] });
  });
});
