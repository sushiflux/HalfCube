// The base of the tools that draw by a fixed number of clicks (screens/sketch/multi-point-tool.ts): the points are collected as anchors (onto an
// existing point, the origin or free), the tool commits with the last one, press-drag-release sets the second point, typed values commit with
// the pointer as the last point, an open undo group holds the commit back, and Esc (reset) forgets the points.
import { describe, expect, it, vi } from "vitest";
import type { Anchor } from "../../../app/src/screens/sketch/snap.ts";
import { MultiPointTool } from "../../../app/src/screens/sketch/multi-point-tool.ts";
import type { Pointer, PromptId, ToolContext, ToolId } from "../../../app/src/screens/sketch/tool.ts";
import type { TypedFields } from "../../../app/src/screens/sketch/typed-fields.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });

/** A tool of three clicks that records what it was asked to commit. */
class ThreeClickTool extends MultiPointTool {
  readonly id = "test" as ToolId;
  protected readonly clicks: number = 3;
  committed: Anchor[][] = [];
  last: (Anchor | null)[] = [];
  prompt(): PromptId {
    return "select";
  }
  protected commit(): Promise<void> {
    this.committed.push([...this.anchors]);
    this.last = [this.anchorAt(0), this.anchorAt(1), this.anchorAt(2)];
    this.reset();
    return Promise.resolve();
  }
  // Exposes the protected helpers to the test.
  get points() {
    return this.rubberPoints();
  }
  get hints() {
    return this.anchorHints();
  }
  get originHints() {
    return this.anchorHints(true);
  }
  get count(): number {
    return this.anchors.length;
  }
  anchorAtForTest(index: number): Anchor | null {
    return this.anchorAt(index);
  }
}

function setup() {
  const editor = new FakeEditor();
  editor.seed({ points: [["p1", 5, 5]] });
  const ctx: ToolContext = {
    view: () => editor.getView(),
    editor,
    run: (_action, call) => call(),
    done: vi.fn<() => void>(),
    selection: () => [],
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: () => undefined,
    pxPerMm: () => PX_PER_MM,
  };
  const tool = new ThreeClickTool(ctx);
  return { tool, editor };
}

describe("collecting the points", () => {
  it("is not in progress before the first click, and is after it", async () => {
    const { tool } = setup();
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(0, 0));
    expect(tool.inProgress()).toBe(true);
  });

  it("commits with the third click, with the three anchors in the order they were clicked", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    expect(tool.committed).toEqual([]);
    await tool.down(pointer(10, 10));
    expect(tool.committed).toHaveLength(1);
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
    // After the commit the tool starts over.
    expect(tool.inProgress()).toBe(false);
  });

  it("takes a click on an existing point or the origin as that point and anything else as a free point", async () => {
    const { tool } = setup();
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    await tool.down(pointer(0, 0, { kind: "origin" }));
    await tool.down(pointer(7, 8));
    expect(tool.committed[0]!.map((a) => a.kind)).toEqual(["point", "origin", "free"]);
    expect(tool.committed[0]![0]!.input).toEqual({ snap: "p1" });
    expect(tool.committed[0]![1]!.input).toEqual({ snap: "@origin" });
    expect(tool.committed[0]![2]!.input).toEqual({ x: 7, y: 8 });
  });

  it("a click on a curve binds the new point to it", async () => {
    const { tool } = setup();
    await tool.down(pointer(1, 1, { kind: "line", id: "l1", u: 2, v: 2 }));
    await tool.down(pointer(0, 0));
    await tool.down(pointer(3, 3));
    expect(tool.committed[0]![0]!.input).toEqual({ x: 2, y: 2, onCurve: "l1" });
  });

  it("forgets the points on reset (Esc), and a new shape starts with the first click again", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.down(pointer(10, 0));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(1, 1));
    await tool.down(pointer(2, 2));
    expect(tool.committed).toEqual([]);
    await tool.down(pointer(3, 3));
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[1, 1], [2, 2], [3, 3]]);
  });
});

describe("press, drag and release", () => {
  it("a drag from the first point sets the second one on release; the third click completes the shape", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(10, 0));
    expect(tool.inProgress()).toBe(true);
    await tool.down(pointer(10, 10));
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("a release near the press is a click, not a drag: the second point is the next click", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0.1, 0));
    await tool.down(pointer(10, 0));
    await tool.down(pointer(10, 10));
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("only the first press can be a drag: a release after the second click sets nothing", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.up(pointer(20, 20));
    expect(tool.committed).toEqual([]);
    await tool.down(pointer(10, 10));
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("a drag that completes the shape (a tool of two clicks) commits on release", async () => {
    const { editor } = setup();
    class TwoClickTool extends ThreeClickTool {
      protected override readonly clicks = 2;
    }
    const two = new TwoClickTool({
      view: () => editor.getView(),
      editor,
      run: (_a, call) => call(),
      done: () => undefined,
      selection: () => [],
      setSelection: () => undefined,
      editDimension: () => undefined,
      notify: () => undefined,
      pxPerMm: () => PX_PER_MM,
    });
    await two.down(pointer(0, 0));
    await two.up(pointer(10, 0));
    expect(two.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0]]);
  });
});

describe("the rubber band and the pointer", () => {
  it("runs through the points set and the pointer", async () => {
    const { tool } = setup();
    expect(tool.points).toEqual([]);
    tool.hover(pointer(3, 4));
    expect(tool.points).toEqual([[3, 4]]);
    await tool.down(pointer(0, 0));
    tool.hover(pointer(10, 0));
    expect(tool.points).toEqual([[0, 0], [10, 0]]);
  });

  it("the square pointer sits on the pointer, or on the point it snaps to", () => {
    const { tool } = setup();
    expect(tool.cursorAt()).toBeNull();
    tool.hover(pointer(3, 4));
    expect(tool.cursorAt()).toEqual({ at: [3, 4], snapped: false });
    tool.hover(pointer(5.01, 5, { kind: "point", id: "p1" }));
    expect(tool.cursorAt()).toEqual({ at: [5, 5], snapped: true });
  });

  it("anchorAt gives the set point, then the pointer for the next one, and nothing beyond", async () => {
    const { tool } = setup();
    tool.hover(pointer(9, 9));
    expect(tool.anchorAtForTest(0)?.at).toEqual([9, 9]);
    await tool.down(pointer(1, 1));
    tool.hover(pointer(9, 9));
    expect(tool.anchorAtForTest(0)?.at).toEqual([1, 1]);
    expect(tool.anchorAtForTest(1)?.at).toEqual([9, 9]);
    expect(tool.anchorAtForTest(2)).toBeNull();
  });

  it("shows what the points set bind to: the origin and an existing point as coincident, a curve as on-curve", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0, { kind: "origin" }));
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    expect(tool.hints).toEqual([{ kind: "coincident", at: [0, 0] }, { kind: "coincident", at: [5, 5] }]);
    expect(tool.originHints).toEqual([{ kind: "coincident", at: [0, 0] }]);
    tool.reset();
    await tool.down(pointer(2, 2, { kind: "line", id: "l1", u: 2, v: 2 }));
    expect(tool.hints).toEqual([{ kind: "onCurve", at: [2, 2] }]);
  });
});

describe("an open undo group", () => {
  it("holds the commit back and keeps the points but the last, so the click can be made again", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(0, 0));
    await tool.down(pointer(10, 0));
    const group = editor.beginGroup();
    await tool.down(pointer(10, 10));
    expect(tool.committed).toEqual([]);
    expect(tool.inProgress()).toBe(true);
    // The point of the held-back click is not kept; the same click after the group is closed completes the shape.
    expect(tool.count).toBe(2);
    group.close();
    await tool.down(pointer(10, 10));
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("commits once the group is closed", async () => {
    const { tool, editor } = setup();
    const group = editor.beginGroup();
    await tool.down(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.down(pointer(10, 10));
    expect(tool.committed).toEqual([]);
    group.close();
    await tool.down(pointer(10, 10));
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });
});

describe("typed values", () => {
  const typed = (hasValues: boolean) => ({ hasValues, close: () => undefined }) as unknown as TypedFields;

  it("Enter commits when only the last point is missing and a value is typed; the pointer stands for the last point", async () => {
    const { tool } = setup();
    (tool as unknown as { typed: TypedFields }).typed = typed(true);
    await tool.down(pointer(0, 0));
    await tool.commitTyped();
    expect(tool.committed).toEqual([]); // two points are still missing
    await tool.down(pointer(10, 0));
    tool.hover(pointer(10, 10));
    await tool.commitTyped();
    expect(tool.committed).toHaveLength(1);
    expect(tool.committed[0]!.map((a) => a.at)).toEqual([[0, 0], [10, 0]]);
    expect(tool.last.map((a) => a?.at)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("does nothing without a typed value, and for a tool that has no typed fields", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.down(pointer(10, 0));
    await tool.commitTyped();
    expect(tool.committed).toEqual([]);
    (tool as unknown as { typed: TypedFields }).typed = typed(false);
    await tool.commitTyped();
    expect(tool.committed).toEqual([]);
  });
});
