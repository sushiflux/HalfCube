// The two tangent circle tool (screens/sketch/draw/circleTan2.ts): two clicks on curves, then the radius from the pointer (the mean of its
// distances to the two curves) or from the keyboard; the circle of the four around the two lines whose touch points are nearest the clicks
// is shown and made; the radius becomes the circle's dimension.
import { describe, expect, it, vi } from "vitest";
import circleTan2, { type CircleTan2Tool } from "../../../app/src/screens/sketch/draw/circleTan2.ts";
import type { ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import { at, mmOf, onCurve, rig, shapesAdded, toolOf, TRIANGLE } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig(TRIANGLE);
  return { ...r, tool: toolOf<CircleTan2Tool>(circleTan2, r) };
}

// The two sides l1 (the x axis, from (0,0) to (100,0)) and l3 (from (30,80) to (0,0)) meet at the origin with the angle 69.4 degrees.
const ON_L1 = onCurve("line", "l1", 30, 0);
const ON_L3 = onCurve("line", "l3", 9, 24);

describe("the module", () => {
  it("is a drawing tool of the circle family, between the three point and the three tangent circle", () => {
    expect(circleTan2).toMatchObject({ id: "circleTan2", glyph: "toolCircle2T", draws: true, order: 33, repeatable: true, toolbar: { group: "create", family: "circle" } });
  });
});

describe("picking the curves and the radius", () => {
  it("asks for the two curves and then the radius", async () => {
    const { tool } = setup();
    expect(tool.prompt()).toBe("circleTan2First");
    await tool.down(ON_L1);
    expect(tool.prompt()).toBe("circleTan2Second");
    await tool.down(ON_L3);
    expect(tool.prompt()).toBe("circleTan2Radius");
    expect(tool.highlight()).toEqual(["l1", "l3"]);
  });

  it("picks nothing on empty space, on a point or twice on the same curve", async () => {
    const { tool } = setup();
    await tool.down(at(50, 50));
    await tool.down(at(0, 0, { kind: "point", id: "p1" }));
    expect(tool.inProgress()).toBe(false);
    await tool.down(ON_L1);
    await tool.down(onCurve("line", "l1", 70, 0));
    expect(tool.prompt()).toBe("circleTan2Second");
  });

  it("says in the hint line why a click picked nothing: no curve there, or the curve is picked already; no dialog", async () => {
    const r = rig(TRIANGLE);
    const notify = vi.fn<ToolContext["notify"]>();
    const tool = toolOf<CircleTan2Tool>(circleTan2, { ...r, ctx: { ...r.ctx, notify } });
    await tool.down(at(50, 50));
    expect(notify).toHaveBeenLastCalledWith("noTangentCurve");
    await tool.down(at(0, 0, { kind: "point", id: "p1" }));
    expect(notify).toHaveBeenCalledTimes(2);
    await tool.down(ON_L1);
    expect(notify).toHaveBeenCalledTimes(2);
    await tool.down(onCurve("line", "l1", 70, 0));
    expect(notify).toHaveBeenLastCalledWith("tangentCurveTaken");
    expect(r.actions).toEqual([]);
  });

  it("the radius follows the pointer: where the pointer is, the circle's centre is, and its radius is the distance to the two curves", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L3);
    // On the bisector of the angle at the origin, 10 mm from both lines (the reference circle: centre (14.43, 10), r 10).
    tool.hover(at(14.43, 10));
    const circle = tool.preview()!.circles![0]!;
    expect(circle.r).toBeCloseTo(10, 2);
    expect(circle.c[0]).toBeCloseTo(14.43, 2);
    expect(circle.c[1]).toBeCloseTo(10, 2);
    expect(tool.preview()!.hints!.filter((h) => h.kind === "tangent")).toHaveLength(2);
  });

  it("the circle in the angle where the clicks were: the same radius on the other side of the corner gives the circle there", async () => {
    const { tool } = setup();
    await tool.down(onCurve("line", "l1", -30, 0));
    await tool.down(onCurve("line", "l3", -9, -24));
    tool.hover(at(-14.43, -10));
    const circle = tool.preview()!.circles![0]!;
    expect(circle.c[0]).toBeCloseTo(-14.43, 2);
    expect(circle.c[1]).toBeCloseTo(-10, 2);
  });

  it("shows nothing before both curves are picked, and no circle while the pointer is where the two lines meet (radius 0)", async () => {
    const { tool } = setup();
    expect(tool.preview()).toBeNull();
    await tool.down(ON_L1);
    tool.hover(at(40, 40));
    expect(tool.preview()).toBeNull();
    await tool.down(ON_L3);
    tool.hover(at(0, 0));
    expect(tool.preview()).toBeNull();
  });
});

describe("making the circle", () => {
  it("the click that sets the radius makes the circle with the radius as a quantity", async () => {
    const { tool, editor, actions, done } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L3);
    await tool.down(at(14.43, 10));
    const [[id, input]] = shapesAdded(editor) as [[string, { targets: string[]; near: unknown; radius: { value: number; unit: string } }]];
    expect(id).toBe("circle-tan");
    expect(input.targets).toEqual(["l1", "l3"]);
    expect(input.near).toEqual([{ x: 30, y: 0 }, { x: 9, y: 24 }]);
    expect(input.radius.unit).toBe("mm");
    expect(input.radius.value).toBeCloseTo(10, 2);
    // A radius that comes from the pointer sizes the circle and is no dimension.
    expect((input as { dimension?: boolean }).dimension).toBe(false);
    expect(actions).toEqual([{ kind: "circleTan2" }]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("a typed radius wins over the pointer and is kept as typed (a formula stays a formula)", async () => {
    const { tool, editor } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L3);
    tool.hover(at(30, 30));
    tool.typed.setText("circleRadius", "5");
    await tool.commitTyped();
    expect(shapesAdded(editor)[0]![1]).toEqual({ targets: ["l1", "l3"], near: [{ x: 30, y: 0 }, { x: 9, y: 24 }], radius: mmOf(5), dimension: true });
  });

  it("shows the radius as a field once both curves are picked, with the radius of the circle shown", async () => {
    const { tool } = setup();
    expect(tool.liveFields()).toEqual([]);
    await tool.down(ON_L1);
    expect(tool.liveFields()).toEqual([]);
    await tool.down(ON_L3);
    tool.hover(at(14.43, 10));
    const [field] = tool.liveFields();
    expect(field!.id).toBe("circleRadius");
    expect(field!.value).toBeCloseTo(10, 2);
    expect(field!.dim.shape).toBe("linear");
  });

  it("keeps the two curves while the pointer is where the lines meet (no radius), so the next click sets the radius", async () => {
    const { tool, editor } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L3);
    await tool.down(at(0, 0));
    expect(shapesAdded(editor)).toEqual([]);
    expect(tool.prompt()).toBe("circleTan2Radius");
    await tool.down(at(14.43, 10));
    expect(shapesAdded(editor)).toHaveLength(1);
  });

  it("a refusal of the editor starts the tool over without handing over", async () => {
    const { tool, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "No circle with the radius 400 mm touches these curves." });
    await tool.down(ON_L1);
    await tool.down(ON_L3);
    await tool.down(at(14.43, 10));
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
  });
});
