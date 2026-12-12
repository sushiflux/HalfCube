// The ellipse tool: centre, end of the first axis, radius across it; the roles of the axes turn round when the second one is longer; the
// radii can be typed; equal radii are never offered.
import { describe, expect, it } from "vitest";
import ellipseModule, { EllipseTool, ellipseOf } from "../../../app/src/screens/sketch/draw/ellipse.ts";
import { MIN_RADIUS_GAP_MM } from "../../../app/src/model/sketch-shapes/ellipse.ts";
import { pointer, setup } from "./draw-curves-fixture.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

describe("ellipseOf", () => {
  it("takes the first axis as the major one while the radius across stays inside it", () => {
    const g = ellipseOf([0, 0], [10, 0], 4)!;
    expect(g).toMatchObject({ a: 10, b: 4, swapped: false, majorEnd: [10, 0] });
    expect(g.angle).toBeCloseTo(0, 12);
    expect(g.minorEnd[0]).toBeCloseTo(0, 12);
    expect(g.minorEnd[1]).toBeCloseTo(4, 12);
  });

  it("turns the roles when the radius across is longer: the major axis runs a quarter turn clockwise, the first end is the minor end", () => {
    const g = ellipseOf([0, 0], [10, 0], 15)!;
    expect(g).toMatchObject({ a: 15, b: 10, swapped: true, minorEnd: [10, 0] });
    expect(g.majorEnd[0]).toBeCloseTo(0, 12);
    expect(g.majorEnd[1]).toBeCloseTo(-15, 12);
    // The minor end is a quarter turn counter-clockwise from the major end (the turn of (x, y) is (-y, x)), as the document wants it.
    expect(-g.majorEnd[1] / 15).toBeCloseTo(g.minorEnd[0] / 10, 12);
    expect(g.majorEnd[0] / 15).toBeCloseTo(g.minorEnd[1] / 10, 12);
  });

  it("never gives equal radii: a radius near the first one is kept apart by a share of it, on either side", () => {
    for (const across of [10, 9.9999, 10.0001, 9.995, 10.005]) {
      const g = ellipseOf([0, 0], [10, 0], across)!;
      expect(g.a - g.b).toBeGreaterThanOrEqual(10 * 1e-3 - 1e-12);
    }
  });

  it("works from any centre and direction", () => {
    const g = ellipseOf([5, 5], [5, 15], 3)!;
    expect(g).toMatchObject({ a: 10, b: 3 });
    expect(g.angle).toBeCloseTo(Math.PI / 2, 12);
    expect(g.minorEnd[0]).toBeCloseTo(2, 12);
    expect(g.minorEnd[1]).toBeCloseTo(5, 12);
  });

  it("takes typed numbers as they are (no clamping) so the shape can refuse equal radii with its reason", () => {
    expect(ellipseOf([0, 0], [10, 0], 10, false)).toMatchObject({ a: 10, b: 10, swapped: false });
  });

  it("is null for a first axis or a radius that is too small", () => {
    expect(ellipseOf([0, 0], [0, 0], 4)).toBeNull();
    expect(ellipseOf([0, 0], [10, 0], 0)).toBeNull();
    expect(ellipseOf([0, 0], [10, 0], 0.0001)).toBeNull();
  });
});

describe("the module", () => {
  it("is a drawing tool of the create group, in the family of the ellipse, without a key", () => {
    expect(ellipseModule).toMatchObject({ id: "ellipse", glyph: "toolEllipse", draws: true, repeatable: true, order: 70, toolbar: { group: "create", family: "curve" } });
    expect(PRESETS.standard["sketch:ellipse"]).toBeUndefined();
  });
});

describe("drawing an ellipse by three clicks", () => {
  it("sends the centre, the end of the first axis and the radius across (the distance of the third click from the axis line)", async () => {
    const { ctx, shapes, done } = setup();
    const tool = new EllipseTool(ctx);
    expect(tool.prompt()).toBe("ellipseCentre");
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    expect(tool.prompt()).toBe("ellipseAxis");
    tool.hover(pointer(10, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    expect(tool.prompt()).toBe("ellipseAcross");
    expect(shapes()).toEqual([]);
    // Not above the end of the axis: the distance from the line is what counts (4), not the distance from the centre.
    await tool.down(pointer(3, 4));
    expect(shapes()).toEqual([["ellipse", { center: { x: 0, y: 0 }, majorEnd: { x: 10, y: 0 }, minor: { radius: { value: 4, unit: "mm" } } }]]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("sets the first axis by press, drag and release", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(12, 0));
    await tool.up(pointer(12, 0));
    expect(tool.prompt()).toBe("ellipseAcross");
  });

  it("turns the roles for a radius across that is longer, and keeps the first end as the minor end", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    await tool.down(pointer(0, 15));
    const [id, input] = shapes()[0]!;
    expect(id).toBe("ellipse");
    expect(input.minor).toEqual({ end: { x: 10, y: 0 } });
    const major = input.majorEnd as { x: number; y: number };
    expect(Math.hypot(major.x, major.y)).toBeCloseTo(15, 9);
  });

  it("ties the ends to existing points the clicks snapped to", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    await tool.up(pointer(5, 5));
    await tool.down(pointer(15, 5));
    await tool.up(pointer(15, 5));
    await tool.down(pointer(10, 8));
    expect(shapes()[0]![1]).toMatchObject({ center: { snap: "p1" }, majorEnd: { x: 15, y: 5 } });
  });

  it("never sends equal radii for a third click on the circle", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    await tool.down(pointer(0, 10));
    const radius = (shapes()[0]![1].minor as { radius: { value: number } }).radius.value;
    expect(10 - radius).toBeGreaterThanOrEqual(10 * 1e-3 - 1e-12);
    expect(10 - radius).toBeGreaterThan(MIN_RADIUS_GAP_MM);
  });

  it("makes nothing from a third click on the axis line, and the next click is the third again", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    await tool.down(pointer(4, 0));
    expect(shapes()).toEqual([]);
    expect(tool.prompt()).toBe("ellipseAcross");
    await tool.down(pointer(4, 3));
    expect(shapes()).toHaveLength(1);
  });

  it("is not done when the editor refuses", async () => {
    const { ctx, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "no" });
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    await tool.down(pointer(3, 4));
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
  });

  it("forgets everything on reset (Esc or the right mouse button)", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    expect(tool.inProgress()).toBe(true);
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("ellipseCentre");
  });
});

describe("the rubber band and the fields", () => {
  const drawTo = async (tool: EllipseTool, third?: [number, number]) => {
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(10, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    if (third) tool.hover(pointer(third[0], third[1]));
  };

  it("shows nothing before the first click, the first axis after it, the ellipse after the second", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    expect(tool.preview()).toBeNull();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(8, 0));
    expect(tool.preview()).toMatchObject({ lines: [{ a: [0, 0], b: [8, 0], construction: true }] });
    expect(tool.preview()!.ellipses).toBeUndefined();
    tool.hover(pointer(10, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    tool.hover(pointer(2, 5));
    const preview = tool.preview()!;
    expect(preview.ellipses).toHaveLength(1);
    expect(preview.ellipses![0]).toMatchObject({ c: [0, 0], a: 10, b: 5 });
  });

  it("the ellipse of the rubber band is never a circle, whatever the pointer does", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    await drawTo(tool, [0, 10]);
    const e = tool.preview()!.ellipses![0]!;
    expect(e.a - e.b).toBeGreaterThan(MIN_RADIUS_GAP_MM);
  });

  it("shows radius 1 after the first click and both radii after the second", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(6, 0));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["radius1", 6]]);
    tool.hover(pointer(10, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    tool.hover(pointer(0, 3));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["radius1", 10], ["radius2", 3]]);
  });

  it("keeps Tab on radius 1 while only that field is shown", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(6, 0));
    tool.liveFields();
    tool.typed.next();
    tool.liveFields();
    expect(tool.typed.selected).toBe("radius1");
  });

  it("moves the keyboard to radius 2 for the third click", async () => {
    const { ctx } = setup();
    const tool = new EllipseTool(ctx);
    await drawTo(tool, [0, 3]);
    tool.liveFields();
    expect(tool.typed.selected).toBe("radius2");
  });
});

describe("typed radii", () => {
  it("radius 1 fixes the end of the first axis in the direction of the pointer; radius 2 finishes; both become dimensions", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(3, 0));
    tool.typed.open("8");
    await tool.commitTyped();
    expect(tool.prompt()).toBe("ellipseAcross");
    expect(tool.inProgress()).toBe(true);
    expect(shapes()).toEqual([]);
    tool.hover(pointer(1, 6));
    tool.typed.open("3");
    await tool.commitTyped();
    expect(shapes()).toEqual([
      [
        "ellipse",
        {
          center: { x: 0, y: 0 },
          majorEnd: { x: 8, y: 0 },
          minor: { radius: { value: 3, unit: "mm" } },
          dimensions: { major: { value: 8, unit: "mm" }, minor: { value: 3, unit: "mm" } },
        },
      ],
    ]);
  });

  it("a typed radius 2 that is longer turns the roles, and the dimensions follow the radii they end up as", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(3, 0));
    tool.typed.open("3");
    await tool.commitTyped();
    tool.hover(pointer(1, 6));
    tool.typed.open("8");
    await tool.commitTyped();
    const input = shapes()[0]![1];
    expect(input.dimensions).toEqual({ major: { value: 8, unit: "mm" }, minor: { value: 3, unit: "mm" } });
    expect(input.minor).toEqual({ end: { x: 3, y: 0 } });
  });

  it("equal typed radii are sent as they are, so the shape names the reason", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(3, 0));
    tool.typed.open("5");
    await tool.commitTyped();
    tool.hover(pointer(1, 6));
    tool.typed.open("5");
    await tool.commitTyped();
    expect(shapes()[0]![1].minor).toEqual({ radius: { value: 5, unit: "mm" } });
  });

  it("radius 1 typed again after the second click changes the first axis along its direction", async () => {
    const { ctx, shapes } = setup();
    const tool = new EllipseTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(10, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    tool.hover(pointer(0, 3));
    tool.typed.setText("radius1", "7");
    tool.typed.setText("radius2", "2");
    await tool.commitTyped();
    expect(shapes()[0]![1]).toMatchObject({ majorEnd: { x: 7, y: 0 }, minor: { radius: { value: 2 } } });
  });
});
