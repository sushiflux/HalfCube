// The centre line tool (screens/sketch/draw/centerline.ts): two clicks make one centre line through the shape "centerline", the horizontal and
// vertical directions are taken like the line tool takes them, a typed length and angle are applied, the tool ends after one line, and a refused
// shape leaves the tool where it was.
import { describe, expect, it } from "vitest";
import centerline from "../../../app/src/screens/sketch/draw/centerline.ts";
import { at, mmOf, onCurve, rig, shapesAdded, toolOf } from "./draw-lines-helpers.ts";
import type { CenterlineTool } from "../../../app/src/screens/sketch/draw/centerline.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

function setup() {
  const r = rig({ points: [["p1", 50, 50]] });
  return { ...r, tool: toolOf<CenterlineTool>(centerline, r) };
}

describe("the module", () => {
  it("is a drawing tool of the line family with its own symbol, after the line", () => {
    expect(centerline).toMatchObject({ id: "centerline", glyph: "toolCenterline", draws: true, order: 11, repeatable: true, toolbar: { group: "create", family: "line" } });
    expect(PRESETS.standard["sketch:centerline"]).toBeUndefined();
  });
});

describe("drawing", () => {
  it("makes a centre line from two clicks, runs it as one action and hands over to the select tool", async () => {
    const { tool, editor, actions, done } = setup();
    await tool.down(at(0, 0));
    expect(tool.prompt()).toBe("centerlineEnd");
    expect(tool.inProgress()).toBe(true);
    tool.hover(at(30, 20));
    await tool.down(at(30, 20));
    expect(shapesAdded(editor)).toEqual([["centerline", { a: { x: 0, y: 0 }, b: { x: 30, y: 20 } }]]);
    expect(actions).toEqual([{ kind: "centerline" }]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("centerlineStart");
  });

  it("draws the rubber band dash-dot, as a centre line", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(30, 20));
    expect(tool.preview()!.lines).toEqual([{ a: [0, 0], b: [30, 20], centerline: true }]);
  });

  it("takes an end on the horizontal or vertical through the start onto it and says so with the angle", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(30, 0.3));
    expect(tool.preview()!.hints).toContainEqual({ kind: "horizontal", at: [15, 0] });
    await tool.down(at(30, 0.3));
    expect(shapesAdded(editor)[0]![1]).toEqual({ a: { x: 0, y: 0 }, b: { x: 30, y: 0 }, angle: { value: 0, unit: "deg" } });
  });

  it("starts and ends on existing points and on curves like the line", async () => {
    const { tool, editor } = setup();
    await tool.down(at(50, 50, { kind: "point", id: "p1" }));
    await tool.down(onCurve("line", "l9", 10, 10));
    expect(shapesAdded(editor)[0]![1]).toEqual({ a: { snap: "p1" }, b: { x: 10, y: 10, onCurve: "l9" } });
  });

  it("ignores a second click on the start point", async () => {
    const { tool, editor, done } = setup();
    await tool.down(at(0, 0));
    await tool.down(at(0, 0));
    expect(shapesAdded(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });

  it("press, drag and release draws the line in one gesture", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    await tool.up(at(20, 10));
    expect(shapesAdded(editor)).toEqual([["centerline", { a: { x: 0, y: 0 }, b: { x: 20, y: 10 } }]]);
  });
});

describe("typed values", () => {
  it("a typed length goes along the direction of the pointer, and becomes the length of the line", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(10, 10));
    tool.typed.setText("length", "40");
    await tool.commitTyped();
    const [, input] = shapesAdded(editor)[0] as [string, { b: { x: number; y: number }; length: unknown }];
    expect(input.b.x).toBeCloseTo(40 * Math.SQRT1_2, 9);
    expect(input.b.y).toBeCloseTo(40 * Math.SQRT1_2, 9);
    expect(input.length).toEqual(mmOf(40));
  });

  it("a typed angle turns the line and a typed length with it", async () => {
    const { tool, editor } = setup();
    await tool.down(at(0, 0));
    tool.hover(at(10, 3));
    tool.typed.setText("length", "10");
    tool.typed.setText("angle", "90");
    await tool.commitTyped();
    const [, input] = shapesAdded(editor)[0] as [string, { b: { x: number; y: number }; angle: unknown }];
    expect(input.b.x).toBeCloseTo(0, 9);
    expect(input.b.y).toBeCloseTo(10, 9);
    expect(input.angle).toEqual({ value: 90, unit: "deg" });
  });

  it("shows the length and the angle as fields from the first point on, and nothing before", async () => {
    const { tool } = setup();
    expect(tool.liveFields()).toEqual([]);
    await tool.down(at(0, 0));
    tool.hover(at(30, 40));
    const fields = tool.liveFields();
    expect(fields.map((f) => f.id)).toEqual(["length", "angle"]);
    expect(fields[0]!.value).toBeCloseTo(50, 9);
    expect(fields[1]!.value).toBeCloseTo(53.130102354156, 9);
  });
});

describe("when the editor refuses", () => {
  it("keeps the tool: it starts over and does not hand over", async () => {
    const { tool, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "No." });
    await tool.down(at(0, 0));
    await tool.down(at(20, 5));
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
  });

  it("Esc (reset) forgets the start point and the typed text", async () => {
    const { tool } = setup();
    await tool.down(at(0, 0));
    tool.typed.setText("length", "5");
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.typed.isOpen).toBe(false);
  });
});

describe("the square pointer", () => {
  it("sits on the pointer, and on the snapped place while the pointer snaps", async () => {
    const { tool } = setup();
    expect(tool.cursorAt()).toBeNull();
    tool.hover(at(3, 4));
    expect(tool.cursorAt()).toEqual({ at: [3, 4], snapped: false });
    await tool.down(at(0, 0));
    tool.hover(at(30, 0.2));
    expect(tool.cursorAt()).toEqual({ at: [30, 0], snapped: true });
  });
});
