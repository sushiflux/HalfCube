// The tools trim, extend and break (screens/sketch/modify/{trim,extend,break}.ts and the shared screens/sketch/cut-tool.ts): they do nothing until the
// click; the pointer shows the piece that goes, the stretch that is added or the piece that becomes a curve of its own, and says why a click would be
// refused; the engine is asked once per state of the sketch, never per pointer move; a click makes ONE modification and the tool stays active.
// Local stand-ins: the shared editor knows no modifications.
import { describe, expect, it, vi } from "vitest";
import type { CurveCuts } from "../../../app/src/engine/generated/protocol.ts";
import type { CurveOpsOutcome, EditOutcome } from "../../../app/src/model/index.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import breakModule, { BreakTool } from "../../../app/src/screens/sketch/modify/break.ts";
import extendModule, { ExtendTool } from "../../../app/src/screens/sketch/modify/extend.ts";
import trimModule, { TrimTool } from "../../../app/src/screens/sketch/modify/trim.ts";
import { isRepeatableTool } from "../../../app/src/screens/sketch/tools.ts";
import type { Notice, Pointer, Tool, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

const pointer = (u: number, v: number, hit: SketchHit | null = null, shift = false): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift });
const onLine = (id: string, u: number, v: number): SketchHit => ({ kind: "line", id, u, v });
const onCircle = (id: string, u: number, v: number): SketchHit => ({ kind: "circle", id, u, v });
/** Lets the answer of the engine stand-in arrive. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The shared fake editor with the two calls that the tools use, recorded. */
class Editor extends FakeEditor {
  modifies: { id: string; input: Record<string, unknown> }[] = [];
  asked: unknown[] = [];
  modifyOutcome: EditOutcome = { ok: true };
  answer: CurveOpsOutcome<CurveCuts[]> = { ok: true, value: [] };
  override modify = (id: string, input: unknown): Promise<EditOutcome> => {
    this.modifies.push({ id, input: input as Record<string, unknown> });
    // An edit that was made gives the sketch a new state: a new view object, like the real editor's.
    if (this.modifyOutcome.ok) this.view = { ...this.view };
    return Promise.resolve(this.modifyOutcome);
  };
  override curveOps = ((op: unknown) => {
    this.asked.push(op);
    return Promise.resolve(this.answer);
  }) as never;
}

/** The fixed edge of a face: a projected line the cuts of the engine know like an own one. */
const PROJECTED = { points: [{ id: "@vertex:1", x: 0, y: 5 }, { id: "@vertex:2", x: 20, y: 5 }], lines: [{ id: "@edge:1", p1: "@vertex:1", p2: "@vertex:2" }], circles: [], arcs: [] };

const cross = (t: number, x: number, y: number, other: string) => ({ t, x, y, with: other, kind: "cross" as const });

/**
 * A line l1 along u from (0,0) to (20,0), a vertical line l2 at u = 10 from (10,-10) to (10,10) that crosses it, a lone line l3 from (0,30) to (20,30)
 * and a circle c1 about (50,0) with radius 10. The engine stand-in says: l1 and l2 cross at (10,0); the circle is cut by nothing.
 */
function setup() {
  const editor = new Editor();
  editor.seed({
    points: [["p1", 0, 0], ["p2", 20, 0], ["p3", 10, -10], ["p4", 10, 10], ["p5", 0, 30], ["p6", 20, 30], ["m", 50, 0]],
    lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"], ["l3", "p5", "p6"]],
    circles: [["c1", "m", 10]],
  });
  editor.answer = {
    ok: true,
    value: [
      { curve: "l1", cuts: [cross(0.5, 10, 0, "l2")], extensions: [] },
      { curve: "l2", cuts: [cross(0.5, 10, 0, "l1")], extensions: [] },
      { curve: "l3", cuts: [], extensions: [] },
      { curve: "c1", cuts: [], extensions: [] },
    ],
  };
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
  return { editor, ctx, done, notify, runs, outcomes };
}

/** Hovers once so that the cuts are asked for, lets them arrive, and hovers again. */
async function hoverTwice(tool: Tool, p: Pointer): Promise<void> {
  tool.hover(p);
  await settle();
  tool.hover(p);
}

describe("the three tool modules", () => {
  it("are registered in the Ändern group, family cut, with their symbols; only trim has a button of its own; none draws; all repeat with the space bar", () => {
    expect(drawToolOf("trim")).toBe(trimModule);
    expect(drawToolOf("extend")).toBe(extendModule);
    expect(drawToolOf("break")).toBe(breakModule);
    expect(trimModule).toMatchObject({ id: "trim", glyph: "toolTrim", draws: false, order: 210, repeatable: true, toolbar: { group: "modify", button: true, family: "cut" } });
    expect(extendModule).toMatchObject({ id: "extend", glyph: "toolExtend", draws: false, order: 211, repeatable: true, toolbar: { group: "modify", family: "cut" } });
    expect(breakModule).toMatchObject({ id: "break", glyph: "toolBreak", draws: false, order: 212, repeatable: true, toolbar: { group: "modify", family: "cut" } });
    expect(extendModule.toolbar.button).toBeUndefined();
    expect(breakModule.toolbar.button).toBeUndefined();
    for (const id of ["trim", "extend", "break"] as const) {
      expect(isRepeatableTool(id)).toBe(true);
      // Only trim has a key (T, Konzept E147).
      expect(PRESETS.standard[`sketch:${id}`]).toBe(id === "trim" ? "T" : undefined);
    }
  });
});

describe("trim", () => {
  it("asks the engine once for the state of the sketch, not for every move of the pointer", async () => {
    const { editor, ctx } = setup();
    const tool = new TrimTool(ctx);
    for (let i = 0; i < 6; i += 1) tool.hover(pointer(12 + i, 0, onLine("l1", 12 + i, 0)));
    await settle();
    for (let i = 0; i < 6; i += 1) tool.hover(pointer(12 + i, 0, onLine("l1", 12 + i, 0)));
    expect(editor.asked).toEqual([{ op: "cuts" }]);
  });

  it("shows the piece that goes under the pointer: from the cut to the end of the line, and from the start to the cut on the other side", async () => {
    const { ctx } = setup();
    const tool = new TrimTool(ctx);
    expect(tool.prompt()).toBe("trimPick");
    expect(tool.preview()).toBeNull();
    await hoverTwice(tool, pointer(15, 0, onLine("l1", 15, 0)));
    expect(tool.preview()!.removing!.lines).toEqual([{ a: [10, 0], b: [20, 0] }]);
    expect(tool.prompt()).toBe("trimPick");
    tool.hover(pointer(4, 0, onLine("l1", 4, 0)));
    expect(tool.preview()!.removing!.lines).toEqual([{ a: [0, 0], b: [10, 0] }]);
    // The curve itself is not lit as a whole: only the piece that goes is shown.
    expect(tool.highlight()).toEqual([]);
  });

  it("shows a half of a circle as an arc and a spline-free curve nothing else", async () => {
    const { editor, ctx } = setup();
    editor.answer = { ok: true, value: [{ curve: "c1", cuts: [cross(0, 60, 0, "l1"), cross(Math.PI, 40, 0, "l1")] }] };
    const tool = new TrimTool(ctx);
    await hoverTwice(tool, pointer(50, 10, onCircle("c1", 50, 10)));
    const arc = tool.preview()!.removing!.arcs!;
    expect(arc).toHaveLength(1);
    expect(arc[0]).toMatchObject({ c: [50, 0], r: 10 });
    expect(arc[0]!.start).toBeCloseTo(0, 9);
    expect(arc[0]!.end).toBeCloseTo(Math.PI, 9);
  });

  it("a curve that nothing cuts: the hint says there is nothing to trim, and nothing is shown", async () => {
    const { ctx } = setup();
    const tool = new TrimTool(ctx);
    await hoverTwice(tool, pointer(10, 30, onLine("l3", 10, 30)));
    expect(tool.prompt()).toBe("trimNothing");
    expect(tool.preview()).toBeNull();
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    expect(tool.prompt()).toBe("trimPick");
  });

  it("says why a click would be refused before the click: text, projected geometry, a copy of a pattern, a conic with a formula", async () => {
    const { editor, ctx } = setup();
    editor.view.projected = PROJECTED as never;
    editor.view.texts.push({ id: "t1" } as never);
    editor.view.patterns.push({ id: "m1", kind: "rectangular", sources: ["l1"], instances: [{ index: [1], copies: ["l2"] }] } as never);
    editor.view.conics.push({ id: "o1", start: "p5", apex: "p6", end: "p5", rho: { value: 0.4, expression: "d1" } } as never);
    const tool = new TrimTool(ctx);
    tool.hover(pointer(5, 5, { kind: "text", id: "t1", u: 5, v: 5 }));
    expect(tool.prompt()).toBe("cutRefusedText");
    tool.hover(pointer(10, 5, onLine("l2", 10, 5)));
    expect(tool.prompt()).toBe("cutRefusedCopy");
    expect(tool.preview()).toBeNull();
    tool.hover(pointer(15, 30, { kind: "conic", id: "o1", u: 15, v: 30 }));
    expect(tool.prompt()).toBe("cutRefusedConic");
    tool.hover(pointer(15, 5, onLine("@edge:1", 15, 5)));
    expect(tool.prompt()).toBe("cutRefusedProjected");
    tool.hover(pointer(100, 100));
    expect(tool.prompt()).toBe("trimPick");
  });

  it("a click hands the pieces that stay to the modification, as ONE edit, and the tool stays active", async () => {
    const { editor, ctx, done, runs, outcomes } = setup();
    const tool = new TrimTool(ctx);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(editor.modifies).toEqual([{ id: "trim", input: { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5, boundary: "l2" } }] } }]);
    expect(runs).toEqual(["trim"]);
    expect(outcomes).toEqual([{ ok: true }]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("trimPick");
    // The sketch has a new state: its cuts are asked for again, once.
    await settle();
    expect(editor.asked).toHaveLength(2);
  });

  it("tells what the rules took away after the click (the tool stays, no done), and nothing when nothing was", async () => {
    const { editor, ctx, notify, done } = setup();
    const dropped = [{ id: "d1", what: "dimension" as const, kind: "distance" as const, name: "d1" }];
    editor.modifyOutcome = { ok: true, notes: [{ kind: "dropped", items: dropped }] };
    const tool = new TrimTool(ctx);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(notify.mock.calls).toEqual([[{ id: "lines", lines: [{ kind: "dropped", items: dropped }] }]]);
    expect(done).not.toHaveBeenCalled();
    editor.modifyOutcome = { ok: true };
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(notify).toHaveBeenCalledOnce();
  });

  it("a click on the middle piece keeps the two pieces on either side", async () => {
    const { editor, ctx } = setup();
    editor.answer = { ok: true, value: [{ curve: "l1", cuts: [cross(0.25, 5, 0, "l2"), cross(0.5, 10, 0, "l3")] }] };
    const tool = new TrimTool(ctx);
    await tool.down(pointer(7, 0, onLine("l1", 7, 0)));
    expect(editor.modifies[0]!.input.pieces).toEqual([
      { from: { at: "start" }, to: { at: "cut", t: 0.25, boundary: "l2" } },
      { from: { at: "cut", t: 0.5, boundary: "l3" }, to: { at: "end" } },
    ]);
  });

  it("a click where nothing cuts is refused with trimNoCut and nothing is changed", async () => {
    const { editor, ctx, outcomes, runs } = setup();
    const tool = new TrimTool(ctx);
    await tool.down(pointer(10, 30, onLine("l3", 10, 30)));
    expect(editor.modifies).toEqual([]);
    expect(runs).toEqual(["trim"]);
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid", code: "trimNoCut" });
  });

  it("a click on a text, on a copy of a pattern or on projected geometry is refused with its code", async () => {
    const { editor, ctx, outcomes } = setup();
    editor.view.projected = PROJECTED as never;
    editor.view.texts.push({ id: "t1" } as never);
    editor.view.patterns.push({ id: "m1", kind: "rectangular", sources: ["l1"], instances: [{ index: [1], copies: ["l2"] }] } as never);
    const tool = new TrimTool(ctx);
    await tool.down(pointer(5, 5, { kind: "text", id: "t1", u: 5, v: 5 }));
    await tool.down(pointer(10, 5, onLine("l2", 10, 5)));
    await tool.down(pointer(15, 5, onLine("@edge:1", 15, 5)));
    expect(outcomes.map((o) => (o.ok ? "ok" : o.reason === "invalid" ? o.code : o.reason))).toEqual(["modifyText", "modifyPatternCopy", "modifyProjected"]);
    expect(editor.modifies).toEqual([]);
  });

  it("a limit the engine refused at is a refusal of its own: the hint says so while the pointer is over a curve, and the click names the numbers", async () => {
    const { editor, ctx, outcomes } = setup();
    const limit = { what: "curveCuts" as const, actual: 20001, allowed: 20000 };
    editor.answer = { ok: false, reason: "limit", limit, error: new Error("Too many cuts.") };
    const tool = new TrimTool(ctx);
    // The first hover asks the engine; the answer arrives and the same pointer position now shows why nothing can be shown, without a move.
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    expect(tool.prompt()).toBe("trimPick");
    await settle();
    expect(tool.prompt()).toBe("cutRefusedLimit");
    expect(tool.preview()).toBeNull();
    // Not a failure of the engine: no crash text, nothing asked again.
    expect(editor.asked).toHaveLength(1);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid", code: "curveCutsLimit", params: { found: 20001, allowed: 20000 } });
    expect(editor.modifies).toEqual([]);
  });

  it("a problem of the sketch from the engine, and a limit other than the cuts, are refused with their own code instead of the engine's English text", async () => {
    for (const answer of [
      { ok: false, reason: "problem", problem: { code: "kernel_failed", message: "The engine could not." } },
      { ok: false, reason: "limit", limit: { what: "sketchGeometry", actual: 9, allowed: 8 }, error: new Error("Too large.") },
    ] as CurveOpsOutcome<CurveCuts[]>[]) {
      const { editor, ctx, outcomes } = setup();
      editor.answer = answer;
      const tool = new TrimTool(ctx);
      await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
      expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid", code: "curveOpsFailed" });
      tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
      expect(tool.prompt()).toBe("cutRefusedFailed");
    }
  });

  it("a failure of the engine itself stays an engine failure", async () => {
    const { editor, ctx, outcomes } = setup();
    editor.answer = { ok: false, reason: "engine", error: new Error("The engine stopped.") };
    const tool = new TrimTool(ctx);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "engine", error: { message: "The engine stopped." } });
  });

  it("a click on empty space does nothing", async () => {
    const { editor, ctx, runs } = setup();
    const tool = new TrimTool(ctx);
    await tool.down(pointer(100, 100));
    expect(runs).toEqual([]);
    expect(editor.modifies).toEqual([]);
  });

  it("a click next to a corner reaches the curve that ends there when the pick found the point", async () => {
    const { editor, ctx } = setup();
    const tool = new TrimTool(ctx);
    // 1.5 px from l1's end point p2 = (20, 0): the layer would hand over the point.
    await tool.down(pointer(19.8, 0.05, { kind: "point", id: "p2" }));
    expect(editor.modifies[0]).toMatchObject({ id: "trim", input: { curve: "l1" } });
  });

  it("a refusal of the modification is shown through the tool's one path and leaves the tool as it was", async () => {
    const { editor, ctx, outcomes, done } = setup();
    editor.modifyOutcome = { ok: false, reason: "invalid", message: "formulas", binding: { kind: "inUse", what: { kind: "dimension", name: "d1" }, users: [] } as never };
    const tool = new TrimTool(ctx);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid" });
    expect(done).not.toHaveBeenCalled();
    editor.modifyOutcome = { ok: true };
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes[1]).toEqual({ ok: true });
  });

  it("an engine that cannot say where the curves cut: the click is refused with the failure, nothing is changed, and the next click asks again", async () => {
    const { editor, ctx, outcomes } = setup();
    editor.answer = { ok: false, reason: "engine", error: new Error("engine gone") };
    const tool = new TrimTool(ctx);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "engine" });
    expect(editor.modifies).toEqual([]);
    editor.answer = { ok: false, reason: "problem", problem: { code: "kernel_failed", message: "the sketch cannot be read" } as never };
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes[1]).toMatchObject({ ok: false, reason: "invalid" });
    expect(editor.asked).toHaveLength(2);
  });

  it("asks the engine again after the sketch changed (a new state), not before", async () => {
    const { editor, ctx } = setup();
    const tool = new TrimTool(ctx);
    await hoverTwice(tool, pointer(15, 0, onLine("l1", 15, 0)));
    expect(editor.asked).toHaveLength(1);
    // An edit makes a new view object.
    editor.view = { ...editor.view };
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    await settle();
    expect(editor.asked).toHaveLength(2);
  });

  it("after an undo or redo the resting pointer shows the cuts of the NEW state, never the piece of the old one", async () => {
    const { editor, ctx } = setup();
    const tool = new TrimTool(ctx);
    const p = pointer(15, 0, onLine("l1", 15, 0));
    await hoverTwice(tool, p);
    expect(tool.preview()!.removing!.lines).toEqual([{ a: [10, 0], b: [20, 0] }]);
    // Undo: the sketch is in a state where l2 is gone, so nothing cuts l1 any more (a new view object, and no call of hover).
    editor.answer = { ok: true, value: [{ curve: "l1", cuts: [], extensions: [] }] };
    editor.view = { ...editor.view };
    // The answer for the new state has not arrived: the old piece is not shown, the prompt is the plain one.
    expect(tool.preview()).toBeNull();
    expect(tool.prompt()).toBe("trimPick");
    await settle();
    expect(editor.asked).toHaveLength(2);
    // The answer arrived: the pointer at rest now has nothing to cut there.
    expect(tool.preview()).toBeNull();
    expect(tool.prompt()).toBe("trimNothing");
    // Redo: the cut is back, and the piece shows again without the pointer moving.
    editor.answer = { ok: true, value: [{ curve: "l1", cuts: [cross(0.5, 10, 0, "l2")], extensions: [] }] };
    editor.view = { ...editor.view };
    expect(tool.preview()).toBeNull();
    await settle();
    expect(tool.preview()!.removing!.lines).toEqual([{ a: [10, 0], b: [20, 0] }]);
  });

  it("an undo resets the tool while the pointer rests: the hint of the new state is the \"nothing to cut\" one, without a pointer move", async () => {
    const { editor, ctx } = setup();
    const tool = new TrimTool(ctx);
    const p = pointer(15, 0, onLine("l1", 15, 0));
    await hoverTwice(tool, p);
    expect(tool.prompt()).toBe("trimPick");
    // The session resets the tool right after the undo; the new state of the sketch arrives a moment later.
    tool.reset();
    expect(tool.preview()).toBeNull();
    expect(tool.prompt()).toBe("trimPick");
    editor.answer = { ok: true, value: [{ curve: "l1", cuts: [], extensions: [] }] };
    editor.view = { ...editor.view };
    expect(tool.prompt()).toBe("trimPick"); // the cuts of the new state are on their way: nothing is claimed yet
    await settle();
    expect(tool.prompt()).toBe("trimNothing");
    expect(tool.preview()).toBeNull();
    // A redo goes the same way, and the piece is back without a move.
    tool.reset();
    editor.answer = { ok: true, value: [{ curve: "l1", cuts: [cross(0.5, 10, 0, "l2")], extensions: [] }] };
    editor.view = { ...editor.view };
    expect(tool.prompt()).toBe("trimPick"); // the session publishes when the new state arrives, which reads the prompt
    await settle();
    expect(tool.preview()!.removing!.lines).toEqual([{ a: [10, 0], b: [20, 0] }]);
  });

  it("a reset with no pointer position known shows nothing and asks nothing", () => {
    const { editor, ctx } = setup();
    const tool = new TrimTool(ctx);
    tool.reset();
    editor.view = { ...editor.view };
    expect(tool.prompt()).toBe("trimPick");
    expect(tool.preview()).toBeNull();
    expect(editor.asked).toEqual([]);
  });

  it("reset (Esc, right mouse button, undo) takes the preview away and never leaves the tool", async () => {
    const { ctx, done } = setup();
    const tool = new TrimTool(ctx);
    await hoverTwice(tool, pointer(15, 0, onLine("l1", 15, 0)));
    expect(tool.preview()).not.toBeNull();
    tool.reset();
    expect(tool.preview()).toBeNull();
    expect(tool.inProgress()).toBe(false);
    expect(done).not.toHaveBeenCalled();
  });

  it("works nothing out while the view shows a preview (typed value, drag)", async () => {
    const { editor, ctx } = setup();
    editor.view = { ...editor.view, preview: true };
    const tool = new TrimTool(ctx);
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    await settle();
    expect(editor.asked).toEqual([]);
    expect(tool.preview()).toBeNull();
  });
});

describe("extend", () => {
  /** l1 ends at (20, 0); its extension beyond the end meets l4 at (30, 0); beyond the start it meets nothing. */
  function withHit() {
    const s = setup();
    s.editor.seed({ points: [["p7", 30, -10], ["p8", 30, 10]], lines: [["l4", "p7", "p8"]] });
    s.editor.answer = {
      ok: true,
      value: [
        { curve: "l1", cuts: [cross(0.5, 10, 0, "l2")], extensions: [{ end: "end", t: 1.5, x: 30, y: 0, with: "l4" }] },
        { curve: "l2", cuts: [], extensions: [] },
        { curve: "c1", cuts: [], extensions: [] },
      ],
    };
    return s;
  }

  it("shows the stretch that is added at the nearer end, with a mark where it meets the other curve", async () => {
    const { ctx } = withHit();
    const tool = new ExtendTool(ctx);
    expect(tool.prompt()).toBe("extendPick");
    await hoverTwice(tool, pointer(18, 0, onLine("l1", 18, 0)));
    expect(tool.preview()).toEqual({ lines: [{ a: [20, 0], b: [30, 0] }], points: [[30, 0]] });
    expect(tool.prompt()).toBe("extendPick");
  });

  it("an end whose extension meets nothing, and a curve without ends, say so", async () => {
    const { ctx } = withHit();
    const tool = new ExtendTool(ctx);
    await hoverTwice(tool, pointer(2, 0, onLine("l1", 2, 0)));
    expect(tool.prompt()).toBe("extendNothing");
    expect(tool.preview()).toBeNull();
    tool.hover(pointer(60, 0, onCircle("c1", 60, 0)));
    expect(tool.prompt()).toBe("extendNothing");
  });

  it("a click lengthens the nearer end: the piece from the other end to the hit, held on the curve it meets", async () => {
    const { editor, ctx, done, runs } = withHit();
    const tool = new ExtendTool(ctx);
    await tool.down(pointer(18, 0, onLine("l1", 18, 0)));
    expect(editor.modifies).toEqual([{ id: "extend", input: { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 1.5, boundary: "l4" } }] } }]);
    expect(runs).toEqual(["extend"]);
    expect(done).not.toHaveBeenCalled();
  });

  it("a click on an end that meets nothing is refused with extendNoHit", async () => {
    const { editor, ctx, outcomes } = withHit();
    const tool = new ExtendTool(ctx);
    await tool.down(pointer(2, 0, onLine("l1", 2, 0)));
    expect(editor.modifies).toEqual([]);
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid", code: "extendNoHit" });
  });
});

describe("break", () => {
  it("shows the piece between the cuts with marks at its ends, and says when nothing cuts", async () => {
    const { ctx } = setup();
    const tool = new BreakTool(ctx);
    expect(tool.prompt()).toBe("breakPick");
    await hoverTwice(tool, pointer(15, 0, onLine("l1", 15, 0)));
    expect(tool.preview()).toEqual({ lines: [{ a: [10, 0], b: [20, 0] }], points: [[10, 0], [20, 0]] });
    tool.hover(pointer(10, 30, onLine("l3", 10, 30)));
    expect(tool.prompt()).toBe("breakNothing");
    expect(tool.preview()).toBeNull();
  });

  it("a click divides the curve into its pieces, the first keeps the id", async () => {
    const { editor, ctx, runs } = setup();
    const tool = new BreakTool(ctx);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(editor.modifies).toEqual([
      {
        id: "break",
        input: {
          curve: "l1",
          keep: 0,
          pieces: [
            { from: { at: "start" }, to: { at: "cut", t: 0.5, boundary: "l2" } },
            { from: { at: "cut", t: 0.5, boundary: "l2" }, to: { at: "end" } },
          ],
        },
      },
    ]);
    expect(runs).toEqual(["break"]);
  });

  it("a click where nothing cuts is refused with breakNoCut", async () => {
    const { editor, ctx, outcomes } = setup();
    const tool = new BreakTool(ctx);
    await tool.down(pointer(10, 30, onLine("l3", 10, 30)));
    expect(editor.modifies).toEqual([]);
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid", code: "breakNoCut" });
  });
});
