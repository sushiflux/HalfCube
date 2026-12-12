// The conic curve tool: start, end, apex and a point the curve passes through, which sets rho.
import { describe, expect, it } from "vitest";
import conicModule, { ConicTool, conicPolyline, rhoThrough } from "../../../app/src/screens/sketch/draw/conic.ts";
import { pointer, setup } from "./draw-curves-fixture.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

describe("rho from a point", () => {
  it("is the share of the way from the middle of the chord to the apex: halfway is a parabola", () => {
    expect(rhoThrough([0, 0], [5, 8], [10, 0], [5, 4])).toBe(0.5);
    expect(rhoThrough([0, 0], [5, 8], [10, 0], [5, 2])).toBe(0.25);
    expect(rhoThrough([0, 0], [5, 8], [10, 0], [7, 6])).toBe(0.75);
  });

  it("is rounded to three decimals and kept between 0.01 and 0.99", () => {
    expect(rhoThrough([0, 0], [5, 8], [10, 0], [5, 8 / 3])).toBe(0.333);
    expect(rhoThrough([0, 0], [5, 8], [10, 0], [5, -20])).toBe(0.01);
    expect(rhoThrough([0, 0], [5, 8], [10, 0], [5, 80])).toBe(0.99);
  });

  it("is 0.5 while there is no point, or the apex is on the chord", () => {
    expect(rhoThrough([0, 0], [5, 8], [10, 0], null)).toBe(0.5);
    expect(rhoThrough([0, 0], [5, 0], [10, 0], [5, 3])).toBe(0.5);
  });

  it("makes the curve pass through the point on the median: the polyline of that rho goes through it", () => {
    const rho = rhoThrough([0, 0], [5, 8], [10, 0], [5, 2]);
    const line = conicPolyline([0, 0], [5, 8], [10, 0], rho);
    expect(line[0]).toEqual([0, 0]);
    expect(line[line.length - 1]![0]).toBeCloseTo(10, 9);
    // The curve crosses x = 5 at y = 2.
    const mid = line[(line.length - 1) / 2]!;
    expect(mid[0]).toBeCloseTo(5, 9);
    expect(mid[1]).toBeCloseTo(2, 9);
  });
});

describe("the conic module", () => {
  it("is a drawing tool of the create group in the family of the conic", () => {
    expect(conicModule).toMatchObject({ id: "conic", glyph: "toolConic", draws: true, repeatable: true, order: 75, toolbar: { group: "create", family: "curve" } });
    expect(PRESETS.standard["sketch:conic"]).toBeUndefined();
  });
});

describe("drawing a conic curve by four clicks", () => {
  it("sends start, apex and end (the second click is the end) and the rho of the fourth point", async () => {
    const { ctx, shapes, done } = setup();
    const tool = new ConicTool(ctx);
    expect(tool.prompt()).toBe("conicStart");
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    expect(tool.prompt()).toBe("conicEnd");
    tool.hover(pointer(10, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    expect(tool.prompt()).toBe("conicApex");
    await tool.down(pointer(5, 8));
    expect(tool.prompt()).toBe("conicThrough");
    expect(shapes()).toEqual([]);
    await tool.down(pointer(5, 2));
    expect(shapes()).toEqual([["conic", { start: { x: 0, y: 0 }, apex: { x: 5, y: 8 }, end: { x: 10, y: 0 }, rho: { value: 0.25 } }]]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("sets the chord by press, drag and release", async () => {
    const { ctx } = setup();
    const tool = new ConicTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(10, 0));
    await tool.up(pointer(10, 0));
    expect(tool.prompt()).toBe("conicApex");
  });

  it("ties points to existing points the clicks snapped to", async () => {
    const { ctx, shapes } = setup();
    const tool = new ConicTool(ctx);
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    await tool.up(pointer(5, 5));
    await tool.down(pointer(15, 5));
    await tool.up(pointer(15, 5));
    await tool.down(pointer(10, 13));
    await tool.down(pointer(10, 9));
    expect(shapes()[0]![1]).toMatchObject({ start: { snap: "p1" }, apex: { x: 10, y: 13 }, end: { x: 15, y: 5 } });
  });

  it("makes nothing when the apex is on the line from start to end", async () => {
    const { ctx, shapes } = setup();
    const tool = new ConicTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    await tool.down(pointer(5, 0));
    await tool.down(pointer(5, 3));
    expect(shapes()).toEqual([]);
    expect(tool.prompt()).toBe("conicThrough");
    // The apex that lies on the chord stays; Esc starts over.
    tool.reset();
    expect(tool.prompt()).toBe("conicStart");
  });

  it("is not done when the editor refuses", async () => {
    const { ctx, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "no" });
    const tool = new ConicTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    await tool.down(pointer(5, 8));
    await tool.down(pointer(5, 4));
    expect(done).not.toHaveBeenCalled();
  });

  it("shows the chord, then the tangents and the parabola, then the curve for the point under the pointer", async () => {
    const { ctx } = setup();
    const tool = new ConicTool(ctx);
    expect(tool.preview()).toBeNull();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    tool.hover(pointer(10, 0));
    expect(tool.preview()).toMatchObject({ lines: [{ a: [0, 0], b: [10, 0], construction: true }] });
    await tool.down(pointer(10, 0));
    await tool.up(pointer(10, 0));
    tool.hover(pointer(5, 8));
    const apex = tool.preview()!;
    expect(apex.lines).toHaveLength(2);
    expect(apex.polylines![0]!.points).toEqual(conicPolyline([0, 0], [5, 8], [10, 0], 0.5));
    await tool.down(pointer(5, 8));
    tool.hover(pointer(5, 2));
    expect(tool.preview()!.polylines![0]!.points).toEqual(conicPolyline([0, 0], [5, 8], [10, 0], 0.25));
  });

  it("has no typed values and no live fields", () => {
    const { ctx } = setup();
    const tool = new ConicTool(ctx);
    expect(tool.typed).toBeNull();
    expect(tool.liveFields()).toEqual([]);
  });
});
