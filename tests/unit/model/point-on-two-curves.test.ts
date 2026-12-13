// A point on two curves (the imagined sharp corner of a rounded corner): the editor makes one new point with "point on curve" to each of the two
// curves, in the same edit as whatever uses it (one undo step); the same curve twice or an unknown curve is refused and nothing is committed.
import { describe, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { SolvePlane } from "../../../app/src/model/sketch-frames.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { mirrorLineSketch, openWith } from "./copy-fixture.ts";
import { solveLink } from "./solve-link.ts";

/** Two crossing lines that stop short of each other: l1 along the x axis (10 to 40), l2 up the line x = 60 (10 to 40); they cross at (60, 0) when extended. */
function cornerSketch(): SketchData {
  return {
    points: [{ id: "p1", x: 10, y: 0 }, { id: "p2", x: 40, y: 0 }, { id: "p3", x: 60, y: 10 }, { id: "p4", x: 60, y: 40 }],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
    ],
    circles: [],
    constraints: [],
  };
}

describe("a new point on two curves", () => {
  it("is one point at the place with pointOnCurve to both curves", async () => {
    const s = await openWith(cornerSketch());
    const before = s.now().points.length;
    expect(await s.editor.addShape("point", { at: { x: 60, y: 0, onCurve: "l1", alsoOnCurve: "l2" } })).toEqual({ ok: true });
    const sketch = s.now();
    expect(sketch.points).toHaveLength(before + 1);
    const made = sketch.points.at(-1)!;
    expect([made.x, made.y]).toEqual([60, 0]);
    const bound = sketch.constraints.filter((c) => c.kind === "pointOnCurve" && c.refs[0] === made.id).map((c) => c.refs[1]);
    expect(bound).toEqual(["l1", "l2"]);
  });

  it("a line that ends there is made in the same edit: one undo step takes the line, the point and both bindings", async () => {
    const s = await openWith(cornerSketch());
    const start = s.now();
    expect(await s.editor.addLine({ x: 60, y: 0, onCurve: "l1", alsoOnCurve: "l2" }, { x: 90, y: -20 })).toEqual({ ok: true });
    const made = s.now();
    expect(made.lines).toHaveLength(3);
    expect(made.constraints.filter((c) => c.kind === "pointOnCurve")).toHaveLength(2);
    s.store.undo();
    expect(s.now().lines).toHaveLength(2);
    expect(s.now().points).toEqual(start.points);
    expect(s.now().constraints).toEqual(start.constraints);
  });

  it("works with an arc as one of the two curves (the whole circle)", async () => {
    const s = await openWith({
      points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 0, y: 10 }, { id: "p5", x: -10, y: 5 }, { id: "p6", x: -10, y: 40 }],
      lines: [{ id: "l1", p1: "p5", p2: "p6", construction: false }],
      circles: [],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
      constraints: [],
    });
    expect(await s.editor.addShape("point", { at: { x: -10, y: 0, onCurve: "l1", alsoOnCurve: "r1" } })).toMatchObject({ ok: true });
    const made = s.now().points.at(-1)!;
    expect(s.now().constraints.filter((c) => c.kind === "pointOnCurve" && c.refs[0] === made.id).map((c) => c.refs[1])).toEqual(["l1", "r1"]);
  });

  it("works with a projected arc of the face as one of the two curves: both bindings, the projected one by its id", async () => {
    const store = new DocumentStore(document({
      points: [{ id: "p5", x: -10, y: 0 }, { id: "p6", x: 5, y: 0 }],
      lines: [{ id: "l1", p1: "p5", p2: "p6", construction: false }],
      circles: [],
      constraints: [],
    }));
    const plane: SolvePlane = {
      projected: {
        points: [{ id: "@center:c", x: 0, y: 0 }, { id: "@vertex:s", x: 0, y: 20 }, { id: "@vertex:e", x: -20, y: 0 }],
        lines: [],
        circles: [],
        arcs: [{ id: "@edge:a", center: "@center:c", start: "@vertex:s", end: "@vertex:e", radius: 20 }],
      },
    };
    const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined, plane);
    const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
    expect(await editor.addShape("point", { at: { x: 20, y: 0, onCurve: "l1", alsoOnCurve: "@edge:a" } })).toMatchObject({ ok: true });
    const made = now().points.at(-1)!;
    expect(now().constraints.filter((c) => c.kind === "pointOnCurve" && c.refs[0] === made.id).map((c) => c.refs[1])).toEqual(["l1", "@edge:a"]);
  });

  it("refuses the same curve twice and a curve that is not there, and commits nothing", async () => {
    const s = await openWith(cornerSketch());
    const before = s.now();
    expect(await s.editor.addShape("point", { at: { x: 60, y: 0, onCurve: "l1", alsoOnCurve: "l1" } })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.editor.addShape("point", { at: { x: 60, y: 0, onCurve: "l1", alsoOnCurve: "l9" } })).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.now()).toBe(before);
  });

  it("a point on one curve is as before, and a snap onto a point still makes no second point", async () => {
    const s = await openWith({ ...mirrorLineSketch() });
    expect(await s.editor.addShape("point", { at: { x: 0, y: 5, onCurve: "l9" } })).toEqual({ ok: true });
    expect(s.now().constraints.filter((c) => c.kind === "pointOnCurve")).toHaveLength(1);
  });
});
