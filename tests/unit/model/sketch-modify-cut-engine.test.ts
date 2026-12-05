// Trim, extend and break against the real native engine: the cuts the engine reports (sketch.curveOps) give the pieces, the modules cut the
// curve, and the sketch stays solved with everything the rules of curve-rewrite.ts say. The cuts are worked out as the tools do (model/curve-cuts.ts).
// A cut fit point spline keeps its form (its cut ends are "cut", free of the natural end condition) through the solver. Skipped, with the reason in
// the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { breakPieces, cutsOf, extendPieces, nearerEnd, trimPieces } from "../../../app/src/model/curve-cuts.ts";
import { curveGeometry, nearestParameter, parameterRange, pointAt, type CurveGeom } from "../../../app/src/model/curve-pieces.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { addFitSpline, mm, openWith, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

/** The largest distance (mm) of sampled points of the curve `after` (over its own range) to the curve `before`. */
function deviation(before: CurveGeom, after: CurveGeom): number {
  const r = parameterRange(after);
  let worst = 0;
  for (let i = 0; i <= 400; i += 1) {
    const q = pointAt(after, r.lo + ((r.hi - r.lo) * i) / 400);
    worst = Math.max(worst, nearestParameter(before, q).distance);
  }
  return worst;
}

describeUnless(skipUnlessNativeRelease, "trim, extend and break against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The cuts of the sketch the editor shows now, as a tool asks for them. */
  async function cuts(s: Opened) {
    const out = await s.editor.curveOps({ op: "cuts" });
    if (!out.ok) throw new Error(`The cuts were refused: ${JSON.stringify(out)}`);
    return out.value;
  }
  /** The parameter of the point of the curve nearest to `at`. */
  const tAt = (s: Opened, curve: string, at: [number, number]): number => nearestParameter(curveGeometry(s.editor.getView(), curve)!, at).t;

  async function trim(s: Opened, curve: string, at: [number, number]) {
    const entry = cutsOf(await cuts(s), curve);
    const pieces = trimPieces(s.editor.getView(), entry!, tAt(s, curve, at));
    if (!pieces) throw new Error("Nothing to trim there.");
    return s.editor.modify("trim", { curve, pieces });
  }
  const place = (s: Opened, id: string): [number, number] => {
    const p = s.editor.getView().points.find((q) => q.id === id)!;
    return [Math.round(p.x * 1e6) / 1e6 + 0, Math.round(p.y * 1e6) / 1e6 + 0];
  };
  const timeline = (s: Opened): number => s.store.getSnapshot().timeline.length;

  /** Two lines that cross at the origin: l1 along u (-10 to 10), l2 along v (-10 to 10). Nothing else holds them. */
  const cross = (): SketchData => ({
    points: [{ id: "a", x: -10, y: 0 }, { id: "b", x: 10, y: 0 }, { id: "c", x: 0, y: -10 }, { id: "d", x: 0, y: 10 }],
    lines: [{ id: "l1", p1: "a", p2: "b", construction: false }, { id: "l2", p1: "c", p2: "d", construction: false }],
    circles: [],
    constraints: [{ id: "k1", kind: "horizontal", refs: ["l1"] }, { id: "k2", kind: "vertical", refs: ["l2"] }],
  });

  it("two crossing lines: trimming the right half of one ends it on the other, one undo step takes it back", async () => {
    const s = await openWith(cross(), realLink(engine));
    const before = s.now();
    const steps = timeline(s);
    expect(await trim(s, "l1", [6, 0])).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    const l1 = s.now().lines.find((l) => l.id === "l1")!;
    expect(place(s, l1.p1)).toEqual([-10, 0]);
    const end = place(s, l1.p2);
    expect(end[0]).toBeCloseTo(0, 6);
    expect(end[1]).toBeCloseTo(0, 6);
    // The new end is held on the other line, the old one is gone.
    expect(s.now().constraints.some((c) => c.kind === "pointOnCurve" && c.refs[0] === l1.p2 && c.refs[1] === "l2")).toBe(true);
    expect(s.now().points.some((p) => p.id === "b")).toBe(false);
    expect(s.now().steps!.at(-1)).toMatchObject({ kind: "trim" });
    s.store.undo();
    expect(s.now()).toEqual(before);
    expect(timeline(s)).toBe(steps);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a circle cut by a line: trimming the upper half leaves an arc that keeps the radius dimension and the centre", async () => {
    const sketch: SketchData = {
      points: [{ id: "o", x: 0, y: 0 }, { id: "a", x: -15, y: 0 }, { id: "b", x: 15, y: 0 }],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
      circles: [{ id: "c1", center: "o", radius: 10, construction: false }],
      constraints: [
        { id: "k1", kind: "horizontal", refs: ["l1"] },
        { id: "k2", kind: "fix", refs: ["o"] },
        { id: "d1", kind: "radius", refs: ["c1"], number: 0, value: mm(10), driving: true, label: { x: 1, y: 0 } },
      ],
    };
    const s = await openWith(sketch, realLink(engine));
    expect(await trim(s, "c1", [0, 10])).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    expect(s.now().circles).toEqual([]);
    const arcs = s.now().arcs!;
    expect(arcs).toHaveLength(1);
    const arc = arcs[0]!;
    expect(arc.center).toBe("o");
    // The radius dimension follows the circle to its arc, and the arc is the lower half: both ends on the line, the middle below it.
    expect(s.now().constraints.find((c) => c.id === "d1")).toMatchObject({ kind: "radius", refs: [arc.id] });
    const g = curveGeometry(s.editor.getView(), arc.id)!;
    expect(g.kind).toBe("arc");
    const mid = pointAt(g, parameterRange(g).hi / 2);
    expect(mid[0]).toBeCloseTo(0, 6);
    expect(mid[1]).toBeCloseTo(-10, 6);
    for (const end of [arc.start, arc.end]) {
      expect(Math.abs(place(s, end)[1])).toBeLessThan(1e-6);
      expect(s.now().constraints.some((c) => c.kind === "pointOnCurve" && c.refs[0] === end && c.refs[1] === "l1")).toBe(true);
    }
    expect(engine.schemaErrors).toEqual([]);
  });

  it("an ellipse cut by a line: trimming its right part leaves an elliptical arc, solved", async () => {
    const sketch: SketchData = {
      points: [{ id: "o", x: 0, y: 0 }, { id: "m", x: 20, y: 0 }, { id: "n", x: 0, y: 10 }, { id: "a", x: 10, y: -20 }, { id: "b", x: 10, y: 20 }],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
      circles: [],
      ellipses: [{ id: "e1", center: "o", majorEnd: "m", minorEnd: "n", construction: false }],
      constraints: [{ id: "k1", kind: "vertical", refs: ["l1"] }, { id: "k2", kind: "fix", refs: ["o"] }],
    };
    const s = await openWith(sketch, realLink(engine));
    expect(await trim(s, "e1", [20, 0])).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    expect(s.now().ellipses ?? []).toEqual([]);
    const arcs = s.now().ellipseArcs!;
    expect(arcs).toHaveLength(1);
    // The arc is the left part of the ellipse: its far end of the long axis is still there, the right one is not.
    const g = curveGeometry(s.editor.getView(), arcs[0]!.id)!;
    expect(g.kind).toBe("ellipseArc");
    const range = parameterRange(g);
    const left = nearestParameter(g, [-20, 0]);
    expect(left.distance).toBeLessThan(1e-6);
    expect(left.t).toBeGreaterThan(range.lo);
    expect(left.t).toBeLessThan(range.hi);
    expect(nearestParameter(g, [20, 0]).distance).toBeGreaterThan(5);
    for (const end of [arcs[0]!.start, arcs[0]!.end]) expect(place(s, end)[0]).toBeCloseTo(10, 5);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a circle broken at a line: two arcs that share the centre, each with its ends on the line", async () => {
    const sketch: SketchData = {
      points: [{ id: "o", x: 0, y: 0 }, { id: "a", x: 0, y: -15 }, { id: "b", x: 0, y: 15 }],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
      circles: [{ id: "c1", center: "o", radius: 10, construction: false }],
      constraints: [{ id: "k1", kind: "vertical", refs: ["l1"] }, { id: "k2", kind: "fix", refs: ["o"] }],
    };
    const s = await openWith(sketch, realLink(engine));
    const entry = cutsOf(await cuts(s), "c1");
    const split = breakPieces(s.editor.getView(), entry!, tAt(s, "c1", [10, 0]));
    expect(split!.pieces).toHaveLength(2);
    expect(await s.editor.modify("break", { curve: "c1", pieces: split!.pieces, keep: split!.keep })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    expect(s.now().circles).toEqual([]);
    const arcs = s.now().arcs!;
    expect(arcs).toHaveLength(2);
    expect(arcs.every((a) => a.center === "o")).toBe(true);
    // The two arcs lie on the right and on the left of the line and meet on it.
    const mids = arcs.map((a) => {
      const g = curveGeometry(s.editor.getView(), a.id)!;
      return pointAt(g, parameterRange(g).hi / 2);
    });
    expect(mids.map((m) => Math.sign(Math.round(m[0]))).sort((a, b) => a - b)).toEqual([-1, 1]);
    for (const a of arcs) for (const end of [a.start, a.end]) expect(Math.abs(place(s, end)[0])).toBeLessThan(1e-6);
    expect(s.now().steps!.at(-1)).toMatchObject({ kind: "break" });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a line extended to a circle, an arc extended to a line: the new end lies on the curve it meets", async () => {
    const sketch: SketchData = {
      points: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 5, y: 0 },
        { id: "m", x: 30, y: 0 },
        { id: "o", x: 0, y: -40 },
        { id: "s", x: 10, y: -40 },
        { id: "e", x: 0, y: -30 },
        { id: "c", x: -5, y: -60 },
        { id: "d", x: -5, y: -20 },
      ],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }, { id: "l2", p1: "c", p2: "d", construction: false }],
      circles: [{ id: "c1", center: "m", radius: 10, construction: false }],
      arcs: [{ id: "r1", center: "o", start: "s", end: "e", construction: false }],
      constraints: [
        { id: "k1", kind: "horizontal", refs: ["l1"] },
        { id: "k2", kind: "fix", refs: ["m"] },
        { id: "k3", kind: "vertical", refs: ["l2"] },
        { id: "k4", kind: "fix", refs: ["o"] },
      ],
    };
    const s = await openWith(sketch, realLink(engine));
    const all = await cuts(s);
    const view = s.editor.getView();
    expect(nearerEnd(curveGeometry(view, "l1")!, [4, 0])).toBe("end");
    const linePieces = extendPieces(view, cutsOf(all, "l1")!, "end")!;
    expect(await s.editor.modify("extend", { curve: "l1", pieces: linePieces })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    const l1 = s.now().lines.find((l) => l.id === "l1")!;
    const end = place(s, l1.p2);
    expect(end[0]).toBeCloseTo(20, 6);
    expect(end[1]).toBeCloseTo(0, 6);
    expect(s.now().constraints.some((c) => c.kind === "pointOnCurve" && c.refs[0] === l1.p2 && c.refs[1] === "c1")).toBe(true);
    // The arc goes on past its end, on its circle, up to the vertical line at u = -5.
    const arcPieces = extendPieces(s.editor.getView(), cutsOf(await cuts(s), "r1")!, "end")!;
    expect(await s.editor.modify("extend", { curve: "r1", pieces: arcPieces })).toEqual({ ok: true });
    const arc = s.now().arcs!.find((a) => a.id === "r1")!;
    const tip = place(s, arc.end);
    expect(tip[0]).toBeCloseTo(-5, 6);
    expect(Math.hypot(tip[0], tip[1] + 40)).toBeCloseTo(10, 6);
    expect(engine.schemaErrors).toEqual([]);
  });

  // ---------------------------------------------------------------------------------------------- a cut fit point spline keeps its form

  /** The five fit points of the spline of the next tests: a wave that crosses the vertical line u = 18 once. */
  const WAVE = [{ x: 0, y: 0 }, { x: 10, y: 8 }, { x: 20, y: -4 }, { x: 30, y: 6 }, { x: 40, y: 0 }];
  const crossing = (): SketchData => ({
    points: [{ id: "c", x: 18, y: -20 }, { id: "d", x: 18, y: 20 }],
    lines: [{ id: "l9", p1: "c", p2: "d", construction: false }],
    circles: [],
    constraints: [{ id: "k9", kind: "vertical", refs: ["l9"] }, { id: "k8", kind: "fix", refs: ["c"] }],
  });

  it("a fit point spline cut keeps its form through the solver; its cut end stays free of the natural end condition (marked cut)", async () => {
    const s = await openWith(crossing(), realLink(engine));
    const id = await addFitSpline(s, WAVE);
    const original = curveGeometry(s.editor.getView(), id)!;
    expect(await trim(s, id, [4, 6])).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    const n = s.now().splines!.find((x) => x.id === id)!;
    expect(n.fit).toBeDefined();
    expect(n.startTangent).toBe("cut");
    expect(n.endTangent).toBeUndefined();
    // The kept piece lies on the old curve, to the micrometre, after the solver has had it.
    const after = curveGeometry(s.editor.getView(), id)!;
    expect(deviation(original, after)).toBeLessThan(1e-6);
    // Its first end is the cut: on the line u = 18.
    expect(place(s, n.poles[0]!)[0]).toBeCloseTo(18, 6);
    // Other edits do not take the mark away or bend the curve: another line, then undo and redo.
    expect((await s.editor.addLine({ x: 0, y: 30 }, { x: 10, y: 30 })).ok).toBe(true);
    expect(s.now().splines!.find((x) => x.id === id)!.startTangent).toBe("cut");
    expect(deviation(original, curveGeometry(s.editor.getView(), id)!)).toBeLessThan(1e-6);
    s.store.undo();
    s.store.redo();
    expect(s.now().splines!.find((x) => x.id === id)!.startTangent).toBe("cut");
    expect(engine.schemaErrors).toEqual([]);
  });

  it("the cut spline opened again from the document (a saved file) is solved in the same form", async () => {
    const s = await openWith(crossing(), realLink(engine));
    const id = await addFitSpline(s, WAVE);
    const original = curveGeometry(s.editor.getView(), id)!;
    expect(await trim(s, id, [4, 6])).toEqual({ ok: true });
    const stored = JSON.parse(JSON.stringify(s.now())) as SketchData;
    const reopened = await openWith(stored, realLink(engine));
    expect(reopened.editor.getView().status).toBe("solved");
    expect(reopened.now().splines!.find((x) => x.id === id)!.startTangent).toBe("cut");
    expect(deviation(original, curveGeometry(reopened.editor.getView(), id)!)).toBeLessThan(1e-6);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("control: the same piece with a natural cut end (no mark) is bent by the solver, which is why the cut end is marked", async () => {
    const s = await openWith(crossing(), realLink(engine));
    const id = await addFitSpline(s, WAVE);
    const original = curveGeometry(s.editor.getView(), id)!;
    expect(await trim(s, id, [4, 6])).toEqual({ ok: true });
    const stored = JSON.parse(JSON.stringify(s.now())) as SketchData;
    stored.splines = stored.splines!.map((n) => {
      const { startTangent: _start, ...rest } = n;
      return rest;
    });
    const natural = await openWith(stored, realLink(engine));
    expect(deviation(original, curveGeometry(natural.editor.getView(), id)!)).toBeGreaterThan(1e-3);
  });

  it("a fit point spline broken at the line: both pieces keep the form, the cut ends are free, the engine accepts the document", async () => {
    const s = await openWith(crossing(), realLink(engine));
    const id = await addFitSpline(s, WAVE);
    const original = curveGeometry(s.editor.getView(), id)!;
    const split = breakPieces(s.editor.getView(), cutsOf(await cuts(s), id)!, tAt(s, id, [4, 6]))!;
    expect(await s.editor.modify("break", { curve: id, pieces: split.pieces, keep: split.keep })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    const splines = s.now().splines!;
    expect(splines).toHaveLength(2);
    expect(splines.map((n) => [n.startTangent, n.endTangent])).toEqual([[undefined, "cut"], ["cut", undefined]]);
    for (const n of splines) expect(deviation(original, curveGeometry(s.editor.getView(), n.id)!)).toBeLessThan(1e-6);
    expect(engine.schemaErrors).toEqual([]);
  });
});
