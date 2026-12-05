// The offset tool (screens/sketch/modify/offset.ts): the chain lights up under the pointer, a click picks it, the pointer chooses the side, the distance
// is a field that starts at 10 mm, typing makes the preview follow and a distance that does not fit is said at the field; Enter or a click makes one
// modification; a chain with an ellipse asks the engine for its approximation first. Local stand-ins: the shared editor knows no modifications.
import { describe, expect, it, vi } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import type { CurveOpsOutcome, EditOutcome } from "../../../app/src/model/index.ts";
import offset, { OffsetTool, DEFAULT_OFFSET_MM } from "../../../app/src/screens/sketch/modify/offset.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { isRepeatableTool } from "../../../app/src/screens/sketch/tools.ts";
import type { Notice, Pointer, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

const pointer = (u: number, v: number, hit: SketchHit | null = null, shift = false): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift });
const onLine = (id: string, u: number, v: number): SketchHit => ({ kind: "line", id, u, v });

/** The shared fake editor with the two calls that the tool uses, recorded. */
class Editor extends FakeEditor {
  modifies: { id: string; input: Record<string, unknown> }[] = [];
  asked: unknown[] = [];
  modifyOutcome: EditOutcome = { ok: true };
  answer: CurveOpsOutcome<unknown> = { ok: false, reason: "engine", error: new Error("no answer prepared") };
  override modify = (id: string, input: unknown): Promise<EditOutcome> => {
    this.modifies.push({ id, input: input as Record<string, unknown> });
    return Promise.resolve(this.modifyOutcome);
  };
  override curveOps = ((op: unknown) => {
    this.asked.push(op);
    return Promise.resolve(this.answer);
  }) as never;
}

/** A 20 x 10 rectangle l1 (bottom), l2, l3, l4 and a circle about (50, 0) with radius 5; the circle's centre is the point m. */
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
  return { editor, ctx, done, notify, runs, outcomes, tool: new OffsetTool(ctx) };
}

const bottom = onLine("l1", 10, 0);

describe("the offset tool module", () => {
  it("is registered in the Ändern group with a button of its own, in the family offset, repeatable with the space bar", () => {
    expect(drawToolOf("offset")).toBe(offset);
    expect(offset).toMatchObject({ id: "offset", glyph: "toolOffset", draws: false, order: 220, repeatable: true, toolbar: { group: "modify", button: true, family: "offset" } });
    expect(isRepeatableTool("offset")).toBe(true);
  });
});

describe("hovering and picking", () => {
  it("lights up the whole chain under the pointer, only the curve with Shift, nothing over empty space", () => {
    const { tool } = setup();
    expect(tool.prompt()).toBe("offsetPick");
    tool.hover(pointer(10, 0, bottom));
    expect(tool.highlight()).toEqual(["l1", "l2", "l3", "l4"]);
    tool.hover(pointer(10, 0, bottom, true));
    expect(tool.highlight()).toEqual(["l1"]);
    tool.hover(pointer(30, 30));
    expect(tool.highlight()).toEqual([]);
  });

  it("a click on a curve picks it: the field starts at 10 mm and the tool is in progress", async () => {
    const { tool } = setup();
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(10, 0, bottom));
    expect(tool.inProgress()).toBe(true);
    expect(tool.prompt()).toBe("offsetDistance");
    const fields = tool.liveFields();
    expect(fields.map((f) => [f.id, f.value])).toEqual([["offsetDistance", DEFAULT_OFFSET_MM]]);
    expect(DEFAULT_OFFSET_MM).toBe(10);
    expect(tool.highlight()).toEqual(["l1", "l2", "l3", "l4"]);
  });

  it("a click on empty space picks nothing", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(30, 30));
    expect(tool.inProgress()).toBe(false);
    expect(editor.modifies).toEqual([]);
  });

  it("a click on a text or a copy of a pattern is refused with its reason, and nothing is picked", async () => {
    const { tool, editor, outcomes, runs } = setup();
    editor.view.texts.push({ id: "t1" } as never);
    await tool.down(pointer(5, 5, { kind: "text", id: "t1", u: 5, v: 5 }));
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "invalid", code: "modifyText" });
    expect(runs).toEqual(["offset"]);
    expect(tool.inProgress()).toBe(false);
  });
});

describe("the preview", () => {
  it("shows the copies on the side the pointer is, and follows the pointer across the curve", async () => {
    const { tool } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, -4));
    const outside = tool.preview()!.lines!;
    expect(outside).toHaveLength(4);
    expect(outside[0]).toMatchObject({ a: [-10, -10], b: [30, -10] });
    // Inside, the start distance of 10 mm does not fit the 10 mm tall rectangle: no copies, until the distance is smaller.
    tool.hover(pointer(10, 4));
    expect(tool.preview()).toBeNull();
    tool.typed.open("3", "offsetDistance");
    expect(tool.preview()!.lines![0]).toMatchObject({ a: [3, 3], b: [17, 3] });
  });

  it("follows the typed distance", async () => {
    const { tool } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, -4));
    tool.typed.open("4", "offsetDistance");
    tool.typedChanged();
    expect(tool.liveFields()[0]!.value).toBe(4);
    expect(tool.preview()!.lines![0]).toMatchObject({ a: [-4, -4], b: [24, -4] });
  });

  it("draws circles of a circle's copy", async () => {
    const { tool } = setup();
    await tool.down(pointer(55, 0, { kind: "circle", id: "c1", u: 55, v: 0 }));
    tool.hover(pointer(70, 0));
    expect(tool.preview()!.circles).toEqual([{ c: [50, 0], r: 15 }]);
  });

  it("says a distance that does not fit at the field and shows no copies", async () => {
    const { tool } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, 4)); // inside
    tool.typed.open("6", "offsetDistance");
    expect(tool.preview()).toBeNull();
    // The text reads fine; the geometry says why it cannot be used (the seam's field note, shown by the session at the field).
    expect(tool.typed.parse("offsetDistance")).toMatchObject({ ok: true });
    expect(tool.fieldNote("offsetDistance")).toEqual({ code: "offsetTooLarge" });
    expect(tool.fieldNote("other")).toBeNull();
    // The field keeps its place while the value is wrong.
    expect(tool.liveFields()).toHaveLength(1);
    tool.typed.setText("offsetDistance", "4");
    expect(tool.fieldNote("offsetDistance")).toBeNull();
    expect(tool.preview()).not.toBeNull();
  });

  it("has a note for the start distance too, before anything is typed", async () => {
    const { tool } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, 4)); // inside: 10 mm does not fit
    expect(tool.fieldNote("offsetDistance")).toEqual({ code: "offsetTooLarge" });
    tool.hover(pointer(10, -4));
    expect(tool.fieldNote("offsetDistance")).toBeNull();
  });

  it("a value of 0 or a text that is no length makes no copy and no edit", async () => {
    const { tool, editor, done } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, -4));
    for (const bad of ["0", "-3", "abc"]) {
      tool.typed.setText("offsetDistance", bad);
      expect(tool.typed.parse("offsetDistance")).toMatchObject({ ok: false });
      expect(tool.preview()?.lines ?? []).toHaveLength(4); // the field holds the message; the preview stays at the start value
      await tool.commitTyped();
    }
    expect(editor.modifies).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });
});

describe("making the offset", () => {
  it("Enter without typing makes it with 10 mm, as one modification, and ends the tool", async () => {
    const { tool, editor, done, runs } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, -4));
    await tool.finish();
    expect(editor.modifies).toEqual([{ id: "offset", input: { curve: "l1", chain: true, distance: { value: 10, unit: "mm" }, toward: { x: 10, y: -4 } } }]);
    expect(runs).toEqual(["offset"]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("a second click makes it too, at the side of that click", async () => {
    const { tool, editor, done } = setup();
    await tool.down(pointer(10, 0, bottom));
    await tool.down(pointer(10, -6));
    expect(editor.modifies).toHaveLength(1);
    expect(editor.modifies[0]!.input).toMatchObject({ toward: { x: 10, y: -6 }, distance: { value: 10 } });
    expect(done).toHaveBeenCalledOnce();
  });

  it("Enter with a typed distance hands it over, a formula with it", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, -4));
    tool.typed.open("4", "offsetDistance");
    await tool.commitTyped();
    expect(editor.modifies[0]!.input).toMatchObject({ distance: { value: 4, unit: "mm" } });
  });

  it("only the clicked curve when the switch is off, or with Shift", async () => {
    const off = setup();
    off.tool.chain = false;
    await off.tool.down(pointer(10, 0, bottom));
    await off.tool.finish();
    expect(off.editor.modifies[0]!.input).toMatchObject({ curve: "l1", chain: false });
    const shifted = setup();
    await shifted.tool.down(pointer(10, 0, bottom, true));
    await shifted.tool.finish();
    expect(shifted.editor.modifies[0]!.input).toMatchObject({ chain: false });
  });

  it("a distance that does not fit is refused with the code and nothing is edited; the tool stays as it is", async () => {
    const { tool, editor, outcomes, done } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.hover(pointer(10, 4));
    tool.typed.open("6", "offsetDistance");
    await tool.finish(); // as a click does: the field's message is on the screen, and Enter in the field is blocked by the session
    expect(editor.modifies).toEqual([]);
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "invalid", code: "offsetTooLarge" });
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });

  it("a refusal of the editor leaves the tool in progress; the typed distance stays", async () => {
    const { tool, editor, done } = setup();
    editor.modifyOutcome = { ok: false, reason: "invalid", message: "No.", code: "offsetTooLarge" };
    await tool.down(pointer(10, 0, bottom));
    tool.typed.open("4", "offsetDistance");
    await tool.commitTyped();
    expect(editor.modifies).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    expect(tool.typed.text("offsetDistance")).toBe("4");
  });

  it("holds the click back while an undo group is open", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(10, 0, bottom));
    const group = editor.beginGroup();
    await tool.finish();
    expect(editor.modifies).toEqual([]);
    group.close();
  });

  it("reset (Esc, the right mouse button) takes back the pick and the typing, and the tool starts again", async () => {
    const { tool } = setup();
    await tool.down(pointer(10, 0, bottom));
    tool.typed.open("4", "offsetDistance");
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.typed.isOpen).toBe(false);
    expect(tool.prompt()).toBe("offsetPick");
    expect(tool.liveFields()).toEqual([]);
    expect(tool.preview()).toBeNull();
  });
});

describe("a chain with an ellipse", () => {
  /** The ellipse e1 (20 x 10 about the origin) with the line l1 below. */
  function withEllipse() {
    const s = setup();
    s.editor.view.points.push({ id: "c", x: 0, y: 40, state: "under" }, { id: "ma", x: 20, y: 40, state: "under" }, { id: "mi", x: 0, y: 50, state: "under" });
    s.editor.view.ellipses.push({ id: "e1", center: "c", majorEnd: "ma", minorEnd: "mi", construction: false, state: "under" });
    return s;
  }
  const fit = { degree: 3, poles: [{ x: 23, y: 40 }, { x: 0, y: 53 }, { x: -23, y: 40 }], knots: [0, 1], mults: [4, 4], maxError: 0.0005 };
  const hit: SketchHit = { kind: "ellipse", id: "e1", u: 20, v: 40 };

  it("says before the click that the offset will not be linked", async () => {
    const { tool } = withEllipse();
    await tool.down(pointer(20, 40, hit));
    expect(tool.prompt()).toBe("offsetApprox");
  });

  it("asks the engine for the approximation with the signed distance and the tolerance, then hands it over", async () => {
    const { tool, editor, done, notify } = withEllipse();
    editor.answer = { ok: true, value: fit };
    await tool.down(pointer(20, 40, hit));
    tool.hover(pointer(30, 40)); // outside: right of the counter-clockwise ellipse
    tool.typed.open("3", "offsetDistance");
    await tool.commitTyped();
    expect(editor.asked).toEqual([{ op: "offsetApprox", curve: "e1", distance: -3, tolerance: 0.001 }]);
    expect(editor.modifies[0]!.input).toMatchObject({ curve: "e1", approx: { e1: fit } });
    expect(done).toHaveBeenCalledOnce();
    // The notice that the copy is not linked comes after done(), which goes back to selecting and clears a notice.
    expect(notify.mock.calls).toEqual([["approxNotLinked"]]);
    expect(notify.mock.invocationCallOrder[0]!).toBeGreaterThan(done.mock.invocationCallOrder[0]!);
  });

  it("adds the open contour of the copies to the notice that they are not linked: both on lines of their own, after done()", async () => {
    const { tool, editor, done, notify } = withEllipse();
    editor.answer = { ok: true, value: fit };
    editor.modifyOutcome = { ok: true, notes: [{ kind: "offsetOpen", curves: ["l1", "e1"] }] };
    await tool.down(pointer(20, 40, hit));
    await tool.finish();
    expect(notify.mock.calls).toEqual([[{ id: "lines", lines: ["approxNotLinked", { kind: "offsetOpen", curves: ["l1", "e1"] }] }]]);
    expect(notify.mock.invocationCallOrder[0]!).toBeGreaterThan(done.mock.invocationCallOrder[0]!);
  });

  it("says nothing after a linked offset or a refused one", async () => {
    const linked = setup();
    await linked.tool.down(pointer(10, 0, bottom));
    linked.tool.hover(pointer(10, -4));
    await linked.tool.finish();
    expect(linked.notify).not.toHaveBeenCalled();
    const refused = withEllipse();
    refused.editor.answer = { ok: true, value: fit };
    refused.editor.modifyOutcome = { ok: false, reason: "invalid", message: "No.", code: "offsetTooLarge" };
    await refused.tool.down(pointer(20, 40, hit));
    await refused.tool.finish();
    expect(refused.notify).not.toHaveBeenCalled();
  });

  it("a failed approximation is refused as such, with the cause in the message, and nothing is edited", async () => {
    const { tool, editor, outcomes, done } = withEllipse();
    const problem: Problem = { code: "kernel_failed", message: "The approximation is too rough.", values: { maxError: 0.5, tolerance: 0.001 } } as unknown as Problem;
    editor.answer = { ok: false, reason: "problem", problem };
    await tool.down(pointer(20, 40, hit));
    await tool.finish();
    expect(editor.modifies).toEqual([]);
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "invalid", code: "offsetApproxFailed" });
    expect((outcomes.at(-1) as { message: string }).message).toMatch(/corner|winding/);
    expect((outcomes.at(-1) as { message: string }).message).toContain("0.5");
    expect(done).not.toHaveBeenCalled();
  });

  it("an offset that reaches the centre of curvature is refused as too large", async () => {
    const { tool, editor, outcomes } = withEllipse();
    editor.answer = { ok: false, reason: "problem", problem: { code: "offset_too_large", message: "Too far.", values: { distance: 6, minRadius: 5 } } as unknown as Problem };
    await tool.down(pointer(20, 40, hit));
    tool.hover(pointer(5, 41));
    await tool.finish();
    // The engine named the smallest radius of curvature on that side: the refusal carries it as the limit (mm), the dialog writes it in the document unit.
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "invalid", code: "offsetTooLargeMax", params: { limit: 5 } });
  });

  it("an offset too large whose radius is missing or no usable number is refused without a number", async () => {
    for (const values of [undefined, {}, { minRadius: 0 }, { minRadius: -2 }, { minRadius: Number.NaN }, { distance: 6 }]) {
      const { tool, editor, outcomes } = withEllipse();
      editor.answer = { ok: false, reason: "problem", problem: { code: "offset_too_large", message: "Too far.", ...(values ? { values } : {}) } as unknown as Problem };
      await tool.down(pointer(20, 40, hit));
      tool.hover(pointer(5, 41));
      await tool.finish();
      const last = outcomes.at(-1) as { code?: string; params?: unknown };
      expect([JSON.stringify(values), last.code, last.params]).toEqual([JSON.stringify(values), "offsetTooLarge", undefined]);
    }
  });

  it("an engine that cannot answer is shown as an engine failure", async () => {
    const { tool, outcomes } = withEllipse();
    await tool.down(pointer(20, 40, hit));
    await tool.finish();
    expect(outcomes.at(-1)).toMatchObject({ ok: false, reason: "engine" });
  });
});

describe("the switch chain (the checkbox under the palette)", () => {
  it("is offered as a switch, on at the start; setting it changes what lights up and what is picked", async () => {
    const { tool, editor } = setup();
    expect(tool.options()).toMatchObject([{ id: "chain", checked: true }]);
    tool.options()[0]!.set(false);
    expect(tool.options()).toMatchObject([{ id: "chain", checked: false }]);
    tool.hover(pointer(10, 0, bottom));
    expect(tool.highlight()).toEqual(["l1"]);
    // Shift turns the switch around for one click.
    tool.hover(pointer(10, 0, bottom, true));
    expect(tool.highlight()).toEqual(["l1", "l2", "l3", "l4"]);
    // A curve that is picked already takes the switch at once.
    await tool.down(pointer(10, 0, bottom));
    tool.options()[0]!.set(true);
    expect(tool.highlight()).toEqual(["l1", "l2", "l3", "l4"]);
    tool.options()[0]!.set(false);
    expect(tool.highlight()).toEqual(["l1"]);
    await tool.finish();
    expect(editor.modifies[0]!.input).toMatchObject({ curve: "l1", chain: false });
  });
});
