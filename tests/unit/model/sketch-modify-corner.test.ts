// The modifications "fillet", "chamfer" and "blend" (model/sketch-modify/{fillet,chamfer,blend}.ts) through the real editor: one undo step, one step each,
// what the neighbours and the corner point become (the rules of curve-rewrite.ts), the dimensions and constraints that hold the result, and the refusals
// with their codes. The engine is the stand-in that solves where the sketch is; the real solver is tested in sketch-modify-corner-engine.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { BlendInput } from "../../../app/src/model/sketch-modify/blend.ts";
import type { ChamferInput } from "../../../app/src/model/sketch-modify/chamfer.ts";
import type { FilletInput } from "../../../app/src/model/sketch-modify/fillet.ts";
import { modifyIds, modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const deg = (value: number) => ({ value, unit: "deg" as const });

/** A 20 x 10 rectangle l1 (bottom), l2 (right), l3 (top), l4 (left), corners p1 to p4, and a free point q far away. */
function rectangle(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p3", x: 20, y: 10 },
      { id: "p4", x: 0, y: 10 },
      { id: "q", x: 50, y: 50 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p3", construction: false },
      { id: "l3", p1: "p3", p2: "p4", construction: false },
      { id: "l4", p1: "p4", p2: "p1", construction: false },
    ],
    circles: [],
    constraints: [{ id: "d1", kind: "distance", refs: ["l1"], number: 0, value: mm(20), driving: true, label: { x: 0, y: 0 } }],
    steps: [{ id: "s1", kind: "rectangle", members: ["l1", "l2", "l3", "l4", "p1", "p2", "p3", "p4"], number: 1 }],
    shapeCounts: { rectangle: 1 },
  };
}

async function open(sketch: SketchData = rectangle()) {
  const store = new DocumentStore(document(sketch));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const run = (id: string, input: unknown): Promise<EditOutcome> => (editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify(id, input);
  return {
    store,
    editor,
    now,
    fillet: (input: FilletInput) => run("fillet", input),
    chamfer: (input: ChamferInput) => run("chamfer", input),
    blend: (input: BlendInput) => run("blend", input),
  };
}

let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  s = await open();
});

const at = (sk: SketchData, id: string): [number, number] => {
  const p = sk.points.find((q) => q.id === id)!;
  return [Number(p.x.toFixed(9)) + 0, Number(p.y.toFixed(9)) + 0];
};
const dims = (sk: SketchData): Dimension[] => sk.constraints.filter((c): c is Dimension => "driving" in c);
const lineOf = (sk: SketchData, id: string) => sk.lines.find((l) => l.id === id)!;
const constraintsOf = (sk: SketchData, kind: string) => sk.constraints.filter((c) => c.kind === kind);

describe("the modules", () => {
  it("are registered with their steps and their commands", () => {
    expect(modifyIds).toEqual(expect.arrayContaining(["fillet", "chamfer", "blend"]));
    expect(modifyModule("fillet")).toMatchObject({ id: "fillet", step: "fillet" });
    expect(modifyModule("chamfer")).toMatchObject({ id: "chamfer", step: "chamfer" });
    expect(modifyModule("blend")).toMatchObject({ id: "blend", step: "blend" });
    for (const id of ["fillet", "chamfer", "blend"] as const) expect(modifyModule(id)!.command).toBeDefined();
  });
});

describe("a fillet", () => {
  const corner = { a: "l1", b: "l2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 10 } };

  it("rounds one corner: the lines end at the touch points, the corner point goes, an arc is tangent to both, with a radius dimension; one step, one undo step", async () => {
    const before = s.store.getSnapshot();
    expect(await s.fillet({ corners: [corner], radius: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    // l1 ends at (17, 0), l2 starts at (20, 3); the corner point p2 is gone.
    expect(sk.points.some((p) => p.id === "p2")).toBe(false);
    expect(at(sk, lineOf(sk, "l1").p2)).toEqual([17, 0]);
    expect(at(sk, lineOf(sk, "l2").p1)).toEqual([20, 3]);
    expect(lineOf(sk, "l1").p1).toBe("p1");
    expect(lineOf(sk, "l2").p2).toBe("p3");
    const arc = sk.arcs!.at(-1)!;
    expect(arc.start).toBe(lineOf(sk, "l1").p2);
    expect(arc.end).toBe(lineOf(sk, "l2").p1);
    expect(at(sk, arc.center)).toEqual([17, 3]);
    expect(constraintsOf(sk, "tangent").map((c) => c.refs)).toEqual([["l1", arc.id], ["l2", arc.id]]);
    const radius = dims(sk).find((d) => d.kind === "radius")!;
    expect(radius).toMatchObject({ refs: [arc.id], driving: true, value: { value: 3, unit: "mm" } });
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "fillet", number: 1 });
    expect(sk.steps!.at(-1)!.members).toEqual(expect.arrayContaining([arc.id, radius.id, arc.center, arc.start, arc.end]));
    expect(sk.shapeCounts).toMatchObject({ rectangle: 1, fillet: 1 });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("keeps the formula of the radius on the dimension", async () => {
    // A dimension that stays (two free points): its name is d1.
    const sketch = rectangle();
    sketch.points.push({ id: "u", x: 60, y: 0 }, { id: "v", x: 100, y: 0 });
    sketch.constraints.push({ id: "d2", kind: "distance", refs: ["u", "v"], number: 1, value: mm(40), driving: true, label: { x: 0, y: 0 } });
    s = await open(sketch);
    expect(await s.fillet({ corners: [corner], radius: mm(5, "d1 / 8") })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    expect(dims(s.now()).find((d) => d.kind === "radius")!.value).toEqual(mm(5, "d1 / 8"));
  });

  it("a dimension that a formula uses cannot fall with the part of the line that goes: refused, nothing changed", async () => {
    const before = s.store.getSnapshot();
    // d0 is the length of the first line, which the fillet shortens.
    const out = await s.fillet({ corners: [corner], radius: mm(5, "d0 / 4") });
    expect(out).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a parameter whose formula uses the length of the shortened line refuses the fillet by name (modifyFormulaInUse), nothing changed", async () => {
    const doc = document(rectangle());
    doc.parameters = [{ id: "v1", name: "w", value: mm(40, "d0 * 2"), expression: "d0 * 2" }];
    const store = new DocumentStore(doc);
    const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
    const before = store.getSnapshot();
    const out = await editor.modify("fillet", { corners: [corner], radius: mm(3) });
    expect(out).toMatchObject({ ok: false, reason: "invalid", code: "modifyFormulaInUse", params: { name: "d0" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("the line a dimension holds keeps it: the length dimension of the first line falls (its extent changed) and nothing else", async () => {
    await s.fillet({ corners: [corner], radius: mm(3) });
    const sk = s.now();
    expect(dims(sk).some((d) => d.kind === "distance")).toBe(false);
  });

  it("keeps the corner point as an ordinary point on both lines when a dimension to other geometry holds it", async () => {
    const sketch = rectangle();
    sketch.constraints.push({ id: "d2", kind: "distance", refs: ["p2", "q"], number: 1, value: mm(58.3), driving: true, label: { x: 0, y: 0 } });
    s = await open(sketch);
    expect(await s.fillet({ corners: [corner], radius: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    expect(sk.points.some((p) => p.id === "p2")).toBe(true);
    expect(at(sk, "p2")).toEqual([20, 0]);
    expect(constraintsOf(sk, "pointOnCurve").map((c) => c.refs)).toEqual([["p2", "l1"], ["p2", "l2"]]);
    // The dimension stays, nothing about a rounding is stored with the point.
    expect(dims(sk).some((d) => d.id === "d2")).toBe(true);
    expect(sk.arcs).toHaveLength(1);
  });

  it("rounds all four corners in one go: one radius dimension, the other arcs equal to the first, one undo step", async () => {
    const before = s.store.getSnapshot();
    const four = [
      { a: "l1", b: "l2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 10 } },
      { a: "l2", b: "l3", pickA: { x: 20, y: 0 }, pickB: { x: 0, y: 10 } },
      { a: "l3", b: "l4", pickA: { x: 20, y: 10 }, pickB: { x: 0, y: 0 } },
      { a: "l4", b: "l1", pickA: { x: 0, y: 10 }, pickB: { x: 20, y: 0 } },
    ];
    expect(await s.fillet({ corners: four, radius: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    expect(sk.arcs).toHaveLength(4);
    expect(dims(sk).filter((d) => d.kind === "radius")).toHaveLength(1);
    expect(constraintsOf(sk, "equal").map((c) => c.refs)).toEqual([[sk.arcs![0]!.id, sk.arcs![1]!.id], [sk.arcs![0]!.id, sk.arcs![2]!.id], [sk.arcs![0]!.id, sk.arcs![3]!.id]]);
    expect(constraintsOf(sk, "tangent")).toHaveLength(8);
    expect(sk.points.filter((p) => ["p1", "p2", "p3", "p4"].includes(p.id))).toHaveLength(0);
    // The centres of the four arcs.
    expect(sk.arcs!.map((a) => at(sk, a.center))).toEqual([[17, 3], [17, 7], [3, 7], [3, 3]]);
    expect(sk.steps!.filter((x) => x.kind === "fillet")).toHaveLength(1);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a radius that does not fit changes nothing and says filletTooLarge", async () => {
    const before = s.store.getSnapshot();
    expect(await s.fillet({ corners: [corner], radius: mm(12) })).toMatchObject({ ok: false, reason: "invalid", code: "filletTooLarge" });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("the second corner of a short side is refused when the first used it up, and the whole go is not made", async () => {
    const before = s.store.getSnapshot();
    const two = [
      { a: "l1", b: "l2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 10 } },
      { a: "l2", b: "l3", pickA: { x: 20, y: 0 }, pickB: { x: 0, y: 10 } },
    ];
    expect(await s.fillet({ corners: two, radius: mm(6) })).toMatchObject({ ok: false, code: "filletTooLarge" });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("curves that meet tangentially, curves that cross, a radius that is no length, a circle", async () => {
    const sketch: SketchData = {
      points: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 20, y: 0 },
        { id: "m", x: 20, y: 10 },
        { id: "e", x: 30, y: 10 },
        { id: "x", x: 50, y: 0 },
        { id: "y", x: 50, y: 20 },
        { id: "cc", x: 5, y: 30 },
      ],
      lines: [
        { id: "ln", p1: "a", p2: "b", construction: false },
        { id: "cross1", p1: "a", p2: "x", construction: false },
        { id: "cross2", p1: "y", p2: "x", construction: false },
      ],
      circles: [{ id: "ci", center: "cc", radius: 4, construction: false }],
      arcs: [{ id: "ar", center: "m", start: "b", end: "e", construction: false }],
      constraints: [],
    };
    s = await open(sketch);
    // The arc leaves the line's end with the line's direction: tangential already.
    expect(await s.fillet({ corners: [{ a: "ln", b: "ar", pickA: { x: 0, y: 0 }, pickB: { x: 30, y: 10 } }], radius: mm(3) })).toMatchObject({ ok: false, code: "filletTangent" });
    expect(await s.fillet({ corners: [corner], radius: mm(0) })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
    expect(await s.fillet({ corners: [{ a: "ln", b: "ci" }], radius: mm(3) })).toMatchObject({ ok: false, code: "cornerNoCorner" });
    expect(s.now().arcs).toHaveLength(1);
  });

  it("a curve the sketch does not have: refused without a code (only a command can name one)", async () => {
    expect(await s.fillet({ corners: [{ a: "l1", b: "nope" }], radius: mm(3) })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.fillet({ corners: [], radius: mm(3) })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("a copy of a pattern is never rounded: change the source", async () => {
    const sketch = rectangle();
    sketch.patterns = [{ id: "m1", kind: "rectangular", sources: ["l3"], count1: 2, instances: [{ index: [1, 0], copies: ["l2"] }] }];
    s = await open(sketch);
    expect(await s.fillet({ corners: [corner], radius: mm(3) })).toMatchObject({ ok: false, code: "modifyPatternCopy" });
  });

  it("rounds a corner of a line and an arc: the arc keeps the part away from the corner, the new arc is tangent to both", async () => {
    // A line to (20, 0) and an arc about (30, 0) with radius 10 from (30, 10) to (20, 0).
    const sketch: SketchData = {
      points: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 20, y: 0 },
        { id: "c", x: 30, y: 0 },
        { id: "t", x: 30, y: 10 },
      ],
      lines: [{ id: "ln", p1: "a", p2: "b", construction: false }],
      circles: [],
      arcs: [{ id: "ar", center: "c", start: "t", end: "b", construction: false }],
      constraints: [],
    };
    s = await open(sketch);
    expect(await s.fillet({ corners: [{ a: "ln", b: "ar", pickA: { x: 0, y: 0 }, pickB: { x: 30, y: 10 } }], radius: mm(3) })).toEqual({ ok: true });
    const sk = s.now();
    const round = sk.arcs!.at(-1)!;
    expect(sk.arcs).toHaveLength(2);
    expect(at(sk, lineOf(sk, "ln").p2)[0]).toBeCloseTo(17.351, 3);
    const kept = sk.arcs!.find((a) => a.id === "ar")!;
    expect(kept.start).toBe("t");
    expect(at(sk, kept.end)[0]).toBeCloseTo(20.27, 3);
    expect(at(sk, kept.end)[1]).toBeCloseTo(2.308, 3);
    expect(constraintsOf(sk, "tangent").map((c) => c.refs)).toEqual([["ln", round.id], ["ar", round.id]]);
  });

  it("two curves both construction make a construction arc; one that is not, a drawn one", async () => {
    const sketch = rectangle();
    sketch.lines = sketch.lines.map((l) => (l.id === "l1" || l.id === "l2" ? { ...l, construction: true } : l));
    s = await open(sketch);
    await s.fillet({ corners: [corner], radius: mm(3) });
    expect(s.now().arcs!.at(-1)!.construction).toBe(true);
    s = await open(rectangle());
    await s.fillet({ corners: [corner], radius: mm(3) });
    expect(s.now().arcs!.at(-1)!.construction).toBe(false);
  });

  it("a line that a fix constraint holds: its new piece is held too", async () => {
    const sketch = rectangle();
    sketch.constraints.push({ id: "k1", kind: "fix", refs: ["l1"] });
    s = await open(sketch);
    expect(await s.fillet({ corners: [corner], radius: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    expect(constraintsOf(s.now(), "fix").map((c) => c.refs)).toEqual([["l1"]]);
  });
});

describe("a chamfer", () => {
  const corner = { a: "l1", b: "l2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 10 } };

  it("with equal legs: the chamfer is a line between the new ends; the corner point stays on both lines and holds two distances, the second a formula on the first", async () => {
    const before = s.store.getSnapshot();
    expect(await s.chamfer({ corners: [corner], mode: "equal", distance: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    expect(at(sk, lineOf(sk, "l1").p2)).toEqual([17, 0]);
    expect(at(sk, lineOf(sk, "l2").p1)).toEqual([20, 3]);
    const cut = sk.lines.at(-1)!;
    expect([cut.p1, cut.p2]).toEqual([lineOf(sk, "l1").p2, lineOf(sk, "l2").p1]);
    // The corner point stays where it was.
    expect(at(sk, "p2")).toEqual([20, 0]);
    expect(constraintsOf(sk, "pointOnCurve").map((c) => c.refs)).toEqual([["p2", "l1"], ["p2", "l2"]]);
    const legs = dims(sk).filter((d) => d.kind === "distance" && d.refs.includes("p2"));
    expect(legs).toHaveLength(2);
    expect(legs[0]).toMatchObject({ refs: ["p2", cut.p1], value: { value: 3, unit: "mm" } });
    expect(legs[0]!.value.expression).toBeUndefined();
    expect(legs[1]).toMatchObject({ refs: ["p2", cut.p2], value: { value: 3, unit: "mm", expression: `d${legs[0]!.number}` } });
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "chamfer", number: 1 });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("with two legs: two distances of their own values", async () => {
    expect(await s.chamfer({ corners: [corner], mode: "twoDist", distance: mm(2), distance2: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    const cut = sk.lines.at(-1)!;
    expect(at(sk, cut.p1)).toEqual([18, 0]);
    expect(at(sk, cut.p2)).toEqual([20, 3]);
    const legs = dims(sk).filter((d) => d.kind === "distance" && d.refs.includes("p2"));
    expect(legs.map((d) => d.value)).toEqual([mm(2), mm(3)]);
  });

  it("with a leg and an angle: a distance and an angle dimension between the first line and the chamfer, 45 degrees making equal legs", async () => {
    expect(await s.chamfer({ corners: [corner], mode: "distAngle", distance: mm(4), angle: deg(45) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    const cut = sk.lines.at(-1)!;
    expect(at(sk, cut.p1)).toEqual([16, 0]);
    expect(at(sk, cut.p2)).toEqual([20, 4]);
    const angle = dims(sk).find((d) => d.kind === "angle")!;
    expect(angle.value).toEqual(deg(45));
    expect([...angle.refs].sort()).toEqual([cut.id, "l1"].sort());
    // The two rays are named, so the value is the inside angle whichever way the lines run.
    expect(angle.reverse).toBeDefined();
    const length = dims(sk).find((d) => d.kind === "distance" && d.refs.includes("p2"))!;
    expect(length.value).toEqual(mm(4));
  });

  it("a leg and an angle of 30 degrees makes the second leg 4 sin 30 / sin 120", async () => {
    await s.chamfer({ corners: [corner], mode: "distAngle", distance: mm(4), angle: deg(30) });
    const sk = s.now();
    expect(at(sk, sk.lines.at(-1)!.p2)[1]).toBeCloseTo((4 * Math.sin(Math.PI / 6)) / Math.sin((2 * Math.PI) / 3), 6);
  });

  it("several corners share their values: the dimensions of the further corners are formulas on the first corner's", async () => {
    const two = [corner, { a: "l2", b: "l3", pickA: { x: 20, y: 0 }, pickB: { x: 0, y: 10 } }];
    expect(await s.chamfer({ corners: two, mode: "twoDist", distance: mm(2), distance2: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    const legs = dims(sk).filter((d) => d.kind === "distance" && d.refs.some((r) => r === "p2" || r === "p3"));
    expect(legs).toHaveLength(4);
    expect(legs[0]!.value.expression).toBeUndefined();
    expect(legs[1]!.value.expression).toBeUndefined();
    expect(legs[2]!.value.expression).toBe(`d${legs[0]!.number}`);
    expect(legs[3]!.value.expression).toBe(`d${legs[1]!.number}`);
  });

  it("lines that do not reach each other: a new corner point is made where their extensions cross", async () => {
    const sketch: SketchData = {
      points: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 18, y: 0 },
        { id: "c", x: 20, y: 2 },
        { id: "d", x: 20, y: 15 },
      ],
      lines: [
        { id: "ln1", p1: "a", p2: "b", construction: false },
        { id: "ln2", p1: "c", p2: "d", construction: false },
      ],
      circles: [],
      constraints: [],
    };
    s = await open(sketch);
    expect(await s.chamfer({ corners: [{ a: "ln1", b: "ln2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 15 } }], mode: "equal", distance: mm(1) })).toEqual({ ok: true });
    const sk = s.now();
    expect(at(sk, lineOf(sk, "ln1").p2)).toEqual([19, 0]);
    expect(at(sk, lineOf(sk, "ln2").p1)).toEqual([20, 1]);
    // The old ends are gone, the corner point is new, at (20, 0).
    expect(sk.points.some((p) => p.id === "b" || p.id === "c")).toBe(false);
    const corner_ = sk.points.find((p) => p.x === 20 && p.y === 0)!;
    expect(constraintsOf(sk, "pointOnCurve").map((c) => c.refs)).toEqual([[corner_.id, "ln1"], [corner_.id, "ln2"]]);
  });

  it("refuses what is not a chamfer, changing nothing: not lines, a leg too long, an angle that leads away, a value that is no length", async () => {
    const before = s.store.getSnapshot();
    expect(await s.chamfer({ corners: [corner], mode: "equal", distance: mm(25) })).toMatchObject({ ok: false, reason: "invalid", code: "chamferNoFit" });
    expect(await s.chamfer({ corners: [corner], mode: "distAngle", distance: mm(4), angle: deg(100) })).toMatchObject({ ok: false, code: "chamferNoFit" });
    expect(await s.chamfer({ corners: [corner], mode: "distAngle", distance: mm(4), angle: deg(0) })).toMatchObject({ ok: false, code: "angleRange" });
    expect(await s.chamfer({ corners: [corner], mode: "equal", distance: mm(0) })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
    expect(await s.chamfer({ corners: [corner], mode: "twoDist", distance: mm(2) })).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.store.getSnapshot()).toBe(before);
    const sketch = rectangle();
    sketch.circles = [{ id: "c1", center: "q", radius: 5, construction: false }];
    s = await open(sketch);
    expect(await s.chamfer({ corners: [{ a: "l1", b: "c1" }], mode: "equal", distance: mm(2) })).toMatchObject({ ok: false, code: "chamferNotLines" });
  });
});

describe("a blend curve", () => {
  /** Two lines with a gap: l1 from (0, 0) to (10, 0), l2 from (20, 10) to (30, 10); the ends are free. */
  const gap = (): SketchData => ({
    points: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 10, y: 0 },
      { id: "c", x: 20, y: 10 },
      { id: "d", x: 30, y: 10 },
    ],
    lines: [
      { id: "l1", p1: "a", p2: "b", construction: false },
      { id: "l2", p1: "c", p2: "d", construction: false },
    ],
    circles: [],
    constraints: [],
  });

  it("makes a cubic spline of four poles on the two ends, tangent to both, as one step and one undo step", async () => {
    s = await open(gap());
    const before = s.store.getSnapshot();
    expect(await s.blend({ a: "l1", endA: "end", b: "l2", endB: "start" })).toEqual({ ok: true });
    const sk = s.now();
    const spline = sk.splines!.at(-1)!;
    expect(spline).toMatchObject({ degree: 3, knots: [0, 1], mults: [4, 4] });
    expect(spline.fit).toBeUndefined();
    expect(spline.poles).toHaveLength(4);
    // The ends are the points of the two lines; the inner poles are new, on the tangents at a third of the distance.
    expect(spline.poles[0]).toBe("b");
    expect(spline.poles[3]).toBe("c");
    const chord = Math.hypot(10, 10);
    expect(at(sk, spline.poles[1]!)[0]).toBeCloseTo(10 + chord / 3, 9);
    expect(at(sk, spline.poles[1]!)[1]).toBeCloseTo(0, 9);
    expect(at(sk, spline.poles[2]!)[0]).toBeCloseTo(20 - chord / 3, 9);
    expect(at(sk, spline.poles[2]!)[1]).toBeCloseTo(10, 9);
    expect(constraintsOf(sk, "tangent").map((c) => c.refs)).toEqual([["l1", spline.id], ["l2", spline.id]]);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "blend", number: 1 });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("joins an end that is a start (the first line of a rectangle side) as well", async () => {
    s = await open(gap());
    expect(await s.blend({ a: "l2", endA: "start", b: "l1", endB: "end" })).toEqual({ ok: true });
    expect(s.now().splines!.at(-1)!.poles[0]).toBe("c");
  });

  it("refuses an end that is no free end, a closed curve, two ends at one place", async () => {
    // The rectangle's corner ends are shared by two lines.
    expect(await s.blend({ a: "l1", endA: "end", b: "l3", endB: "start" })).toMatchObject({ ok: false, code: "blendNoEnds" });
    const sketch = gap();
    sketch.circles = [{ id: "ci", center: "a", radius: 3, construction: false }];
    s = await open(sketch);
    expect(await s.blend({ a: "l1", endA: "end", b: "ci", endB: "start" })).toMatchObject({ ok: false, code: "blendNoEnds" });
    const touching = gap();
    touching.points = touching.points.map((p) => (p.id === "c" ? { ...p, x: 10, y: 0 } : p));
    s = await open(touching);
    expect(await s.blend({ a: "l1", endA: "end", b: "l2", endB: "start" })).toMatchObject({ ok: false, code: "pointsSame" });
    expect(s.now().splines).toBeUndefined();
  });

  it("an end is not free when another curve reaches its place through a chain of coincident constraints (the joint rule of sketch-joints.ts)", async () => {
    const sketch = gap();
    // l3 ends at "z", which joins "y", which joins the end "b" of l1: two coincident constraints, no direct one.
    sketch.points.push({ id: "y", x: 10, y: 0 }, { id: "z", x: 10, y: 0 }, { id: "w", x: 10, y: -8 });
    sketch.lines.push({ id: "l3", p1: "z", p2: "w", construction: false });
    sketch.constraints.push({ id: "k1", kind: "coincident", refs: ["b", "y"] }, { id: "k2", kind: "coincident", refs: ["y", "z"] });
    s = await open(sketch);
    expect(await s.blend({ a: "l1", endA: "end", b: "l2", endB: "start" })).toMatchObject({ ok: false, code: "blendNoEnds" });
    expect(s.now().splines).toBeUndefined();
    // Without the chain the same end is free.
    const open2 = gap();
    open2.points.push({ id: "y", x: 10, y: 0 }, { id: "z", x: 10, y: 0 }, { id: "w", x: 10, y: -8 });
    open2.lines.push({ id: "l3", p1: "z", p2: "w", construction: false });
    open2.constraints.push({ id: "k1", kind: "coincident", refs: ["b", "y"] });
    s = await open(open2);
    expect(await s.blend({ a: "l1", endA: "end", b: "l2", endB: "start" })).toEqual({ ok: true });
  });
});
