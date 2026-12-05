// The rectangular pattern tool (screens/sketch/draw/patternRect.ts): count 2 and spacing 10 mm to start, the direction from the pointer
// (snapped to the axes within 3 degrees), typed count, spacing, direction and a second row; a click or Enter hands the shape to the editor.
import { describe, expect, it } from "vitest";
import patternRect, { PatternRectTool } from "../../../app/src/screens/sketch/draw/patternRect.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { onLine, pointer, setup, shapeCalls } from "./relation-fixture.ts";

describe("the rectangular pattern tool module", () => {
  it("is registered in the create group, family relation, with its symbol, after the mirror", () => {
    expect(drawToolOf("patternRect")).toBe(patternRect);
    expect(patternRect).toMatchObject({ id: "patternRect", glyph: "toolSketchPatternRect", draws: true, order: 92, repeatable: true, toolbar: { group: "create", family: "relation" } });
  });
});

describe("the values", () => {
  it("starts with two places and 10 mm, with the direction along the pointer", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    expect(tool.prompt()).toBe("patternRectValues");
    tool.hover(pointer(40, 1));
    const fields = tool.liveFields();
    expect(fields.map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    // The second direction is there from the start: one row (its count is 1), spaced like the first.
    expect(fields.map((f) => f.value)).toEqual([2, 10, 0, 1, 10]);
  });

  it("shows the copies the values make", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(5, 80)); // straight up from the middle of the line
    const first = tool.preview()!.lines!;
    expect(first).toHaveLength(1);
    expect(first[0]!.a[0]).toBeCloseTo(0, 9);
    expect(first[0]!.a[1]).toBeCloseTo(10, 9);
    expect(first[0]!.b[0]).toBeCloseTo(10, 9);
    tool.typed.setText("count", "3");
    tool.typed.setText("spacing", "4");
    const lines = tool.preview()!.lines!;
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => Number(l.a[1].toFixed(9)))).toEqual([4, 8]);
  });

  it("snaps the direction to an axis within three degrees and not beyond", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(105, 4)); // 2.3 degrees above the u axis from (5, 0)
    expect(tool.liveFields()[2]!.value).toBe(0);
    tool.hover(pointer(105, 10));
    expect(tool.liveFields()[2]!.value).toBeCloseTo(5.71, 2);
    tool.hover(pointer(-45, 2)); // nearly along -u: 180, not -180
    expect(tool.liveFields()[2]!.value).toBe(180);
  });

  it("shows the fields of the second direction from the start, and a typed count of rows keeps them", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    expect(tool.liveFields().map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    tool.typed.setText("count2", "2");
    const fields = tool.liveFields();
    expect(fields.map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    expect(fields[3]!.value).toBe(2);
    expect(fields[4]!.value).toBe(10);
  });

  it("puts the line of the second direction where the next row would be, also while there is only one row", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(40, 1));
    const second = tool.liveFields().find((f) => f.id === "count2")!;
    expect(second.dim.shape).toBe("linear");
    const { a, b } = second.dim as { a: [number, number]; b: [number, number] };
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(10, 9);
  });

  it("makes no preview, but keeps its fields, for a count that is not a whole number", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    for (const bad of ["2.5", "abc", "-3", "0"]) {
      tool.typed.setText("count", bad);
      expect(tool.preview()).toBeNull();
      expect(tool.liveFields().map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    }
  });
});

describe("making the pattern", () => {
  it("a click makes it with the defaults and the direction of the click, and ends the tool", async () => {
    const { ctx, editor, done, runs } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    await tool.down(pointer(5, 50));
    expect(shapeCalls(editor)).toEqual([["pattern", { kind: "rectangular", sources: ["l1"], count1: 2, direction1: { value: 90, unit: "deg" }, spacing1: { value: 10, unit: "mm" } }]]);
    expect(runs).toEqual(["patternRect"]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("Enter with typed values makes it with count, spacing and angle as typed", async () => {
    const { ctx, editor } = setup(["l1", "l2"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.open("4", "count");
    tool.typed.setText("spacing", "25");
    tool.typed.setText("angle", "30");
    await tool.commitTyped();
    expect(shapeCalls(editor)).toEqual([["pattern", { kind: "rectangular", sources: ["l1", "l2"], count1: 4, direction1: { value: 30, unit: "deg" }, spacing1: { value: 25, unit: "mm" } }]]);
  });

  it("a second row hands over count2 and, when typed, its spacing", async () => {
    const { ctx, editor } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.open("3", "count");
    tool.typed.setText("count2", "2");
    tool.typed.setText("spacing2", "7");
    await tool.commitTyped();
    expect(shapeCalls(editor)[0]![1]).toMatchObject({ count1: 3, count2: 2, spacing2: { value: 7, unit: "mm" } });
    const second = setup(["l1"]);
    const again = new PatternRectTool(second.ctx);
    again.typed.open("2", "count2");
    await again.commitTyped();
    const input = shapeCalls(second.editor)[0]![1] as Record<string, unknown>;
    expect(input["count2"]).toBe(2);
    expect("spacing2" in input).toBe(false);
  });

  it("makes nothing for a wrong value or for one place only, and keeps the tool as it is", async () => {
    const { ctx, editor, done } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.open("1", "count");
    await tool.commitTyped();
    await tool.down(pointer(5, 50));
    tool.typed.setText("count", "x");
    await tool.commitTyped();
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });

  it("Enter without typed values does nothing", async () => {
    const { ctx, editor } = setup(["l1"]);
    await new PatternRectTool(ctx).commitTyped();
    expect(shapeCalls(editor)).toEqual([]);
  });

  it("holds the click back while an undo group is open", async () => {
    const { ctx, editor, done } = setup(["l1"]);
    const group = editor.beginGroup();
    await new PatternRectTool(ctx).down(pointer(5, 50));
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    group.close();
  });
});

describe("choosing the sources in the tool", () => {
  it("collects clicked elements, goes on with a click on empty space and makes the pattern with the next click", async () => {
    const { ctx, editor } = setup();
    const tool = new PatternRectTool(ctx);
    expect(tool.prompt()).toBe("patternRectChoose");
    await tool.down(pointer(5, 0, onLine("l1")));
    await tool.down(pointer(30, 30));
    expect(tool.prompt()).toBe("patternRectValues");
    expect(shapeCalls(editor)).toEqual([]);
    await tool.down(pointer(5, -50));
    expect(shapeCalls(editor)).toEqual([["pattern", expect.objectContaining({ sources: ["l1"], direction1: { value: -90, unit: "deg" } })]]);
  });
});

describe("Esc and the right mouse button (cancelStep)", () => {
  it("keeps a final set and takes back the typed values; the tool stays on its values", async () => {
    const { ctx, editor } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    expect(tool.hasOpenStep()).toBe(false);
    tool.typed.open("5", "count");
    expect(tool.typed.isOpen).toBe(true);
    tool.cancelStep();
    expect(tool.typed.isOpen).toBe(false);
    expect(tool.highlight()).toEqual(["l1"]);
    expect(tool.prompt()).toBe("patternRectValues");
    expect(tool.liveFields().find((f) => f.id === "count")!.value).toBe(2);
    expect(shapeCalls(editor)).toEqual([]);
  });

  it("takes back a set that is still being picked", async () => {
    const { ctx } = setup();
    const tool = new PatternRectTool(ctx);
    await tool.down(pointer(5, 0, onLine("l1")));
    expect(tool.hasOpenStep()).toBe(true);
    tool.cancelStep();
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("patternRectChoose");
  });
});
