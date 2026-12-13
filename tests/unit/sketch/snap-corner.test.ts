// The imagined sharp corner of a rounded corner in the drawing tools: where a click goes (a new point bound to both neighbours, or the point that is
// there already), the marks and the dashed extension hints that reach the view, that one snap point wins at a time, and that the editor binds the
// new point to both curves in one edit.
import { beforeEach, describe, expect, it } from "vitest";
import type { SketchView } from "../../../app/src/model/index.ts";
import { anchorOf } from "../../../app/src/screens/sketch/snap.ts";
import type { Pointer } from "../../../app/src/screens/sketch/tool.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import type { CornerSnap } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

const view = { points: [], projected: undefined } as unknown as SketchView;
const pointer = (over: Partial<Pointer>): Pointer => ({ x: 0, y: 0, at: [1, 2], hit: null, shift: false, ...over });
const corner = (over: Partial<CornerSnap> = {}): CornerSnap => ({ u: 100, v: 0, curves: ["l1", "l2"], arc: "r1", hints: [[90, 0], [100, 10]], active: true, ...over });

describe("where a click goes with an imagined corner", () => {
  it("becomes a new point on both neighbours, exactly at the corner", () => {
    expect(anchorOf(pointer({ corner: corner() }), view)).toEqual({
      kind: "curve", input: { x: 100, y: 0, onCurve: "l1", alsoOnCurve: "l2" }, at: [100, 0], curve: "l1", curve2: "l2",
    });
  });

  it("with a projected arc as one neighbour it is the same path: a new point on both, the projected arc named as it is", () => {
    const projectedView = { points: [], projected: { points: [], lines: [], circles: [], arcs: [{ id: "@edge:f1:a1", center: "@center:f1:a1", start: "@vertex:f1:s", end: "@vertex:f1:e", radius: 100 }] } } as unknown as SketchView;
    expect(anchorOf(pointer({ corner: corner({ curves: ["l1", "@edge:f1:a1"] }) }), projectedView)).toEqual({
      kind: "curve", input: { x: 100, y: 0, onCurve: "l1", alsoOnCurve: "@edge:f1:a1" }, at: [100, 0], curve: "l1", curve2: "@edge:f1:a1",
    });
  });

  it("is only the position of a mark while it is not within the pixel tolerance: the pointer stays where it is", () => {
    expect(anchorOf(pointer({ corner: corner({ active: false }) }), view)).toMatchObject({ kind: "free", at: [1, 2] });
  });

  it("an existing point at the corner is that point (a chamfer keeps its corner point); no second point is made", () => {
    const withPoint = { points: [{ id: "p7", x: 100, y: 0, state: "under" }], projected: undefined } as unknown as SketchView;
    expect(anchorOf(pointer({ corner: corner() }), withPoint)).toEqual({ kind: "point", input: { snap: "p7" }, at: [100, 0], ref: "p7" });
  });

  it("an existing point and the origin under the pointer win over the corner", () => {
    const points = { points: [{ id: "p1", x: 99.9, y: 0.1, state: "under" }] } as unknown as SketchView;
    expect(anchorOf(pointer({ corner: corner(), hit: { kind: "point", id: "p1" } }), points)).toMatchObject({ kind: "point", ref: "p1" });
    expect(anchorOf(pointer({ corner: corner(), hit: { kind: "origin" } }), view)).toMatchObject({ kind: "origin" });
  });

  it("wins over the bare curve under the pointer", () => {
    expect(anchorOf(pointer({ corner: corner(), hit: { kind: "line", id: "l2", u: 100, v: 4 } }), view)).toMatchObject({ kind: "curve", at: [100, 0], curve2: "l2" });
  });
});

/** A rounded corner: the line l1 along the x axis, the rounding r1 (radius 10 around (90, 10)) and the line l2 up from (100, 10); the corner is (100, 0). */
const roundedCorner = {
  points: [["p1", 20, 0], ["p2", 90, 0], ["pc", 90, 10], ["p3", 100, 10], ["p4", 100, 50]] as [string, number, number][],
  lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] as [string, string, string][],
  arcs: [["r1", "pc", "p2", "p3"]] as [string, string, string, string][],
};

describe("the imagined corner in the session", () => {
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
    editor.seed(roundedCorner);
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

  it("a line starting at the corner makes a point bound to both neighbours", async () => {
    session.setTool("line");
    await click(100.3, 0.4); // 5 px from the corner
    await click(140, 40);
    expect(lineArgs()[0]![0]).toEqual({ x: 100, y: 0, onCurve: "l1", alsoOnCurve: "l2" });
  });

  it("the end of a line takes it too, and a second click there takes the point that was made", async () => {
    session.setTool("line");
    await click(140, -30);
    await click(99.8, -0.3);
    expect(lineArgs()[0]![1]).toEqual({ x: 100, y: 0, onCurve: "l1", alsoOnCurve: "l2" });
    session.setTool("line");
    await click(150, -30);
    await click(99.8, -0.3);
    expect(lineArgs()[1]![1]).toMatchObject({ snap: expect.stringMatching(/^p/) });
  });

  it("the point tool and the circle tool take it as well; the select tool does not", async () => {
    session.setTool("point");
    await click(100.2, 0.2);
    expect(editor.calls.find((c) => c.name === "addShape")!.args).toEqual(["point", { at: { x: 100, y: 0, onCurve: "l1", alsoOnCurve: "l2" } }]);
    session.setTool("circle");
    await click(100.2, 0.2);
    await click(120, 20);
    expect(editor.calls.find((c) => c.name === "addCircle")!.args[0]).toEqual({ x: 100, y: 0, onCurve: "l1", alsoOnCurve: "l2" });
    editor.calls.length = 0;
    session.setTool("select");
    move(100.2, 0.2);
    expect(layer.preview?.marks).toBeUndefined();
  });

  it("beyond the pixel tolerance a click is not taken onto the corner", async () => {
    session.setTool("line");
    await click(102, 0); // 20 px beside the corner: shown, not taken
    await click(140, 40);
    expect(lineArgs()[0]![0]).toEqual({ x: 102, y: 0 });
  });

  it("shows the corner as a mark and, only while a click would take it, the two dashed extension hints from the ends of the rounding", () => {
    session.setTool("line");
    move(100.3, 0.4);
    expect(layer.preview?.marks).toContainEqual({ at: [100, 0], active: true });
    const hints = layer.preview?.extensions ?? [];
    expect(hints).toHaveLength(2);
    expect(hints.map((h) => h.b)).toEqual([[100, 0], [100, 0]]);
    expect(hints[0]!.a[0]).toBeCloseTo(90, 9);
    expect(hints[0]!.a[1]).toBeCloseTo(0, 9);
    expect(hints[1]!.a[0]).toBeCloseTo(100, 9);
    expect(hints[1]!.a[1]).toBeCloseTo(10, 9);
    // 15 px away: the mark shows quietly, no hints.
    move(101.5, 0);
    expect(layer.preview?.marks).toContainEqual({ at: [100, 0], active: false });
    expect(layer.preview?.extensions).toBeUndefined();
    // Far away: nothing at all.
    move(130, 30);
    expect(layer.preview?.marks).toBeUndefined();
    expect(layer.preview?.extensions).toBeUndefined();
  });

  it("an existing point on the corner wins: the click takes it and no mark is shown", async () => {
    editor.seed({ points: [["p9", 100, 0]] });
    session.setTool("line");
    move(100.3, 0.4);
    expect(layer.preview?.marks ?? []).not.toContainEqual(expect.objectContaining({ at: [100, 0] }));
    await click(100.3, 0.4);
    await click(140, 40);
    expect(lineArgs()[0]![0]).toEqual({ snap: "p9" });
  });
});
