// The fields of the second direction of the rectangular pattern while drawing (screens/sketch/draw/patternRect.ts, pattern-fields.ts): they stand
// where values that do not depend on the pointer put them, so a pointer that moves towards them does not move them; the direction freezes while the
// pointer is on a field; a click on a field types into it and makes no pattern.
import { describe, expect, it } from "vitest";
import { PatternRectTool } from "../../../app/src/screens/sketch/draw/patternRect.ts";
import { fieldAt, rectangularLiveFields } from "../../../app/src/screens/sketch/pattern-fields.ts";
import { liveDimensionGraphic } from "../../../app/src/viewport/sketch/dimensions.ts";
import { PX_PER_MM } from "./fakes.ts";
import { pointer, setup, shapeCalls } from "./relation-fixture.ts";

const second = (tool: PatternRectTool) => tool.liveFields().filter((f) => f.id === "count2" || f.id === "spacing2");
const first = (tool: PatternRectTool) => tool.liveFields().filter((f) => f.id !== "count2" && f.id !== "spacing2");
const labelOf = (tool: PatternRectTool, id: string): [number, number] => {
  const f = tool.liveFields().find((x) => x.id === id)!;
  const at = liveDimensionGraphic(id, f.dim, 1 / PX_PER_MM, false).label;
  return [at[0], at[1]];
};

describe("the fields of the second direction", () => {
  it("do not depend on where the pointer is: only the fields of the first direction follow it", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(100, 3));
    const right = [second(tool), first(tool)] as const;
    tool.hover(pointer(-100, 3));
    expect(second(tool)).toEqual(right[0]);
    expect(first(tool)).not.toEqual(right[1]);
    tool.hover(pointer(5, 100));
    expect(second(tool)).toEqual(right[0]);
  });

  it("stand in the frame of the angle that was typed, and move with that and nothing else", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(100, 3));
    const zero = second(tool);
    tool.typed.setText("angle", "45");
    const turned = second(tool);
    expect(turned).not.toEqual(zero);
    tool.hover(pointer(-100, -50));
    expect(second(tool)).toEqual(turned);
    // The fields of the first direction are on the typed angle too.
    expect(first(tool).find((f) => f.id === "angle")!.value).toBe(45);
  });

  it("keep the frame of the last angle that read while its text is wrong", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("angle", "45");
    const turned = second(tool);
    tool.typed.setText("angle", "4x");
    expect(second(tool)).toEqual(turned);
  });

  it("the pure layout: the frame decides the second direction, the angle of the row the first", () => {
    const v = { count1: 2, count2: 2, direction1Deg: 90, spacing1Mm: 10, spacing2Mm: 10 };
    const a = rectangularLiveFields(v, [0, 0], 0);
    const b = rectangularLiveFields({ ...v, direction1Deg: 20 }, [0, 0], 0);
    expect(a.filter((f) => f.id.endsWith("2"))).toEqual(b.filter((f) => f.id.endsWith("2")));
    expect(a.find((f) => f.id === "count")).not.toEqual(b.find((f) => f.id === "count"));
  });
});

describe("the pointer on a field", () => {
  it("keeps the direction it had while the pointer is on (or at) a field", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(100, 1));
    expect(tool.liveFields().find((f) => f.id === "angle")!.value).toBe(0);
    const [u, v] = labelOf(tool, "count2");
    expect(fieldAt(tool.liveFields(), [u, v], PX_PER_MM)).toBe("count2");
    tool.hover(pointer(u, v));
    expect(tool.liveFields().find((f) => f.id === "angle")!.value).toBe(0);
    // Beside the field it follows again.
    tool.hover(pointer(5, 100));
    expect(tool.liveFields().find((f) => f.id === "angle")!.value).toBe(90);
  });

  it("a click on a field types into it, makes no pattern and leaves the text as it is", async () => {
    const { ctx, editor, done } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(100, 1));
    const [u, v] = labelOf(tool, "spacing2");
    await tool.down(pointer(u, v));
    expect(tool.typed.isOpen).toBe(true);
    expect(tool.typed.active).toBe("spacing2");
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it("no field is touched far from every field", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.hover(pointer(100, 1));
    expect(fieldAt(tool.liveFields(), [100, 100], PX_PER_MM)).toBeNull();
    expect(fieldAt(tool.liveFields(), [0, 0], 0)).toBeNull();
  });
});
