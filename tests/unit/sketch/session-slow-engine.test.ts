// Clicks made while an edit is still being computed. The editor here answers only when the test lets it, so "the engine is slow" is exact
// and no test depends on timing. A click counts for what the user saw when it was made, in the order it was made, as if the engine had answered at once.
import { beforeEach, describe, expect, it } from "vitest";
import type { Quantity } from "../../../app/src/document/types.ts";
import type { ConstraintKind } from "../../../app/src/document/types.ts";
import type { EditOutcome, LineOptions, PointInput, SketchDrag } from "../../../app/src/model/index.ts";
import type { ShapeId, ShapeInputs } from "../../../app/src/model/sketch-shape.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

/** A FakeEditor whose edits are made and answered one by one, when answer() is called. */
class SlowEditor extends FakeEditor {
  private held: (() => void)[] = [];

  hold(edit: () => Promise<EditOutcome>): Promise<EditOutcome> {
    return new Promise((done, failed) => this.held.push(() => void edit().then(done, failed)));
  }
  get running(): number {
    return this.held.length;
  }
  /** The engine answers the oldest edit that runs; resolves when everything that follows from the answer has happened. */
  async answer(): Promise<void> {
    const next = this.held.shift();
    if (!next) throw new Error("No edit is running.");
    next();
    await settled();
  }

  override addLine(a: PointInput, b: PointInput, opts?: LineOptions): Promise<EditOutcome> {
    return this.hold(() => super.addLine(a, b, opts));
  }
  override addRectangle(a: PointInput, b: PointInput): Promise<EditOutcome> {
    return this.hold(() => super.addRectangle(a, b));
  }
  override addCircle(center: PointInput, diameter: Quantity): Promise<EditOutcome> {
    return this.hold(() => super.addCircle(center, diameter));
  }
  override addConstraint(kind: ConstraintKind, refs: string[], opts?: { explain?: boolean }): Promise<EditOutcome> {
    return this.hold(() => super.addConstraint(kind, refs, opts));
  }
  override addShape<K extends ShapeId>(id: K, input: ShapeInputs[K]): Promise<EditOutcome> {
    return this.hold(() => super.addShape(id, input));
  }
  override beginDrag(ids: string[]): SketchDrag {
    const drag = super.beginDrag(ids);
    return { ...drag, end: () => this.hold(() => drag.end()) };
  }
}

/** Every promise that can go on without the engine has gone on. */
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let editor: SlowEditor;
let layer: FakeLayer;
let session: SketchSession;
let rejections: number;

beforeEach(() => {
  editor = new SlowEditor();
  layer = new FakeLayer(editor);
  rejections = 0;
  session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => {
      rejections += 1;
      return Promise.resolve("cancel");
    },
    decimalComma: false,
  });
});

/** The page hands the events over without waiting for what they start. */
function move(u: number, v: number): void {
  session.pointerMove(...px(u, v));
}
async function press(u: number, v: number): Promise<void> {
  move(u, v);
  void session.pointerDown(...px(u, v));
  await settled();
}
async function release(u: number, v: number): Promise<void> {
  void session.pointerUp(...px(u, v));
  await settled();
}
async function click(u: number, v: number): Promise<void> {
  await press(u, v);
  await release(u, v);
}
const made = (name: string) => editor.calls.filter((c) => c.name === name).map((c) => c.args);

describe("a click made while the engine still computes the edit before it", () => {
  it("line chain: the third and the fourth click are the next segments, each from the end of the one before", async () => {
    session.setTool("line");
    await click(5, 5);
    await click(20, 12);
    expect(editor.running).toBe(1);
    await click(35, 5);
    await click(50, 12);
    // Only one edit is in the engine at a time; nothing was made ahead of its answer.
    expect(editor.running).toBe(1);
    expect(made("addLine")).toHaveLength(0);
    await editor.answer();
    await editor.answer();
    await editor.answer();
    expect(editor.running).toBe(0);
    const [first, second, third] = editor.view.lines;
    expect(editor.view.lines).toHaveLength(3);
    expect(second!.p1).toBe(first!.p2);
    expect(third!.p1).toBe(second!.p2);
    const at = (id: string) => editor.view.points.find((p) => p.id === id)!;
    expect(at(second!.p2)).toMatchObject({ x: 35, y: 5 });
    expect(at(third!.p2)).toMatchObject({ x: 50, y: 12 });
    expect(session.getState()).toMatchObject({ tool: "line", inProgress: true });
  });

  it("the rubber band is at the pointer again afterwards, not at the click that waited", async () => {
    session.setTool("line");
    await click(5, 5);
    await click(20, 12);
    await click(35, 5);
    move(60, 30);
    await editor.answer();
    await editor.answer();
    expect(layer.preview?.lines?.[0]).toEqual({ a: [35, 5], b: [60, 30] });
  });

  it("select: a click on a line right after a drag selects it when the drag is committed", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 10], ["p3", 10, 30], ["p4", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    await press(10, 10);
    move(5, 5);
    await release(5, 5);
    expect(editor.running).toBe(1);
    await click(25, 30);
    await editor.answer();
    expect(editor.drags[0]!.ended).toBe(true);
    expect(session.getState().selection).toEqual(["l2"]);
    // The button was up again: the click started no second drag.
    move(60, 60);
    expect(editor.drags).toHaveLength(1);
  });

  it("select: a whole drag made meanwhile is a drag too, and one whose button is still down goes on with the pointer", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 10], ["p3", 10, 30], ["p4", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    await press(10, 10);
    move(5, 5);
    await release(5, 5);
    await press(10, 30);
    move(12, 35);
    await release(12, 36);
    await editor.answer();
    expect(editor.drags[1]).toMatchObject({ ids: ["p3"], moves: [[12, 36]] });
    expect(editor.running).toBe(1);
    await press(40, 30);
    move(45, 33);
    await editor.answer();
    expect(editor.drags[2]).toMatchObject({ ids: ["p4"], moves: [[45, 33]], ended: false });
  });

  it("constraint: the two picks of the next pair are taken", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 12], ["p3", 10, 30], ["p4", 40, 33]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    session.setTool("parallel");
    await click(15, 11);
    await click(25, 31.5);
    expect(editor.running).toBe(1);
    await click(25, 31.5);
    await click(15, 11);
    await editor.answer();
    await editor.answer();
    expect(made("addConstraint").map((args) => args.slice(0, 2))).toEqual([["parallel", ["l1", "l2"]], ["parallel", ["l2", "l1"]]]);
  });

  it("Enter with a typed length: a click while that line is computed is the next segment", async () => {
    session.setTool("line");
    await click(5, 5);
    move(30, 5);
    session.key({ key: "2", ctrl: false, alt: false, meta: false, shift: false });
    session.setTyped("length", "20");
    void session.commitTyped();
    await settled();
    expect(editor.running).toBe(1);
    await click(40, 20);
    await editor.answer();
    await editor.answer();
    expect(editor.view.lines).toHaveLength(2);
    expect(editor.view.lines[1]!.p1).toBe(editor.view.lines[0]!.p2);
  });

  it("Delete waits its turn behind the clicks before it: it takes what they selected, not what was selected before them", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 10], ["p3", 10, 30], ["p4", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    const press1 = { key: "Delete", ctrl: false, alt: false, meta: false, shift: false };
    await press(15, 10);
    move(15, 5);
    await release(15, 5);
    expect(session.getState().selection).toEqual(["l1"]);
    expect(editor.running).toBe(1);
    await click(25, 30);
    expect(session.key(press1)).toBe(true);
    // A second press of the key finds nothing selected any more and does nothing.
    expect(session.key(press1)).toBe(true);
    await settled();
    expect(made("remove")).toHaveLength(0);
    await editor.answer();
    expect(made("remove")).toEqual([[["l2"]]]);
    expect(session.getState().selection).toEqual([]);
  });

  it("Delete with nothing selected yet takes what a click that still waits selects", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 10], ["p3", 10, 30], ["p4", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    const key = { key: "Delete", ctrl: false, alt: false, meta: false, shift: false };
    expect(session.key(key)).toBe(false);
    await press(10, 10);
    move(5, 5);
    await release(5, 5);
    session.escape();
    expect(session.getState().selection).toEqual([]);
    expect(editor.running).toBe(1);
    await click(25, 30);
    expect(session.key(key)).toBe(true);
    await editor.answer();
    expect(made("remove")).toEqual([[["l2"]]]);
  });

  it("a constraint made from the selection: a line clicked before the answer stays selected", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 12], ["p3", 10, 30], ["p4", 40, 33], ["p5", 10, 50], ["p6", 40, 50]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"], ["l3", "p5", "p6"]] });
    session.select(["l1", "l2"]);
    session.setTool("parallel");
    expect(editor.running).toBe(1);
    await click(25, 50);
    await editor.answer();
    expect(session.getState().selection).toEqual(["l3"]);
  });

  it("an element the edit moved away from the pointer is still the one that was clicked", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 10], ["p3", 10, 30], ["p4", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    await press(10, 10);
    move(5, 5);
    await release(5, 5);
    await click(25, 30);
    editor.view.points = editor.view.points.map((p) => (p.id === "p3" || p.id === "p4" ? { ...p, y: 80 } : p));
    await editor.answer();
    expect(session.getState().selection).toEqual(["l2"]);
  });

  it("trim: a second click on the piece the first one took away hits no other piece of the same line", async () => {
    const lines = { points: [["p1", 0, 10], ["p2", 60, 10], ["p3", 20, 0], ["p4", 20, 20], ["p5", 40, 0], ["p6", 40, 20]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"], ["l3", "p5", "p6"]] } as Parameters<SlowEditor["seed"]>[0];
    editor.seed(lines);
    const cut = (t: number, curve: string) => ({ t, curve, with: curve, u: 0, v: 0 });
    editor.curveOpsAnswer = { ok: true, value: [{ curve: "l1", cuts: [cut(1 / 3, "l2"), cut(2 / 3, "l3")] }] };
    const asked: unknown[] = [];
    editor.modify = (id, input) => {
      asked.push([id, input]);
      return editor.hold(() => {
        // The right third of the line is gone.
        editor.view.points = editor.view.points.map((p) => (p.id === "p2" ? { ...p, x: 40 } : p));
        return Promise.resolve({ ok: true });
      });
    };
    session.setTool("trim");
    await click(50, 10);
    expect(asked).toHaveLength(1);
    await click(50, 10);
    await editor.answer();
    expect(asked).toHaveLength(1);
    expect(rejections).toBe(0);
  });

  it("a click on something the edit took away takes what lies at that place now", async () => {
    editor.seed({ points: [["p1", 10, 10], ["p2", 20, 10], ["p3", 10, 30], ["p4", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    await press(10, 10);
    move(5, 5);
    await release(5, 5);
    await click(25, 30);
    editor.view.lines = editor.view.lines.map((l) => (l.id === "l2" ? { ...l, id: "l9" } : l));
    await editor.answer();
    expect(session.getState().selection).toEqual(["l9"]);
  });
});

describe("a click that waits is given up", () => {
  /** A line is being computed and the click for the next one waits. */
  async function waiting(): Promise<void> {
    session.setTool("line");
    await click(5, 5);
    await click(20, 12);
    await click(35, 5);
    expect(editor.running).toBe(1);
  }

  it("when the edit it waited for is refused: the user is told, and nothing is drawn from a point that does not exist", async () => {
    await waiting();
    editor.refuse = (name) => (name === "addLine" ? { ok: false, reason: "invalid", message: "no" } : undefined);
    await editor.answer();
    expect(rejections).toBe(1);
    expect(editor.running).toBe(0);
    expect(made("addLine")).toHaveLength(1);
    expect(session.getState()).toMatchObject({ tool: "line", inProgress: false });
  });

  it.each([
    ["Esc", () => session.escape()],
    ["the right button", () => session.cancelOpen()],
    ["another tool", () => session.setTool("circle")],
    ["undo", () => session.resetTool()],
    ["the end of the sketch", () => session.dispose()],
  ])("with %s", async (_name, cancel) => {
    await waiting();
    cancel();
    await editor.answer();
    expect(editor.running).toBe(0);
    expect(editor.view.lines).toHaveLength(1);
  });

  it("another tool does not wait for the edit of the old one: its first click counts at once", async () => {
    await waiting();
    session.setTool("circle");
    await click(60, 60);
    expect(session.getState()).toMatchObject({ tool: "circle", inProgress: true });
  });
});
