// The snap points on curves in the drawing tools: where a click goes (ranking: point or origin, then a snap point, then the curve),
// what is bound (a line or circle: on the curve; an arc: the position only), and the marks the session hands to the view.
import { beforeEach, describe, expect, it } from "vitest";
import type { SketchView } from "../../../app/src/model/index.ts";
import { anchorOf } from "../../../app/src/screens/sketch/snap.ts";
import type { Pointer } from "../../../app/src/screens/sketch/tool.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import type { FractionSnap } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

const view = { points: [], projected: undefined } as unknown as SketchView;
const pointer = (over: Partial<Pointer>): Pointer => ({ x: 0, y: 0, at: [1, 2], hit: null, shift: false, ...over });
const snap = (kind: FractionSnap["kind"], curve: string, u: number, v: number, active = true): FractionSnap => {
  const marks = [{ u, v }, { u: u + 10, v }, { u: u + 20, v }];
  return { curve, kind, marks, active: active ? marks[0]! : null };
};

describe("where a click goes with snap points", () => {
  it("a snap point of a line or circle becomes a point on that curve, exactly at the snap point", () => {
    expect(anchorOf(pointer({ fraction: snap("line", "l1", 25, 10), hit: { kind: "line", id: "l1", u: 26, v: 10.2 } }), view)).toEqual({
      kind: "curve", input: { x: 25, y: 10, onCurve: "l1" }, at: [25, 10], curve: "l1",
    });
    expect(anchorOf(pointer({ fraction: snap("circle", "c1", 70, 30), hit: null }), view)).toMatchObject({ kind: "curve", input: { x: 70, y: 30, onCurve: "c1" }, curve: "c1" });
  });

  it("a snap point of an arc is only a position: nothing is bound", () => {
    const a = anchorOf(pointer({ fraction: snap("arc", "@edge:a", 97, 57), hit: { kind: "arc", id: "@edge:a", u: 96, v: 56 } }), view);
    expect(a).toEqual({ kind: "mark", input: { x: 97, y: 57 }, at: [97, 57] });
    expect("onCurve" in a.input).toBe(false);
  });

  it("an existing point and the origin win over a snap point; a snap point wins over the bare curve", () => {
    const fraction = snap("line", "l1", 25, 10);
    const points = { points: [{ id: "p1", x: 3, y: 4, state: "under" }] } as unknown as SketchView;
    expect(anchorOf(pointer({ fraction, hit: { kind: "point", id: "p1" } }), points)).toMatchObject({ kind: "point", ref: "p1" });
    expect(anchorOf(pointer({ fraction, hit: { kind: "origin" } }), view)).toMatchObject({ kind: "origin" });
    expect(anchorOf(pointer({ fraction, hit: { kind: "line", id: "l1", u: 27, v: 10 } }), view)).toMatchObject({ kind: "curve", at: [25, 10] });
  });

  it("without an active snap point the curve itself still catches the click, and a free point stays free", () => {
    expect(anchorOf(pointer({ fraction: snap("line", "l1", 25, 10, false), hit: { kind: "line", id: "l1", u: 40, v: 10 } }), view)).toMatchObject({
      kind: "curve", input: { x: 40, y: 10, onCurve: "l1" },
    });
    expect(anchorOf(pointer({ fraction: null, hit: null }), view)).toMatchObject({ kind: "free", at: [1, 2] });
    expect(anchorOf(pointer({ hit: null }), view)).toMatchObject({ kind: "free" });
  });
});

describe("snap points in the session", () => {
  let editor: FakeEditor;
  let layer: FakeLayer;
  let session: SketchSession;

  beforeEach(() => {
    editor = new FakeEditor();
    layer = new FakeLayer(editor);
    session = new SketchSession({
      editor,
      layer,
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: () => Promise.resolve("cancel"),
      decimalComma: false,
    });
  });
  const move = (u: number, v: number): void => {
    const [x, y] = px(u, v);
    session.pointerMove(x, y);
  };
  async function click(u: number, v: number): Promise<void> {
    const [x, y] = px(u, v);
    session.pointerMove(x, y);
    await session.pointerDown(x, y);
    await session.pointerUp(x, y);
  }
  const lineArgs = () => editor.calls.filter((c) => c.name === "addLine").map((c) => c.args);

  it("a line starting near 25, 50 and 75 % of an existing line starts exactly there, bound to that line", async () => {
    editor.seed({ points: [["p1", 20, 0], ["p2", 100, 0]], lines: [["l1", "p1", "p2"]] });
    session.setTool("line");
    for (const [u, near] of [[40, 40.4], [60, 59.6], [80, 80.3]] as const) {
      await click(u, 0.5); // pointer 5 px beside the snap point
      await click(near, 20);
      const args = lineArgs().at(-1)!;
      expect(args[0], `at ${u}`).toEqual({ x: u, y: 0, onCurve: "l1" });
      session.setTool("line");
    }
  });

  it("the end of a line takes a quarter point of a circle, bound to it", async () => {
    editor.seed({ points: [["p1", 50, 50]], circles: [["c1", "p1", 20]] });
    session.setTool("line");
    await click(10, 10);
    await click(70.4, 49.6);
    expect(lineArgs()[0]![1]).toEqual({ x: 70, y: 50, onCurve: "c1" });
  });

  it("an end point wins over a snap point on a short line", async () => {
    editor.seed({ points: [["p1", 40, 0], ["p2", 41.2, 0]], lines: [["l1", "p1", "p2"]] });
    session.setTool("line");
    await click(10, 10);
    await click(40.8, 0.2); // 8 px from p2 and 4 px from the 75 % point
    expect(lineArgs()[0]![1]).toEqual({ snap: "p2" });
  });

  it("the circle tool and the rectangle tool snap their first point too", async () => {
    editor.seed({ points: [["p1", 20, 0], ["p2", 100, 0]], lines: [["l1", "p1", "p2"]] });
    session.setTool("circle");
    await click(60.3, 0.4);
    await click(60, 20);
    expect(editor.calls.find((c) => c.name === "addCircle")!.args[0]).toEqual({ x: 60, y: 0, onCurve: "l1" });
    session.setTool("rectangle");
    await click(40.2, -0.3);
    await click(60, 30);
    expect(editor.calls.find((c) => c.name === "addRectangle")!.args[0]).toEqual({ x: 40, y: 0, onCurve: "l1" });
  });

  it("the marks reach the view while a drawing tool is active and the pointer is near a curve, and only then", async () => {
    editor.seed({ points: [["p1", 20, 0], ["p2", 100, 0]], lines: [["l1", "p1", "p2"]] });
    // The select tool shows none.
    move(40, 0.5);
    expect(layer.preview?.marks).toBeUndefined();
    session.setTool("line");
    move(40, 0.5);
    expect(layer.preview?.marks).toEqual([
      { at: [40, 0], active: true },
      { at: [60, 0], active: false },
      { at: [80, 0], active: false },
    ]);
    // Near the line but not near a mark: the marks show, none is active.
    move(50, 1);
    expect(layer.preview?.marks?.map((m) => m.active)).toEqual([false, false, false]);
    // Far from every curve: nothing. Back near it, then the pointer leaves the view: nothing.
    move(50, 30);
    expect(layer.preview?.marks).toBeUndefined();
    move(40, 0.5);
    expect(layer.preview?.marks).toHaveLength(3);
    session.clearHover();
    expect(layer.preview?.marks).toBeUndefined();
  });

  it("choosing a drawing tool under a resting pointer shows the marks at once, and a new line brings the marks of the new geometry", async () => {
    editor.seed({ points: [["p1", 20, 0], ["p2", 100, 0]], lines: [["l1", "p1", "p2"]] });
    move(40, 0.5);
    session.setTool("line");
    expect(layer.preview?.marks).toHaveLength(3);
    // A line drawn elsewhere: its marks are not shown while the pointer rests on l1.
    await click(10, 30);
    await click(10, 60);
    move(40, 0.5);
    expect(layer.preview?.marks?.[0]).toEqual({ at: [40, 0], active: true });
  });
});
