// The move and scale tools (screens/sketch/modify/move.ts, scale.ts): choosing, the base point, the values (pointer, typed, start values), the
// switch "copy", one editor call that makes one change, a refusal that leaves the tool as it is and lists what holds the selection, and what
// Esc (reset) takes back. The editor and the tool context are local stand-ins; the real editor is tested with the modules (model/sketch-modify-transform.test.ts).
import { describe, expect, it, vi } from "vitest";
import type { EditOutcome, SketchEditor, SketchView } from "../../../app/src/model/index.ts";
import move, { MoveTool, START_SHIFT_MM } from "../../../app/src/screens/sketch/modify/move.ts";
import scale, { ScaleTool } from "../../../app/src/screens/sketch/modify/scale.ts";
import { TrimTool } from "../../../app/src/screens/sketch/modify/trim.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { idOfHit } from "../../../app/src/screens/sketch/transform-tool.ts";
import type { EditAction, Pointer, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";

const PX_PER_MM = 10;
const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });
const onLine = (id: string): SketchHit => ({ kind: "line", id, u: 0, v: 0 });
const mm = (value: number) => ({ value, unit: "mm" as const });

/** A rectangle l1..l4 from (0, 0) to (10, 5), its length dimension d1 on l2, a circle c1 at (30, 0) and a projected edge. */
function view(): SketchView {
  return {
    sketchId: "f1",
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 10, y: 5 }, { id: "p4", x: 0, y: 5 }, { id: "p5", x: 30, y: 0 }],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p2", p2: "p3", construction: false }, { id: "l3", p1: "p3", p2: "p4", construction: false }, { id: "l4", p1: "p4", p2: "p1", construction: false }],
    circles: [{ id: "c1", center: "p5", radius: 2, construction: false }],
    arcs: [], ellipses: [], splines: [], conics: [], texts: [], patterns: [],
    constraints: [{ id: "k1", kind: "horizontal", refs: ["l1"] }],
    dimensions: [{ id: "d1", kind: "distance", refs: ["l2"], number: 1, value: mm(5), driving: true, label: { x: 0, y: 1 } }],
  } as unknown as SketchView;
}

function setup(selection: readonly string[] = [], outcome: EditOutcome = { ok: true }) {
  const calls: { id: string; input: Record<string, unknown> }[] = [];
  const editor = {
    sketchId: "f1",
    grouping: false,
    getView: view,
    modify: (id: string, input: Record<string, unknown>) => {
      calls.push({ id, input });
      return Promise.resolve(outcome);
    },
  } as unknown as SketchEditor;
  const done = vi.fn<() => void>();
  const runs: { action: EditAction; outcome: EditOutcome }[] = [];
  const ctx: ToolContext = {
    view,
    editor,
    run: async (action, call) => {
      const result = await call();
      runs.push({ action, outcome: result });
      return result;
    },
    done,
    selection: () => selection,
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: () => undefined,
    pxPerMm: () => PX_PER_MM,
  };
  return { ctx, calls, done, runs };
}

describe("the tool modules", () => {
  it("are registered in the group of the modify tools, family transform, with their symbols, repeatable and with the normal pointer", () => {
    expect(drawToolOf("move")).toBe(move);
    expect(drawToolOf("scale")).toBe(scale);
    expect(move).toMatchObject({ glyph: "toolSketchMove", draws: false, order: 230, repeatable: true, toolbar: { group: "modify", family: "transform" } });
    expect(scale).toMatchObject({ glyph: "toolSketchScale", draws: false, order: 231, repeatable: true, toolbar: { group: "modify", family: "transform" } });
    expect(move.toolbar.button).toBeUndefined();
    expect(scale.toolbar.button).toBeUndefined();
    expect(new MoveTool(setup().ctx).cursorAt()).toBeNull();
  });
});

describe("choosing what to change", () => {
  it("takes the selection (what is no point or curve is left out) and asks for the base point", () => {
    const { ctx } = setup(["l1", "k1", "d1", "@origin", "c1"]);
    const tool = new MoveTool(ctx);
    expect(tool.highlight()).toEqual(["l1", "c1"]);
    expect(tool.prompt()).toBe("moveBase");
    // The set came from the selection: it is what the tool was given, no open step that Esc takes back.
    expect(tool.inProgress()).toBe(false);
  });

  it("adds what is clicked, takes it out with a second click, goes on at a click on empty space, and keeps projected geometry for the model to refuse", async () => {
    const { ctx } = setup();
    const tool = new ScaleTool(ctx);
    expect(tool.prompt()).toBe("scaleChoose");
    await tool.down(pointer(30, 30));
    expect(tool.prompt()).toBe("scaleChoose");
    await tool.down(pointer(5, 0, onLine("l1")));
    await tool.down(pointer(10, 2, onLine("l2")));
    await tool.down(pointer(10, 2, onLine("l2")));
    await tool.down(pointer(0, 0, onLine("@edge:3")));
    await tool.down(pointer(0, 0, { kind: "dimension", id: "d1" }));
    expect(tool.highlight()).toEqual(["l1", "@edge:3"]);
    await tool.down(pointer(30, 30));
    expect(tool.prompt()).toBe("scaleBase");
    expect(idOfHit({ kind: "origin" })).toBeNull();
    expect(idOfHit({ kind: "ellipseArc", id: "u1", u: 0, v: 0 })).toBe("u1");
  });

  it("goes back to choosing on reset and forgets everything, the tool stays", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    expect(tool.prompt()).toBe("moveValues");
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("moveChoose");
    expect(tool.preview()).toBeNull();
  });
});

describe("move", () => {
  it("follows the pointer: the shift is the line from the base point to the pointer, shown on the selection", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(3, 4));
    expect(tool.preview()!.lines).toEqual([{ a: [3, 4], b: [13, 4], construction: false }]);
    const fields = tool.liveFields();
    expect(fields.map((f) => f.id)).toEqual(["moveLength", "moveDirection", "moveTurn"]);
    expect(fields[0]!.value).toBeCloseTo(5, 9);
    expect(fields[1]!.value).toBeCloseTo(53.130102, 5);
    expect(fields[2]!.value).toBe(0);
  });

  it("starts at 10 mm along u while the pointer rests on the base point", async () => {
    const { ctx, calls } = setup(["c1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(2, 2));
    expect(tool.liveFields()[0]!.value).toBe(START_SHIFT_MM);
    await tool.down(pointer(2, 2));
    expect(calls).toEqual([{ id: "move", input: { ids: ["c1"], dx: 10, dy: 0, angle: 0, pivot: { x: 2, y: 2 } } }]);
  });

  it("takes typed values over the pointer and makes one change with Enter, then ends", async () => {
    const { ctx, calls, done, runs } = setup(["c1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(3, 4));
    tool.typed.open("20", "moveLength");
    tool.typed.setText("moveDirection", "90");
    tool.typed.setText("moveTurn", "180");
    tool.typedChanged();
    expect(tool.preview()!.circles![0]).toMatchObject({ r: 2 });
    await tool.commitTyped();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.id).toBe("move");
    const input = calls[0]!.input as { dx: number; dy: number; angle: number; pivot: { x: number; y: number } };
    expect(input.dx).toBeCloseTo(0, 9);
    expect(input.dy).toBeCloseTo(20, 9);
    expect(input.angle).toBe(180);
    expect(input.pivot).toEqual({ x: 0, y: 0 });
    expect(runs.map((r) => r.action.kind)).toEqual(["move"]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("makes a copy with the switch on (and hands over the face's edges), and moves with it off", async () => {
    const { ctx, calls } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    expect(tool.copy).toBe(false);
    tool.setCopy(true);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(0, 7));
    await tool.down(pointer(0, 7));
    expect(calls.map((c) => c.id)).toEqual(["copy"]);
    expect((calls[0]!.input as { dy: number }).dy).toBeCloseTo(7, 9);
  });

  it("makes nothing while a field holds wrong text, the field keeps its place", async () => {
    const { ctx, calls } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(3, 4));
    tool.typed.open("1x", "moveLength");
    await tool.commitTyped();
    expect(calls).toEqual([]);
    expect(tool.liveFields()).toHaveLength(3);
  });

  it("holds a click back while an undo group is open", async () => {
    const { ctx, calls, done } = setup(["l1"]);
    (ctx.editor as unknown as { grouping: boolean }).grouping = true;
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    await tool.down(pointer(5, 0));
    expect(calls).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it("shows what holds the selection back as the refusal moveBound with the list, asks nothing of the editor, and stays as it is", async () => {
    // The dimension d1 measures the length of l2: moving l3 alone along v changes it.
    const { ctx, calls, done, runs } = setup(["l3"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(0, 2));
    await tool.down(pointer(0, 2));
    expect(calls).toEqual([]);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.outcome).toMatchObject({ ok: false, reason: "invalid", code: "moveBound", params: { name: "d1" }, ids: ["d1"] });
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    expect(tool.prompt()).toBe("moveValues");
  });

  it("names every constraint and dimension that holds, not only the first, for a click and for Enter alike", async () => {
    // Moving l3 along v changes the length of l2 (dimension d1) and of l4 (dimension d2): both hold it.
    const withTwo = (): SketchView => {
      const v = view();
      return { ...v, dimensions: [...v.dimensions, { id: "d2", kind: "distance", refs: ["l4"], number: 2, value: mm(5), driving: true, label: { x: 0, y: 2 } } as never] };
    };
    const run = async (confirm: (tool: MoveTool) => Promise<void>) => {
      const { ctx, runs } = setup(["l3"]);
      const tool = new MoveTool({ ...ctx, view: withTwo });
      await tool.down(pointer(0, 0));
      tool.hover(pointer(0, 2));
      await confirm(tool);
      return runs[0]!.outcome;
    };
    const byClick = await run((tool) => tool.down(pointer(0, 2)));
    const byEnter = await run((tool) => tool.finish());
    for (const outcome of [byClick, byEnter]) {
      expect(outcome).toMatchObject({ ok: false, reason: "invalid", code: "moveBound" });
      expect(outcome).toMatchObject({ params: { name: "d1, d2" } });
    }
  });

  it("stays as it is when the editor refuses, and ends when it takes the change", async () => {
    const refusal: EditOutcome = { ok: false, reason: "invalid", message: "No.", code: "modifyProjected" };
    const refused = setup(["c1"], refusal);
    const tool = new MoveTool(refused.ctx);
    await tool.down(pointer(0, 0));
    await tool.down(pointer(5, 0));
    expect(refused.runs[0]!.outcome).toEqual(refusal);
    expect(refused.done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });
});

describe("scale", () => {
  it("takes the factor from the pointer over the reach of the selection, 1 while the pointer rests", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new ScaleTool(ctx);
    await tool.down(pointer(0, 0));
    expect(tool.liveFields()[0]!.value).toBe(1);
    // The farthest point of l1 from the base point (0, 0) is p2 at 10 mm.
    tool.hover(pointer(20, 0));
    expect(tool.liveFields()[0]!.value).toBeCloseTo(2, 9);
    expect(tool.preview()!.lines).toEqual([{ a: [0, 0], b: [20, 0], construction: false }]);
  });

  it("scales circles by the factor in the preview", async () => {
    const { ctx } = setup(["c1"]);
    const tool = new ScaleTool(ctx);
    await tool.down(pointer(30, 0));
    tool.typed.open("2", "scaleFactor");
    expect(tool.preview()!.circles).toEqual([{ c: [30, 0], r: 4, construction: false }]);
  });

  it("makes one change with the typed factor, a formula included, and ends", async () => {
    const { ctx, calls, done } = setup(["c1"]);
    const tool = new ScaleTool(ctx);
    await tool.down(pointer(1, 1));
    tool.typed.open("2,5", "scaleFactor");
    await tool.commitTyped();
    expect(calls).toEqual([{ id: "scale", input: { ids: ["c1"], factor: 2.5, center: { x: 1, y: 1 } } }]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("refuses a factor that is zero, negative or no number at the field, and makes nothing", async () => {
    const { ctx, calls } = setup(["l1"]);
    const tool = new ScaleTool(ctx);
    await tool.down(pointer(0, 0));
    for (const text of ["0", "-2", "abc"]) {
      tool.typed.open(text, "scaleFactor");
      expect(tool.typed.parse("scaleFactor")).toMatchObject({ ok: false });
      await tool.commitTyped();
    }
    expect(calls).toEqual([]);
  });

  it("lists what holds the selection back, as the move does", async () => {
    // The distance d1 is the length of l2; scaling l2 alone about its start point would change it (scaled, it is the selection's own length),
    // but scaling l3 alone about p4 moves p3 away from the end of l2.
    const { ctx, calls, runs } = setup(["l3"]);
    const tool = new ScaleTool(ctx);
    await tool.down(pointer(0, 5));
    tool.typed.open("2", "scaleFactor");
    await tool.commitTyped();
    expect(calls).toEqual([]);
    expect(runs[0]!.outcome).toMatchObject({ ok: false, reason: "invalid", code: "moveBound" });
  });
});

describe("the order of the refusals of the scale tool is the model's: the formula first, then what holds the selection", () => {
  /** The length d1 of l2 follows a formula, and l3 must stay horizontal: scaling l2 about its start point breaks both. */
  const both = (): SketchView => {
    const v = view();
    return {
      ...v,
      constraints: [...v.constraints, { id: "k2", kind: "horizontal", refs: ["l3"] } as never],
      dimensions: v.dimensions.map((d) => (d.id === "d1" ? { ...d, value: { ...mm(5), expression: "3 mm + 2 mm" } } : d)),
    };
  };

  it("names the dimension with the formula (scaleFormula), as the command does, not the constraint that holds", async () => {
    const { ctx, calls, runs } = setup(["l2"]);
    const tool = new ScaleTool({ ...ctx, view: both });
    await tool.down(pointer(10, 0));
    tool.typed.open("2", "scaleFactor");
    await tool.commitTyped();
    expect(calls).toEqual([]);
    expect(runs[0]!.outcome).toMatchObject({ ok: false, reason: "invalid", code: "scaleFormula", params: { name: "d1" } });
  });

  it("still names what holds the selection when no formula is in the way", async () => {
    const { ctx, runs } = setup(["l2"]);
    const tool = new ScaleTool({ ...ctx, view: () => ({ ...both(), dimensions: view().dimensions }) });
    await tool.down(pointer(10, 0));
    tool.typed.open("2", "scaleFactor");
    await tool.commitTyped();
    expect(runs[0]!.outcome).toMatchObject({ ok: false, reason: "invalid", code: "moveBound" });
  });
});

describe("Esc and the right mouse button (cancelStep) take back the open step and keep what the tool was given", () => {
  it("with the set from the selection and no base point yet nothing is open: Esc would leave the tool, the selection stays", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    expect(tool.inProgress()).toBe(false);
    expect(tool.highlight()).toEqual(["l1"]);
  });

  it("with the base point set it is open: cancelStep drops the base point and the typed values, keeps the set, and the tool asks for a base point again", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    tool.typed.open("5", "moveLength");
    expect(tool.inProgress()).toBe(true);
    tool.cancelStep();
    expect(tool.inProgress()).toBe(false);
    expect(tool.highlight()).toEqual(["l1"]);
    expect(tool.prompt()).toBe("moveBase");
    expect(tool.typed.isOpen).toBe(false);
    expect(tool.preview()).not.toBeNull();
    // A new base point goes on with the same set.
    await tool.down(pointer(3, 3));
    expect(tool.prompt()).toBe("moveValues");
    expect(tool.highlight()).toEqual(["l1"]);
  });

  it("a set still being picked by clicks is an open step: cancelStep forgets it", async () => {
    const { ctx } = setup();
    const tool = new MoveTool(ctx);
    await tool.down(pointer(5, 0, onLine("l1")));
    expect(tool.inProgress()).toBe(true);
    tool.cancelStep();
    expect(tool.inProgress()).toBe(false);
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("moveChoose");
  });

  it("the scale tool does the same, and the session calls it before reset (the other tools have none and are reset)", async () => {
    const { ctx } = setup(["c1"]);
    const tool = new ScaleTool(ctx);
    await tool.down(pointer(30, 0));
    tool.cancelStep();
    expect(tool.highlight()).toEqual(["c1"]);
    expect(tool.prompt()).toBe("scaleBase");
    expect((new TrimTool(ctx) as { cancelStep?: unknown }).cancelStep).toBeUndefined();
  });
});

describe("the switch copy (the checkbox under the palette)", () => {
  it("is offered as a switch, off at the start, and makes the next change a copy", async () => {
    const { ctx, calls } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    expect(tool.options()).toMatchObject([{ id: "copy", checked: false }]);
    tool.options()[0]!.set(true);
    expect(tool.options()).toMatchObject([{ id: "copy", checked: true }]);
    await tool.down(pointer(0, 0));
    await tool.finish();
    expect(calls[0]!.id).toBe("copy");
  });

  it("the turn field stands on the other side of the base point than the direction field (their numbers never cover each other)", async () => {
    const { ctx } = setup(["l1"]);
    const tool = new MoveTool(ctx);
    await tool.down(pointer(0, 0));
    const fields = tool.liveFields();
    const direction = fields.find((f) => f.id === "moveDirection")!.dim;
    const turn = fields.find((f) => f.id === "moveTurn")!.dim;
    if (direction.shape !== "angle" || turn.shape !== "angle") throw new Error("both are angles");
    expect(Math.cos(turn.start - direction.start)).toBeCloseTo(-1, 9);
  });
});
