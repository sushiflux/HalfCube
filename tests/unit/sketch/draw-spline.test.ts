// The two spline tools (fit points, control points): points are placed one by one, a double click on the last one or Enter finishes the spline,
// Esc (reset) drops it; the rubber band is the curve through the points and the pointer.
import { describe, expect, it } from "vitest";
import splineCtrlModule, { SplineCtrlTool } from "../../../app/src/screens/sketch/draw/splineCtrl.ts";
import splineFitModule, { SplineFitTool } from "../../../app/src/screens/sketch/draw/splineFit.ts";
import { closedControlPolyline, closedFitPolyline, controlPolyline, DOUBLE_CLICK_MS, fitPolyline, type SplinePointsTool } from "../../../app/src/screens/sketch/spline-points-tool.ts";
import { pointer, setup } from "./draw-curves-fixture.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

const FIT = [[0, 0], [20, 15], [40, 0], [60, 15]] as const;

/** A clock the test moves by hand, so a double click is a matter of milliseconds and not of luck. */
function clockOf(tool: SplinePointsTool) {
  let now = 1_000;
  tool.clock = () => now;
  return { advance: (ms: number) => void (now += ms) };
}

describe("the modules", () => {
  it("are drawing tools of the create group, both in the spline family, the fit point spline with the key B of the HalfCube preset", () => {
    expect(splineFitModule).toMatchObject({ id: "splineFit", glyph: "toolSplineFit", draws: true, repeatable: true, order: 72, toolbar: { group: "create", family: "curve" } });
    expect(splineCtrlModule).toMatchObject({ id: "splineCtrl", glyph: "toolSplineCtrl", draws: true, repeatable: true, order: 73, toolbar: { group: "create", family: "curve" } });
    expect(PRESETS.standard["sketch:splineFit"]).toBe("B");
    expect(PRESETS.standard["sketch:splineCtrl"]).toBeUndefined();
  });
});

describe("the fit point spline tool", () => {
  it("collects the points and sends them on Enter, as one shape of kind fit", async () => {
    const { ctx, shapes, done } = setup();
    const tool = new SplineFitTool(ctx);
    expect(tool.prompt()).toBe("splineFitFirst");
    await tool.down(pointer(...FIT[0]));
    expect(tool.prompt()).toBe("splineFitNext");
    for (const [u, v] of FIT.slice(1)) await tool.down(pointer(u, v));
    expect(tool.prompt()).toBe("splineFitClose");
    expect(tool.inProgress()).toBe(true);
    expect(shapes()).toEqual([]);
    await tool.finish();
    expect(shapes()).toEqual([["spline", { kind: "fit", points: FIT.map(([x, y]) => ({ x, y })) }]]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("finishes with a double click on the last point, and the second press places no point of its own", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    const clock = clockOf(tool);
    await tool.down(pointer(0, 0));
    clock.advance(1000);
    await tool.down(pointer(20, 15));
    clock.advance(1000);
    await tool.down(pointer(40, 0));
    clock.advance(DOUBLE_CLICK_MS - 50);
    await tool.down(pointer(40.1, 0.1));
    expect(shapes()).toEqual([["spline", { kind: "fit", points: [{ x: 0, y: 0 }, { x: 20, y: 15 }, { x: 40, y: 0 }] }]]);
  });

  it("is no double click when the second press comes late or far away", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    const clock = clockOf(tool);
    await tool.down(pointer(0, 0));
    clock.advance(DOUBLE_CLICK_MS + 1);
    await tool.down(pointer(20, 15));
    clock.advance(100);
    await tool.down(pointer(30, 15));
    expect(shapes()).toEqual([]);
    expect(tool.inProgress()).toBe(true);
  });

  it("does nothing on a double click with only one point, and on Enter with too few", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    const clock = clockOf(tool);
    await tool.down(pointer(0, 0));
    clock.advance(100);
    await tool.down(pointer(0, 0));
    await tool.finish();
    expect(shapes()).toEqual([]);
    expect(tool.inProgress()).toBe(true);
  });

  it("makes a spline of two points", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.down(pointer(10, 5));
    await tool.finish();
    expect(shapes()).toHaveLength(1);
  });

  it("ties a point to an existing point the click snapped to, once", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    await tool.down(pointer(20, 15));
    // The same point again is no new fit point (it would be two knots at one place).
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    await tool.down(pointer(40, 0));
    await tool.finish();
    expect(shapes()[0]![1]).toEqual({ kind: "fit", points: [{ snap: "p1" }, { x: 20, y: 15 }, { x: 40, y: 0 }] });
  });

  it("ignores a press on the place of the last point", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    const clock = clockOf(tool);
    await tool.down(pointer(0, 0));
    clock.advance(1000);
    await tool.down(pointer(20, 15));
    clock.advance(1000);
    await tool.down(pointer(20, 15));
    clock.advance(1000);
    await tool.down(pointer(40, 0));
    await tool.finish();
    expect(shapes()[0]![1]).toEqual({ kind: "fit", points: [{ x: 0, y: 0 }, { x: 20, y: 15 }, { x: 40, y: 0 }] });
  });

  it("drops the points on reset (Esc or the right mouse button) and sends nothing", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    for (const [u, v] of FIT) await tool.down(pointer(u, v));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("splineFitFirst");
    await tool.finish();
    expect(shapes()).toEqual([]);
  });

  it("is not done when the editor refuses, and the points are gone", async () => {
    const { ctx, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "no" });
    const tool = new SplineFitTool(ctx);
    for (const [u, v] of FIT) await tool.down(pointer(u, v));
    await tool.finish();
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
  });

  it("waits while an undo group is open, keeping the points", async () => {
    const { ctx, editor, shapes } = setup();
    const tool = new SplineFitTool(ctx);
    for (const [u, v] of FIT) await tool.down(pointer(u, v));
    const group = editor.beginGroup();
    await tool.finish();
    expect(shapes()).toEqual([]);
    expect(tool.inProgress()).toBe(true);
    group.close();
    await tool.finish();
    expect(shapes()).toHaveLength(1);
  });

  it("shows the curve through the points and the pointer: a straight one for two, the bent one for three", async () => {
    const { ctx } = setup();
    const tool = new SplineFitTool(ctx);
    expect(tool.preview()).toBeNull();
    await tool.down(pointer(0, 0));
    tool.hover(pointer(20, 15));
    const two = tool.preview()!;
    expect(two.points).toEqual([[0, 0]]);
    expect(two.polylines![0]!.points).toEqual(fitPolyline([[0, 0], [20, 15]]));
    expect(two.polylines![0]!.points[1]![1] / two.polylines![0]!.points[1]![0]).toBeCloseTo(0.75, 9);
    await tool.down(pointer(20, 15));
    tool.hover(pointer(40, 0));
    const preview = tool.preview()!;
    expect(preview.lines).toBeUndefined();
    expect(preview.polylines![0]!.points).toEqual(fitPolyline([[0, 0], [20, 15], [40, 0]]));
    expect(preview.guides).toBeUndefined();
  });

  it("puts the square on the snapped place and has no typed values", async () => {
    const { ctx } = setup();
    const tool = new SplineFitTool(ctx);
    expect(tool.typed).toBeNull();
    expect(tool.cursorAt()).toBeNull();
    tool.hover(pointer(0, 0, { kind: "origin" }));
    expect(tool.cursorAt()).toEqual({ at: [0, 0], snapped: true });
  });
});

describe("the control point spline tool", () => {
  it("needs three points, and sends them as kind control", async () => {
    const { ctx, shapes, done } = setup();
    const tool = new SplineCtrlTool(ctx);
    expect(tool.prompt()).toBe("splineCtrlFirst");
    await tool.down(pointer(0, 0));
    await tool.down(pointer(10, 10));
    await tool.finish();
    expect(shapes()).toEqual([]);
    expect(tool.inProgress()).toBe(true);
    await tool.down(pointer(20, 0));
    await tool.finish();
    expect(shapes()).toEqual([["spline", { kind: "control", points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }] }]]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("finishes with a double click once it has three points", async () => {
    const { ctx, shapes } = setup();
    const tool = new SplineCtrlTool(ctx);
    const clock = clockOf(tool);
    for (const [u, v] of [[0, 0], [10, 10]] as const) {
      await tool.down(pointer(u, v));
      clock.advance(1000);
    }
    await tool.down(pointer(20, 0));
    clock.advance(100);
    await tool.down(pointer(20, 0));
    expect(shapes()).toHaveLength(1);
  });

  it("shows the control polygon dashed, and the curve once there are three points with the pointer", async () => {
    const { ctx } = setup();
    const tool = new SplineCtrlTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(10, 10));
    expect(tool.preview()).toMatchObject({ guides: [{ a: [0, 0], b: [10, 10] }] });
    expect(tool.preview()!.polylines).toBeUndefined();
    expect(tool.preview()!.lines).toBeUndefined();
    await tool.down(pointer(10, 10));
    tool.hover(pointer(20, 0));
    const preview = tool.preview()!;
    expect(preview.guides).toHaveLength(2);
    expect(preview.polylines![0]!.points).toEqual(controlPolyline([[0, 0], [10, 10], [20, 0]]));
  });

  it("drops the points on reset", async () => {
    const { ctx } = setup();
    const tool = new SplineCtrlTool(ctx);
    await tool.down(pointer(0, 0));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
  });
});

describe("the curves of the rubber band", () => {
  it("fitPolyline starts and ends at the first and the last point and passes through the ones between", () => {
    const line = fitPolyline([[0, 0], [20, 15], [40, 0]])!;
    expect(line[0]).toEqual([0, 0]);
    expect(line[line.length - 1]![0]).toBeCloseTo(40, 9);
    expect(line[line.length / 2 - 0.5]![0]).toBeCloseTo(20, 6);
    expect(line[line.length / 2 - 0.5]![1]).toBeCloseTo(15, 6);
  });

  it("fitPolyline is null for fewer than two points and for two on one place", () => {
    expect(fitPolyline([[0, 0]])).toBeNull();
    expect(fitPolyline([[0, 0], [0, 0], [5, 5]])).toBeNull();
  });

  it("controlPolyline is null for fewer than three points and starts and ends at the end points", () => {
    expect(controlPolyline([[0, 0], [5, 5]])).toBeNull();
    const line = controlPolyline([[0, 0], [10, 10], [20, 0], [30, 10]])!;
    expect(line[0]).toEqual([0, 0]);
    expect(line[line.length - 1]![0]).toBeCloseTo(30, 9);
    expect(line[line.length - 1]![1]).toBeCloseTo(10, 9);
  });
});

describe.each([["fit", SplineFitTool, "splineFit"], ["control", SplineCtrlTool, "splineCtrl"]] as const)("closing a %s spline with a click on its first point", (kind, Tool, id) => {
  const THREE = FIT.slice(0, 3);

  async function placed(points: readonly (readonly [number, number])[]) {
    const s = setup();
    const tool = new Tool(s.ctx);
    const clock = clockOf(tool);
    for (const [u, v] of points) {
      await tool.down(pointer(u, v));
      clock.advance(1000);
    }
    return { ...s, tool };
  }

  it("sends one closed shape without the first point twice, and is done", async () => {
    const { tool, shapes, done } = await placed(THREE);
    await tool.down(pointer(0.3, -0.2));
    expect(shapes()).toEqual([["spline", { kind, points: THREE.map(([x, y]) => ({ x, y })), closed: true }]]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("the pointer snaps to the first point, the hint says that a click closes, and the preview is the closed curve", async () => {
    const { tool } = await placed(THREE);
    tool.hover(pointer(30, 30));
    expect(tool.prompt()).toBe(`${id}Close`);
    tool.hover(pointer(0.3, -0.2));
    expect(tool.prompt()).toBe(`${id}Closing`);
    expect(tool.cursorAt()).toEqual({ at: [0, 0], snapped: true });
    const preview = tool.preview()!;
    const line = preview.polylines![0]!.points;
    expect(Math.hypot(line[0]![0] - line.at(-1)![0], line[0]![1] - line.at(-1)![1])).toBeLessThan(1e-9);
    expect(preview.hints).toContainEqual({ kind: "coincident", at: [0, 0] });
    expect(preview.guides?.length ?? 0).toBe(kind === "control" ? 3 : 0);
  });

  it("two points do not close, and a click a little further away is the next point", async () => {
    const two = await placed(THREE.slice(0, 2));
    two.tool.hover(pointer(0, 0));
    expect(two.tool.prompt()).toBe(`${id}Next`);
    const three = await placed(THREE);
    await three.tool.down(pointer(0, 3));
    expect(three.shapes()).toEqual([]);
    expect(three.tool.inProgress()).toBe(true);
  });

  it("closes on the existing point it started from", async () => {
    const { ctx, shapes } = setup();
    const tool = new Tool(ctx);
    const clock = clockOf(tool);
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    for (const [u, v] of [[20, 15], [40, 0]] as const) {
      clock.advance(1000);
      await tool.down(pointer(u, v));
    }
    clock.advance(1000);
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    expect(shapes()[0]![1]).toEqual({ kind, points: [{ snap: "p1" }, { x: 20, y: 15 }, { x: 40, y: 0 }], closed: true });
  });
});

describe("the closed curves of the preview", () => {
  it("need three points, and no two neighbours on one place", () => {
    expect(closedFitPolyline([[0, 0], [10, 0]])).toBeNull();
    expect(closedControlPolyline([[0, 0], [10, 0]])).toBeNull();
    expect(closedFitPolyline([[0, 0], [10, 0], [0, 0]])).toBeNull();
  });
});
