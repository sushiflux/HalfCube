// The corner tools (screens/sketch/modify/{fillet,chamferEqual,chamferDistAngle,chamferTwoDist,blend}.ts): how a corner is chosen (the point where two curves end,
// or two curves one after the other), the field that starts at 10 mm (the angle at 45 degrees), the preview, the refusal at the field, and what is handed
// to the editor as ONE modification. Local stand-ins: the shared editor knows no modifications.
import { describe, expect, it, vi } from "vitest";
import type { EditOutcome } from "../../../app/src/model/index.ts";
import blend, { BlendTool } from "../../../app/src/screens/sketch/modify/blend.ts";
import chamferDistAngle, { ChamferDistAngleTool } from "../../../app/src/screens/sketch/modify/chamferDistAngle.ts";
import chamferEqual, { ChamferEqualTool } from "../../../app/src/screens/sketch/modify/chamferEqual.ts";
import chamferTwoDist, { ChamferTwoDistTool } from "../../../app/src/screens/sketch/modify/chamferTwoDist.ts";
import fillet, { DEFAULT_RADIUS_MM, FilletTool } from "../../../app/src/screens/sketch/modify/fillet.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { isRepeatableTool } from "../../../app/src/screens/sketch/tools.ts";
import type { Notice, Pointer, Tool, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });
const onLine = (id: string, u: number, v: number): SketchHit => ({ kind: "line", id, u, v });
const onPoint = (id: string): SketchHit => ({ kind: "point", id });

class Editor extends FakeEditor {
  modifies: { id: string; input: Record<string, unknown> }[] = [];
  modifyOutcome: EditOutcome = { ok: true };
  override modify = (id: string, input: unknown): Promise<EditOutcome> => {
    this.modifies.push({ id, input: input as Record<string, unknown> });
    return Promise.resolve(this.modifyOutcome);
  };
}

/** A 20 x 10 rectangle l1 (bottom), l2 (right), l3 (top), l4 (left) and a circle l-less c1 far away. */
function setup() {
  const editor = new Editor();
  editor.seed({
    points: [["p1", 0, 0], ["p2", 20, 0], ["p3", 20, 10], ["p4", 0, 10], ["m", 50, 0]],
    lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"], ["l3", "p3", "p4"], ["l4", "p4", "p1"]],
    circles: [["c1", "m", 5]],
  });
  const done = vi.fn<() => void>();
  const notify = vi.fn<(notice: Notice) => void>();
  const outcomes: EditOutcome[] = [];
  const runs: string[] = [];
  const ctx: ToolContext = {
    view: () => editor.getView(),
    editor,
    run: async (action, call) => {
      runs.push(action.kind);
      const outcome = await call();
      outcomes.push(outcome);
      return outcome;
    },
    done,
    selection: () => [],
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify,
    pxPerMm: () => PX_PER_MM,
  };
  return { editor, ctx, done, notify, outcomes, runs };
}

const bottom = onLine("l1", 5, 0);
const right = onLine("l2", 20, 8);

describe("the modules", () => {
  it("are registered in the Ändern group in the family corner, in this order, repeatable with the space bar; only the fillet has a button", () => {
    expect(drawToolOf("fillet")).toBe(fillet);
    expect(drawToolOf("chamferEqual")).toBe(chamferEqual);
    expect(drawToolOf("chamferDistAngle")).toBe(chamferDistAngle);
    expect(drawToolOf("chamferTwoDist")).toBe(chamferTwoDist);
    expect(drawToolOf("blend")).toBe(blend);
    expect(fillet).toMatchObject({ glyph: "toolSketchFillet", draws: false, order: 200, repeatable: true, toolbar: { group: "modify", button: true, family: "corner" } });
    expect(chamferEqual).toMatchObject({ glyph: "toolSketchChamfer", draws: false, order: 201, repeatable: true, toolbar: { group: "modify", family: "corner" } });
    expect(chamferDistAngle).toMatchObject({ glyph: "toolSketchChamferDA", order: 202, toolbar: { group: "modify", family: "corner" } });
    expect(chamferTwoDist).toMatchObject({ glyph: "toolSketchChamfer2D", order: 203, toolbar: { group: "modify", family: "corner" } });
    expect(blend).toMatchObject({ glyph: "toolBlend", draws: false, order: 225, repeatable: true, toolbar: { group: "modify", family: "offset" } });
    for (const id of ["fillet", "chamferEqual", "chamferDistAngle", "chamferTwoDist", "blend"] as const) expect(isRepeatableTool(id)).toBe(true);
    expect(chamferEqual.toolbar.button).toBeUndefined();
  });
});

describe("choosing the corner", () => {
  it("a click on the point where two curves end takes the corner at once: the field starts at 10 mm, and the arc is previewed", async () => {
    const { ctx } = setup();
    const tool = new FilletTool(ctx);
    expect(tool.prompt()).toBe("filletPick");
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(20, 0, onPoint("p2")));
    expect(tool.inProgress()).toBe(true);
    expect(tool.prompt()).toBe("filletRadius");
    expect(tool.highlight().sort()).toEqual(["l1", "l2"]);
    expect(DEFAULT_RADIUS_MM).toBe(10);
    const fields = tool.liveFields();
    expect(fields.map((f) => [f.id, f.value])).toEqual([["filletRadius", 10]]);
    // 10 mm fits the 20 x 10 rectangle's bottom line but not its right line: the radius is too large, said at the field.
    expect(tool.fieldNote("filletRadius")).toEqual({ code: "filletTooLarge" });
    tool.typed.open("3", "filletRadius");
    tool.typedChanged();
    expect(tool.fieldNote("filletRadius")).toBeNull();
    const arc = tool.preview()!.arcs![0]!;
    expect(arc.c[0]).toBeCloseTo(17, 9);
    expect(arc.c[1]).toBeCloseTo(3, 9);
    expect(arc.r).toBe(3);
    expect(tool.preview()!.points).toHaveLength(2);
  });

  it("two clicks on two curves take their corner; the first one clicked is the first curve", async () => {
    const { ctx } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(5, 0, bottom));
    expect(tool.prompt()).toBe("filletSecond");
    expect(tool.inProgress()).toBe(true);
    expect(tool.liveFields()).toEqual([]);
    tool.hover(pointer(20, 8, right));
    expect(tool.highlight().sort()).toEqual(["l1", "l2"]);
    // The corner under the pointer is shown before it is clicked.
    tool.typed.open("3", "filletRadius");
    expect(tool.preview()!.arcs).toHaveLength(1);
    await tool.down(pointer(20, 8, right));
    expect(tool.prompt()).toBe("filletRadius");
    expect(tool.liveFields()).toHaveLength(1);
  });

  it("a click on the same curve twice picks nothing new; a click on a corner that is chosen takes it out again", async () => {
    const { ctx } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(5, 0, bottom));
    await tool.down(pointer(8, 0, onLine("l1", 8, 0)));
    expect(tool.prompt()).toBe("filletSecond");
    tool.reset();
    await tool.down(pointer(20, 0, onPoint("p2")));
    await tool.down(pointer(20, 0, onPoint("p2")));
    expect(tool.inProgress()).toBe(false);
  });

  it("a point where no corner is (one curve ends there) takes nothing", async () => {
    const { ctx } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(50, 0, onPoint("m")));
    expect(tool.inProgress()).toBe(false);
  });

  it("a text or a copy of a pattern is refused with its reason when clicked", async () => {
    const { ctx, editor, outcomes, runs } = setup();
    editor.view.texts.push({ id: "t1" } as never);
    const tool = new FilletTool(ctx);
    await tool.down(pointer(5, 5, { kind: "text", id: "t1", u: 5, v: 5 }));
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "invalid", code: "modifyText" });
    expect(runs).toEqual(["fillet"]);
    expect(tool.inProgress()).toBe(false);
  });

  it("Esc and the right mouse button (reset) take back the choice and the tool stays", async () => {
    const { ctx, done } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.liveFields()).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });
});

describe("making the fillet", () => {
  it("Enter makes all chosen corners with the typed radius as ONE modification and ends the tool", async () => {
    const { ctx, editor, done, runs } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    await tool.down(pointer(20, 10, onPoint("p3")));
    tool.typed.open("3", "filletRadius");
    tool.typedChanged();
    await tool.commitTyped();
    expect(editor.modifies).toHaveLength(1);
    expect(editor.modifies[0]!.id).toBe("fillet");
    const input = editor.modifies[0]!.input as { corners: { a: string; b: string }[]; radius: unknown };
    expect(input.corners.map((c) => [c.a, c.b])).toEqual([["l1", "l2"], ["l2", "l3"]]);
    expect(input.radius).toEqual({ value: 3, unit: "mm" });
    expect(runs).toEqual(["fillet"]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("tells what the rules took away, after done() (which clears a notice), and says nothing when nothing was", async () => {
    const { ctx, editor, done, notify } = setup();
    const order: string[] = [];
    done.mockImplementation(() => order.push("done"));
    notify.mockImplementation(() => order.push("notify"));
    editor.modifyOutcome = { ok: true, notes: [{ kind: "dropped", items: [{ id: "d1", what: "dimension", kind: "distance", name: "d1" }] }] };
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    tool.typed.open("3", "filletRadius");
    tool.typedChanged();
    await tool.commitTyped();
    expect(order).toEqual(["done", "notify"]);
    expect(notify.mock.calls).toEqual([[{ id: "lines", lines: [{ kind: "dropped", items: [{ id: "d1", what: "dimension", kind: "distance", name: "d1" }] }] }]]);
    editor.modifyOutcome = { ok: true };
    await tool.down(pointer(20, 0, onPoint("p2")));
    tool.typed.open("3", "filletRadius");
    tool.typedChanged();
    await tool.commitTyped();
    expect(notify).toHaveBeenCalledOnce();
  });

  it("a click on empty space makes the chosen corners too; with nothing chosen it only lets go of the first curve", async () => {
    const { ctx, editor, done } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(5, 0, bottom));
    await tool.down(pointer(30, 30));
    expect(editor.modifies).toEqual([]);
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(20, 0, onPoint("p2")));
    tool.typed.open("2", "filletRadius");
    await tool.down(pointer(30, 30));
    expect(editor.modifies).toHaveLength(1);
    expect(done).toHaveBeenCalledOnce();
  });

  it("a radius that does not fit makes no edit, is refused with its code, and the tool stays as it is", async () => {
    const { ctx, editor, outcomes, done } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    await tool.finish();
    expect(editor.modifies).toEqual([]);
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "invalid", code: "filletTooLarge" });
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });

  it("a text that is no radius makes no edit", async () => {
    const { ctx, editor } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    tool.typed.setText("filletRadius", "abc");
    await tool.finish();
    expect(editor.modifies).toEqual([]);
    expect(tool.inProgress()).toBe(true);
  });

  it("a refusal of the editor leaves the corners chosen and the typed radius as it was", async () => {
    const { ctx, editor, done } = setup();
    editor.modifyOutcome = { ok: false, reason: "invalid", message: "No.", code: "filletTooLarge" };
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    tool.typed.open("3", "filletRadius");
    await tool.commitTyped();
    expect(editor.modifies).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    expect(tool.typed.text("filletRadius")).toBe("3");
  });
});

describe("the chamfer tools", () => {
  it("equal legs: one field at 10 mm on the leg, the chamfer is previewed, the modification has the mode and the length", async () => {
    const { ctx, editor } = setup();
    const tool = new ChamferEqualTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["chamferDistance", 10]]);
    // 10 mm does not fit the 10 mm tall right line (it would use all of it): said at the field.
    expect(tool.fieldNote("chamferDistance")).toEqual({ code: "chamferNoFit" });
    tool.typed.open("3", "chamferDistance");
    tool.typedChanged();
    expect(tool.fieldNote("chamferDistance")).toBeNull();
    expect(tool.preview()!.lines).toEqual([{ a: [17, 0], b: [20, 3] }]);
    await tool.commitTyped();
    expect(editor.modifies[0]).toMatchObject({ id: "chamfer", input: { mode: "equal", distance: { value: 3, unit: "mm" } } });
    expect((editor.modifies[0]!.input as { distance2?: unknown }).distance2).toBeUndefined();
  });

  it("a leg and an angle: two fields (10 mm and 45 degrees); a refusal about the angle is said at the angle", async () => {
    const { ctx, editor } = setup();
    const tool = new ChamferDistAngleTool(ctx);
    await tool.down(pointer(5, 0, bottom));
    await tool.down(pointer(20, 8, right));
    tool.typed.open("4", "chamferDistance");
    tool.typedChanged();
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["chamferDistance", 4], ["chamferAngle", 45]]);
    const chamfer = tool.preview()!.lines![0]!;
    expect(chamfer.a).toEqual([16, 0]);
    expect(chamfer.b[0]).toBeCloseTo(20, 9);
    expect(chamfer.b[1]).toBeCloseTo(4, 9);
    tool.typed.setText("chamferAngle", "100");
    tool.typedChanged();
    expect(tool.fieldNote("chamferAngle")).toEqual({ code: "chamferNoFit" });
    expect(tool.fieldNote("chamferDistance")).toBeNull();
    tool.typed.setText("chamferAngle", "30");
    tool.typedChanged();
    await tool.finish();
    expect(editor.modifies).toHaveLength(1);
    expect(editor.modifies[0]).toMatchObject({ id: "chamfer", input: { mode: "distAngle", distance: { value: 4 }, angle: { value: 30, unit: "deg" } } });
    expect(editor.modifies[0]!.input).toMatchObject({ corners: [{ a: "l1", b: "l2" }] });
  });

  it("two legs: the first on the first line clicked; a second length that is too long is said at the second field", async () => {
    const { ctx, editor } = setup();
    const tool = new ChamferTwoDistTool(ctx);
    await tool.down(pointer(20, 8, right));
    await tool.down(pointer(5, 0, bottom));
    tool.typed.open("2", "chamferDistance");
    tool.typed.setText("chamferDistance2", "15");
    tool.typedChanged();
    // The first line clicked is the right one (l2, 10 mm tall): the first distance belongs to it, the second to the bottom line (20 mm).
    expect(tool.liveFields().map((f) => f.id)).toEqual(["chamferDistance", "chamferDistance2"]);
    expect(tool.fieldNote("chamferDistance")).toBeNull();
    expect(tool.fieldNote("chamferDistance2")).toBeNull();
    tool.typed.setText("chamferDistance", "12");
    tool.typedChanged();
    expect(tool.fieldNote("chamferDistance")).toEqual({ code: "chamferNoFit" });
    tool.typed.setText("chamferDistance", "2");
    tool.typed.setText("chamferDistance2", "25");
    tool.typedChanged();
    expect(tool.fieldNote("chamferDistance2")).toEqual({ code: "chamferNoFit" });
    tool.typed.setText("chamferDistance2", "3");
    tool.typedChanged();
    await tool.finish();
    expect(editor.modifies[0]).toMatchObject({ id: "chamfer", input: { mode: "twoDist", distance: { value: 2 }, distance2: { value: 3 }, corners: [{ a: "l2", b: "l1" }] } });
  });

  it("two corners in one go: both are handed over, and a click on a corner chosen takes it out", async () => {
    const { ctx, editor } = setup();
    const tool = new ChamferEqualTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    await tool.down(pointer(0, 10, onPoint("p4")));
    await tool.down(pointer(20, 10, onPoint("p3")));
    await tool.down(pointer(20, 10, onPoint("p3")));
    tool.typed.open("2", "chamferDistance");
    await tool.commitTyped();
    expect((editor.modifies[0]!.input as { corners: unknown[] }).corners).toHaveLength(2);
  });

  it("a circle is no corner: the refusal says so at the field", async () => {
    const { ctx } = setup();
    const tool = new ChamferEqualTool(ctx);
    await tool.down(pointer(5, 0, bottom));
    await tool.down(pointer(55, 0, { kind: "circle", id: "c1", u: 55, v: 0 }));
    expect(tool.fieldNote("chamferDistance")).toEqual({ code: "chamferNotLines" });
  });
});

describe("the blend curve tool", () => {
  /** Two lines with a gap: m1 from (0, 0) to (10, 0), m2 from (20, 10) to (30, 10). */
  function gap() {
    const s = setup();
    s.editor.seed({ points: [["a", 0, 0], ["b", 10, 0], ["c", 20, 10], ["d", 30, 10]], lines: [["m1", "a", "b"], ["m2", "c", "d"]] });
    return s;
  }

  it("the first click takes the curve and the end it is nearer to; the second click makes the blend at once, as one modification", async () => {
    const { ctx, editor, done } = gap();
    const tool = new BlendTool(ctx);
    expect(tool.prompt()).toBe("blendFirst");
    await tool.down(pointer(8, 0, onLine("m1", 8, 0)));
    expect(tool.prompt()).toBe("blendSecond");
    expect(tool.inProgress()).toBe(true);
    tool.hover(pointer(22, 10, onLine("m2", 22, 10)));
    const preview = tool.preview()!;
    expect(preview.points).toEqual([[10, 0], [20, 10]]);
    expect(preview.polylines![0]!.points[0]).toEqual([10, 0]);
    await tool.down(pointer(22, 10, onLine("m2", 22, 10)));
    expect(editor.modifies).toEqual([{ id: "blend", input: { a: "m1", endA: "end", b: "m2", endB: "start" } }]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("a click on a circle is refused with its reason, a click on empty space does nothing, reset takes back the first click", async () => {
    const { ctx, editor, outcomes } = gap();
    const tool = new BlendTool(ctx);
    await tool.down(pointer(55, 0, { kind: "circle", id: "c1", u: 55, v: 0 }));
    expect(outcomes.at(-1)).toMatchObject({ ok: false, code: "blendNoEnds" });
    await tool.down(pointer(40, 40));
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(8, 0, onLine("m1", 8, 0)));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(editor.modifies).toEqual([]);
  });

  it("the same end twice makes nothing; a refusal of the editor keeps the first click", async () => {
    const { ctx, editor } = gap();
    const tool = new BlendTool(ctx);
    await tool.down(pointer(8, 0, onLine("m1", 8, 0)));
    await tool.down(pointer(9, 0, onLine("m1", 9, 0)));
    expect(editor.modifies).toEqual([]);
    editor.modifyOutcome = { ok: false, reason: "invalid", message: "No.", code: "blendNoEnds" };
    await tool.down(pointer(22, 10, onLine("m2", 22, 10)));
    expect(editor.modifies).toHaveLength(1);
    expect(tool.inProgress()).toBe(true);
  });
});

/** Every tool answers the rest of the interface calmly when nothing is chosen. */
describe("a tool with nothing chosen", () => {
  it("has no fields, no preview and no note", () => {
    const { ctx } = setup();
    const tools: Tool[] = [new FilletTool(ctx), new ChamferEqualTool(ctx), new ChamferDistAngleTool(ctx), new ChamferTwoDistTool(ctx), new BlendTool(ctx)];
    for (const tool of tools) {
      expect(tool.inProgress()).toBe(false);
      expect(tool.liveFields()).toEqual([]);
      expect(tool.preview()).toBeNull();
      expect(tool.fieldNote?.("filletRadius") ?? null).toBeNull();
    }
  });
});

describe("the largest radius of the fillet tool", () => {
  it("is there as soon as a corner is chosen: the shorter leg of the 20 x 10 corner, and nothing before", async () => {
    const { ctx } = setup();
    const tool = new FilletTool(ctx);
    expect(tool.limit()).toBeNull();
    await tool.down(pointer(20, 0, onPoint("p2")));
    const limit = tool.limit();
    expect(limit).toMatchObject({ field: "filletRadius", value: DEFAULT_RADIUS_MM, corners: 1, hot: false });
    // The corner p2 is made of l1 (20 long) and l2 (10 long): the radius ends at the 10.
    expect(limit?.largest).toMatchObject({ state: "found", valid: expect.toSatisfy((v: number) => v > 9.999 && v <= 10) });
  });

  it("follows the typed radius as the value and asks again only for other corners; the corner that limits is named and lit up on its name", async () => {
    const { ctx } = setup();
    const tool = new FilletTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    const first = tool.limit();
    tool.typed.setText("filletRadius", "4");
    tool.typedChanged();
    const typed = tool.limit();
    expect(typed?.value).toBe(4);
    // The same answer object: typing the value searched nothing.
    expect(typed?.largest).toBe(first?.largest);
    await tool.down(pointer(20, 10, onPoint("p3")));
    const two = tool.limit();
    expect(two?.corners).toBe(2);
    expect(two?.largest).not.toBe(first?.largest);
    expect(two?.hot).toBe(false);
    tool.hoverLimit(true);
    expect(tool.limit()?.hot).toBe(true);
    const lit = tool.highlight();
    expect(lit.length).toBeGreaterThan(0);
    tool.hoverLimit(false);
    expect(tool.limit()?.hot).toBe(false);
    tool.reset();
    expect(tool.limit()).toBeNull();
  });

  it("is not there for the chamfer tools", async () => {
    const { ctx } = setup();
    const tool = new ChamferEqualTool(ctx);
    await tool.down(pointer(20, 0, onPoint("p2")));
    expect(tool.limit?.()).toBeNull();
  });
});
