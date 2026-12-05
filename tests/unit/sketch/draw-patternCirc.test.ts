// The circular pattern tool (screens/sketch/draw/patternCirc.ts): sources, then the centre by a click (a point, the origin or a free point),
// then count 2 and 360 degrees to start, typed count and angle, a click or Enter makes the pattern.
import { describe, expect, it } from "vitest";
import patternCirc, { PatternCircTool } from "../../../app/src/screens/sketch/draw/patternCirc.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { onLine, pointer, setup, shapeCalls } from "./relation-fixture.ts";

describe("the circular pattern tool module", () => {
  it("is registered in the create group, family relation, with its symbol, after the rectangular pattern", () => {
    expect(drawToolOf("patternCirc")).toBe(patternCirc);
    expect(patternCirc).toMatchObject({ id: "patternCirc", glyph: "toolSketchPatternCirc", draws: true, order: 93, repeatable: true, toolbar: { group: "create", family: "relation" } });
  });
});

describe("the centre", () => {
  it("asks for the centre first, with a point under the pointer in the preview, and no values yet", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    expect(tool.prompt()).toBe("patternCircCentre");
    expect(tool.preview()).toBeNull();
    tool.hover(pointer(3, 4));
    expect(tool.preview()).toEqual({ points: [[3, 4]] });
    expect(tool.liveFields()).toEqual([]);
  });

  it("a click sets the centre and the tool shows the copies turned about it", async () => {
    const { ctx, editor } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(0, 0));
    expect(tool.prompt()).toBe("patternCircValues");
    expect(tool.inProgress()).toBe(true);
    const lines = tool.preview()!.lines!;
    expect(lines).toHaveLength(1);
    expect(lines[0]!.a[0]).toBeCloseTo(0, 9);
    expect(lines[0]!.a[1]).toBeCloseTo(0, 9);
    expect(lines[0]!.b[0]).toBeCloseTo(-10, 9);
    expect(shapeCalls(editor)).toEqual([]);
  });

  it("snaps the centre onto an existing point and onto the origin", async () => {
    const onPoint = setup(["l1"]);
    const a = new PatternCircTool(onPoint.ctx);
    await a.down(pointer(20, 10, { kind: "point", id: "p9" }));
    await a.down(pointer(0, 0));
    expect(shapeCalls(onPoint.editor)[0]![1]).toMatchObject({ center: { snap: "p9" } });
    const onOrigin = setup(["l1"]);
    const b = new PatternCircTool(onOrigin.ctx);
    await b.down(pointer(0, 0, { kind: "origin" }));
    await b.down(pointer(0, 0));
    expect(shapeCalls(onOrigin.editor)[0]![1]).toMatchObject({ center: { snap: "@origin" } });
  });
});

describe("the values and the pattern", () => {
  it("gives the count and the angle places of their own: the count is no dimension on the angle's arc, and stands off it", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(-10, 0));
    const [count, angle] = tool.liveFields();
    expect(angle!.dim.shape).toBe("angle");
    expect(count!.dim.shape).toBe("linear");
    const dim = count!.dim as { offsetPx: number; n: [number, number] };
    expect(dim.offsetPx).toBeGreaterThanOrEqual(26 + 8);
    expect(Math.abs(dim.n[0] * dim.offsetPx) >= 112 || Math.abs(dim.n[1] * dim.offsetPx) >= 26).toBe(true);
  });

  it("starts with two places over 360 degrees", async () => {
    const { ctx, editor, done, runs } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(-10, 0));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["count", 2], ["angle", 360]]);
    await tool.down(pointer(0, 0));
    expect(shapeCalls(editor)).toEqual([["pattern", { kind: "circular", sources: ["l1"], count1: 2, center: { x: -10, y: 0 }, angle: { value: 360, unit: "deg" } }]]);
    expect(runs).toEqual(["patternCirc"]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("Enter with typed count and angle makes it", async () => {
    const { ctx, editor } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(-10, 0));
    tool.typed.open("5", "count");
    tool.typed.setText("angle", "120");
    await tool.commitTyped();
    expect(shapeCalls(editor)).toEqual([["pattern", expect.objectContaining({ count1: 5, angle: { value: 120, unit: "deg" } })]]);
  });

  it("makes nothing before the centre is set, and nothing for a wrong count or angle", async () => {
    const { ctx, editor, done } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    tool.typed.open("3", "count");
    await tool.commitTyped();
    await tool.down(pointer(-10, 0));
    for (const [count, angle] of [["1", "90"], ["2.5", "90"], ["3", "0"], ["3", "361"], ["3", "abc"]] as const) {
      tool.typed.setText("count", count);
      tool.typed.setText("angle", angle);
      expect(tool.preview(), `${count} ${angle}`).toEqual({ points: [[-10, 0]] });
      await tool.commitTyped();
      await tool.down(pointer(0, 0));
    }
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it("reset forgets the centre and the sources", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(-10, 0));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("patternCircChoose");
  });

  it("holds the click back while an undo group is open", async () => {
    const { ctx, editor, done } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(-10, 0));
    const group = editor.beginGroup();
    await tool.down(pointer(0, 0));
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    group.close();
  });
});

describe("Esc and the right mouse button (cancelStep)", () => {
  it("keeps a set from the selection: with no centre nothing is open", () => {
    const { ctx } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    expect(tool.hasOpenStep()).toBe(false);
    tool.cancelStep();
    expect(tool.highlight()).toEqual(["l1"]);
    expect(tool.prompt()).toBe("patternCircCentre");
  });

  it("takes back only the centre and the typed values, keeps the set, and asks for a centre again; a second cancel then finds nothing open", async () => {
    const { ctx, editor } = setup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(0, 0));
    tool.typed.open("5", "count");
    expect(tool.hasOpenStep()).toBe(true);
    tool.cancelStep();
    expect(tool.typed.isOpen).toBe(false);
    expect(tool.hasOpenStep()).toBe(false);
    expect(tool.highlight()).toEqual(["l1"]);
    expect(tool.prompt()).toBe("patternCircCentre");
    expect(tool.liveFields()).toEqual([]);
    // A new centre starts again from the start values.
    await tool.down(pointer(-10, 0));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["count", 2], ["angle", 360]]);
    expect(shapeCalls(editor)).toEqual([]);
  });

  it("keeps a set closed by a click on empty space and takes back a set still being picked", async () => {
    const { ctx } = setup();
    const tool = new PatternCircTool(ctx);
    await tool.down(pointer(5, 0, onLine("l1")));
    expect(tool.hasOpenStep()).toBe(true);
    tool.cancelStep();
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("patternCircChoose");
    await tool.down(pointer(5, 0, onLine("l1")));
    await tool.down(pointer(30, 30));
    expect(tool.hasOpenStep()).toBe(false);
    tool.cancelStep();
    expect(tool.highlight()).toEqual(["l1"]);
  });
});
