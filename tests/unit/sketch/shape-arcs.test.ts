// The shapes of the arc tools (arc, polygon, slot) made through the real sketch editor on the stand-in solver of the undo tests (nothing
// moves, so what is read back is exactly what the shape put into the sketch): which points, curves and constraints, with what geometry, in
// which order, and what is refused in what words. Each is one sketch step and one undo step.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Quantity, SketchArc, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "../model/solve-link.ts";

const mm = (value: number): Quantity => ({ value, unit: "mm" });

async function open(seed: Partial<SketchData> = {}) {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [], ...seed }));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const at = (id: string) => {
    const p = sketch().points.find((q) => q.id === id)!;
    return [p.x, p.y] as const;
  };
  return { store, editor, sketch, at };
}

const dist = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const kinds = (s: SketchData) => (s.constraints as { kind: string }[]).map((c) => c.kind);

describe("arc shape", () => {
  it("makes an arc counter-clockwise from the start to the end around the centre, as one step", async () => {
    const { editor, sketch, at } = await open();
    expect(await editor.addShape("arc", { center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 0, y: 10 } })).toEqual({ ok: true });
    const s = sketch();
    expect(s.arcs).toHaveLength(1);
    const arc = s.arcs![0]!;
    expect(arc).toMatchObject({ construction: false });
    expect(at(arc.center)).toEqual([0, 0]);
    expect(at(arc.start)).toEqual([10, 0]);
    expect(at(arc.end)).toEqual([0, 10]);
    expect(s.steps?.map((x) => [x.kind, x.number])).toEqual([["arc", 1]]);
    expect(s.steps![0]!.members).toEqual(expect.arrayContaining([arc.id, arc.center, arc.start, arc.end]));
    expect(s.constraints).toEqual([]);
  });

  it("takes existing points as they are, and ties points of the origin with a coincident constraint", async () => {
    const { editor, sketch } = await open({ points: [{ id: "p1", x: 10, y: 0 }] });
    await editor.addShape("arc", { center: { snap: "@origin" }, start: { snap: "p1" }, end: { x: 0, y: 10 } });
    const s = sketch();
    expect(s.arcs![0]!.start).toBe("p1");
    expect(s.constraints).toHaveLength(1);
    expect(s.constraints[0]).toMatchObject({ kind: "coincident" });
  });

  it("adds a driving radius dimension, a formula kept, and the label sits outside the arc", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("arc", { center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 0, y: 10 }, radius: { value: 10, unit: "mm", expression: "2 * 5 mm" } });
    const dims = sketch().constraints.filter((c) => "driving" in c);
    expect(dims).toHaveLength(1);
    expect(dims[0]).toMatchObject({ kind: "radius", refs: [sketch().arcs![0]!.id], driving: true, value: { value: 10, expression: "2 * 5 mm" } });
  });

  it("ties the arc to the line it continues with a tangent constraint, the end point shared", async () => {
    const { editor, sketch } = await open({
      points: [
        { id: "p1", x: 0, y: 0 },
        { id: "p2", x: 10, y: 0 },
      ],
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    });
    await editor.addShape("arc", { center: { x: 10, y: 10 }, start: { snap: "p2" }, end: { x: 20, y: 10 }, tangentTo: "l1" });
    const s = sketch();
    expect(s.constraints.find((c) => c.kind === "tangent")).toMatchObject({ refs: ["l1", s.arcs![0]!.id] });
    expect(s.arcs![0]!.start).toBe("p2");
  });

  it("refuses an arc that is not an arc, with the reason", async () => {
    const { editor, sketch } = await open();
    const before = sketch();
    const refuse = async (input: Parameters<typeof editor.addShape<"arc">>[1]) => (await editor.addShape("arc", input)) as { ok: false; message: string };
    expect((await refuse({ center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 0, y: 5 } })).message).toBe("The start and the end of an arc must be at the same distance from its centre.");
    expect((await refuse({ center: { x: 0, y: 0 }, start: { x: 0, y: 0 }, end: { x: 5, y: 0 } })).message).toBe("The start of an arc must not lie on its centre.");
    expect((await refuse({ center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 10, y: 0 } })).message).toBe("An arc needs a start and an end at different places.");
    expect((await refuse({ center: { x: 0, y: 0 }, start: { x: 5, y: 0 }, end: { x: 0, y: 5 }, radius: mm(-1) })).message).toBe("An arc radius must be a positive length in mm.");
    expect((await refuse({ center: { x: 0, y: 0 }, start: { x: 5, y: 0 }, end: { x: 0, y: 5 }, tangentTo: "l9" })).message).toBe('The sketch has no line or arc "l9" the arc could be tangent to.');
    expect(sketch()).toBe(before);
  });

  it("refuses a tangent partner that does not end where the arc starts or ends", async () => {
    const { editor } = await open({
      points: [
        { id: "p1", x: 0, y: 0 },
        { id: "p2", x: 10, y: 0 },
      ],
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    });
    const outcome = (await editor.addShape("arc", { center: { x: 0, y: 5 }, start: { x: 5, y: 5 }, end: { x: 0, y: 10 }, tangentTo: "l1" })) as { message: string };
    expect(outcome.message).toBe('The arc must start or end where "l1" ends to be tangent to it.');
  });

  it("is one undo step: undo takes the whole arc away", async () => {
    const { editor, store, sketch } = await open();
    await editor.addShape("arc", { center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 0, y: 10 }, radius: mm(10) });
    expect(store.undo()).toBe(true);
    expect(sketch().arcs ?? []).toEqual([]);
    expect(sketch().points).toEqual([]);
    expect(store.undo()).toBe(false);
  });

  it("never writes an empty list: a sketch without arcs has no arcs key", async () => {
    const { sketch } = await open();
    expect("arcs" in sketch()).toBe(false);
  });
});

describe("polygon shape", () => {
  const sideLengths = (s: SketchData, at: (id: string) => readonly [number, number]) => s.lines.map((l) => dist(at(l.p1), at(l.p2)));

  it("inner: six lines, a construction circle through the corners, corners on it, equal sides, a diameter dimension", async () => {
    const { editor, sketch, at } = await open();
    expect(await editor.addShape("polygon", { mode: "inner", sides: 6, center: { x: 5, y: 5 }, diameter: mm(20), angle: 0 })).toEqual({ ok: true });
    const s = sketch();
    expect(s.lines).toHaveLength(6);
    expect(s.circles).toHaveLength(1);
    expect(s.circles[0]).toMatchObject({ construction: true, radius: 10 });
    // The corners on the circle and the equal sides are ONE constraint of the kind polygon: the circle, then the six sides in chain order.
    expect(kinds(s).filter((k) => k === "pointOnCurve" || k === "equal")).toEqual([]);
    expect(s.constraints.filter((c) => c.kind === "polygon")).toEqual([{ id: expect.any(String), kind: "polygon", refs: [s.circles[0]!.id, ...s.lines.map((l) => l.id)] }]);
    expect(kinds(s).filter((k) => k === "diameter")).toHaveLength(1);
    const dim = s.constraints.find((c) => c.kind === "diameter")!;
    expect(dim).toMatchObject({ refs: [s.circles[0]!.id], value: { value: 20, unit: "mm" }, driving: true });
    // Regular: every side is 2 R sin(pi / n) = R for a hexagon; every corner is R from the centre; the first corner is at angle 0.
    for (const l of sideLengths(s, at)) expect(l).toBeCloseTo(10, 10);
    const centre = at(s.circles[0]!.center);
    expect(centre).toEqual([5, 5]);
    for (const l of s.lines) expect(dist(at(l.p1), centre)).toBeCloseTo(10, 10);
    expect(at(s.lines[0]!.p1)[0]).toBeCloseTo(15, 10);
    expect(at(s.lines[0]!.p1)[1]).toBeCloseTo(5, 10);
    expect(s.steps?.map((x) => x.kind)).toEqual(["polygon"]);
    // The lines are consecutive: each starts where the one before ended.
    s.lines.forEach((l, i) => expect(l.p2).toBe(s.lines[(i + 1) % 6]!.p1));
  });

  it("inner: ties the first corner to an existing point", async () => {
    const { editor, sketch } = await open({ points: [{ id: "p1", x: 10, y: 0 }] });
    await editor.addShape("polygon", { mode: "inner", sides: 5, center: { x: 0, y: 0 }, diameter: mm(20), firstCorner: { snap: "p1" } });
    expect(sketch().lines[0]!.p1).toBe("p1");
  });

  it("outer: the sides touch a construction circle of the given diameter, the corners lie on a larger one, concentric", async () => {
    const { editor, sketch, at } = await open();
    await editor.addShape("polygon", { mode: "outer", sides: 6, center: { x: 0, y: 0 }, diameter: mm(20), angle: 90 });
    const s = sketch();
    expect(s.circles).toHaveLength(2);
    const [through, sized] = s.circles;
    expect(s.circles.every((c) => c.construction)).toBe(true);
    expect(sized!.radius).toBeCloseTo(10, 10);
    expect(through!.radius).toBeCloseTo(10 / Math.cos(Math.PI / 6), 10);
    // They share their centre point (that makes them concentric without a constraint).
    expect(sized!.center).toBe(through!.center);
    // Equal sides, corners on the larger circle, the first side tangent to the smaller one, the diameter on the smaller one.
    expect(kinds(s).filter((k) => k === "pointOnCurve" || k === "equal")).toEqual([]);
    expect(s.constraints.filter((c) => c.kind === "polygon")).toMatchObject([{ refs: [through!.id, ...s.lines.map((l) => l.id)] }]);
    expect(s.constraints.find((c) => c.kind === "tangent")).toMatchObject({ refs: [s.lines[0]!.id, sized!.id] });
    expect(s.constraints.find((c) => c.kind === "diameter")).toMatchObject({ refs: [sized!.id], value: { value: 20 } });
    for (const l of s.lines) expect(dist(at(l.p1), at(through!.center))).toBeCloseTo(through!.radius, 10);
    // The sides are 20 / sqrt(3) long (a hexagon with the apothem 10) and the middle of the first side is at 90 degrees.
    for (const length of sideLengths(s, at)) expect(length).toBeCloseTo(20 / Math.sqrt(3), 10);
    const a = at(s.lines[5]!.p1);
    const b = at(s.lines[5]!.p2);
    expect((a[0] + b[0]) / 2).toBeCloseTo(0, 10);
    expect((a[1] + b[1]) / 2).toBeCloseTo(10, 10);
  });

  it("edge: the polygon stands on the two points, to the left, with the edge length as a dimension", async () => {
    const { editor, sketch, at } = await open();
    await editor.addShape("polygon", { mode: "edge", sides: 4, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, length: mm(10) });
    const s = sketch();
    expect(s.lines).toHaveLength(4);
    expect(s.circles).toHaveLength(1);
    expect(s.circles[0]).toMatchObject({ construction: true });
    expect(at(s.circles[0]!.center)[0]).toBeCloseTo(5, 10);
    expect(at(s.circles[0]!.center)[1]).toBeCloseTo(5, 10);
    expect(at(s.lines[0]!.p1)).toEqual([0, 0]);
    expect(at(s.lines[0]!.p2)).toEqual([10, 0]);
    for (const l of sideLengths(s, at)) expect(l).toBeCloseTo(10, 10);
    expect(kinds(s).filter((k) => k === "distance")).toHaveLength(1);
    expect(s.constraints.find((c) => c.kind === "distance")).toMatchObject({ refs: [s.lines[0]!.id], value: { value: 10 } });
    expect(kinds(s).filter((k) => k === "pointOnCurve" || k === "equal")).toEqual([]);
    expect(s.constraints.filter((c) => c.kind === "polygon")).toMatchObject([{ refs: [s.circles[0]!.id, ...s.lines.map((l) => l.id)] }]);
  });

  it("makes regular polygons of three, four and a hundred sides", async () => {
    for (const n of [3, 4, 100]) {
      const { editor, sketch, at } = await open();
      expect(await editor.addShape("polygon", { mode: "inner", sides: n, center: { x: 0, y: 0 }, diameter: mm(40) })).toEqual({ ok: true });
      const s = sketch();
      expect(s.lines).toHaveLength(n);
      const side = 2 * 20 * Math.sin(Math.PI / n);
      for (const l of sideLengths(s, at)) expect(l).toBeCloseTo(side, 9);
      expect(kinds(s).filter((k) => k === "equal")).toEqual([]);
      const bundle = s.constraints.filter((c) => c.kind === "polygon");
      expect(bundle).toHaveLength(1);
      expect(bundle[0]!.refs).toHaveLength(n + 1);
    }
  });

  it("refuses sides outside 3 to 100, sizes that are no positive length, and an edge without length", async () => {
    const { editor, sketch } = await open();
    const before = sketch();
    const message = async (input: Parameters<typeof editor.addShape<"polygon">>[1]) => ((await editor.addShape("polygon", input)) as { message: string }).message;
    expect(await message({ mode: "inner", sides: 2, center: { x: 0, y: 0 }, diameter: mm(10) })).toBe("A polygon needs 3 to 100 sides, got 2.");
    expect(await message({ mode: "inner", sides: 101, center: { x: 0, y: 0 }, diameter: mm(10) })).toBe("A polygon needs 3 to 100 sides, got 101.");
    expect(await message({ mode: "outer", sides: 3.5, center: { x: 0, y: 0 }, diameter: mm(10) })).toBe("A polygon needs 3 to 100 sides, got 3.5.");
    expect(await message({ mode: "inner", sides: 6, center: { x: 0, y: 0 }, diameter: mm(0) })).toBe("The diameter of a polygon must be a positive length in mm.");
    expect(await message({ mode: "edge", sides: 6, from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, length: mm(5) })).toBe("The two points of a polygon edge must be at different places.");
    expect(await message({ mode: "edge", sides: 6, from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, length: { value: 5, unit: "deg" } })).toBe("The length of a polygon edge must be a positive length in mm.");
    expect(sketch()).toBe(before);
  });

  it("is one undo step", async () => {
    const { editor, store, sketch } = await open();
    await editor.addShape("polygon", { mode: "outer", sides: 8, center: { x: 0, y: 0 }, diameter: mm(30) });
    expect(store.undo()).toBe(true);
    expect(sketch().lines).toEqual([]);
    expect(sketch().circles).toEqual([]);
    expect(sketch().constraints).toEqual([]);
    expect(store.undo()).toBe(false);
  });
});

describe("slot shape", () => {
  const arcsOf = (s: SketchData): SketchArc[] => s.arcs ?? [];

  it("straight: two end arcs, two sides and a centre line, tangent where they meet, equal arcs, the width as a diameter", async () => {
    const { editor, sketch, at } = await open();
    expect(await editor.addShape("slot", { kind: "straight", c1: { x: 0, y: 0 }, c2: { x: 20, y: 0 }, width: mm(8) })).toEqual({ ok: true });
    const s = sketch();
    expect(arcsOf(s)).toHaveLength(2);
    expect(s.lines).toHaveLength(3);
    const axis = s.lines.find((l) => l.role === "centerline")!;
    expect(axis).toMatchObject({ construction: true });
    expect(at(axis.p1)).toEqual([0, 0]);
    expect(at(axis.p2)).toEqual([20, 0]);
    expect(kinds(s).filter((k) => k === "tangent")).toHaveLength(4);
    expect(kinds(s).filter((k) => k === "equal")).toHaveLength(1);
    const [end1, end2] = arcsOf(s);
    expect(s.constraints.find((c) => c.kind === "equal")).toMatchObject({ refs: [end1!.id, end2!.id] });
    expect(s.constraints.find((c) => c.kind === "diameter")).toMatchObject({ refs: [end1!.id], value: { value: 8 } });
    // Each arc is a half circle of radius 4 counter-clockwise from its start to its end, the cap at the first centre on the left side.
    for (const a of arcsOf(s)) {
      const c = at(a.center);
      expect(dist(at(a.start), c)).toBeCloseTo(4, 10);
      expect(dist(at(a.end), c)).toBeCloseTo(4, 10);
      expect(dist(at(a.start), at(a.end))).toBeCloseTo(8, 10);
    }
    expect(at(end1!.start)).toEqual([0, 4]);
    expect(at(end1!.end)).toEqual([0, -4]);
    expect(at(end2!.start)).toEqual([20, -4]);
    expect(at(end2!.end)).toEqual([20, 4]);
    // The sides run between the arcs' end points and are square to the radius there (tangent), 20 long.
    const [left, right] = s.lines.filter((l) => l.role !== "centerline");
    expect(at(left!.p1)).toEqual(at(end1!.start));
    expect(at(left!.p2)).toEqual(at(end2!.end));
    expect(at(right!.p1)).toEqual(at(end1!.end));
    expect(at(right!.p2)).toEqual(at(end2!.start));
    for (const side of [left!, right!]) expect(dist(at(side.p1), at(side.p2))).toBeCloseTo(20, 10);
    expect(s.steps?.map((x) => x.kind)).toEqual(["slot"]);
  });

  it("straight: a slot at an angle keeps its shape; existing cap centres stay those points; a middle is tied to the centre line", async () => {
    const { editor, sketch, at } = await open({ points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 6, y: 8 }, { id: "p3", x: 3, y: 4 }] });
    await editor.addShape("slot", { kind: "straight", c1: { snap: "p1" }, c2: { snap: "p2" }, width: mm(4), middle: { snap: "p3" } });
    const s = sketch();
    const [end1, end2] = arcsOf(s);
    expect(end1!.center).toBe("p1");
    expect(end2!.center).toBe("p2");
    const axis = s.lines.find((l) => l.role === "centerline")!;
    expect(s.constraints.find((c) => c.kind === "midpoint")).toMatchObject({ refs: ["p3", axis.id] });
    // The sides are parallel to the axis (6, 8), 10 long, 2 away from it.
    for (const side of s.lines.filter((l) => l.role !== "centerline")) {
      expect(dist(at(side.p1), at(side.p2))).toBeCloseTo(10, 10);
    }
    expect(dist(at(end1!.start), [0, 0])).toBeCloseTo(2, 10);
  });

  it("arc: four arcs around one centre, tangent in pairs, the width as the diameter of an end arc, no centre arc and no extra equality", async () => {
    const { editor, sketch, at } = await open();
    // Cap centres 10 from the centre at 0 and 90 degrees, 4 wide: outer radius 12, inner radius 8, end arcs of radius 2.
    expect(await editor.addShape("slot", { kind: "arc", center: { x: 0, y: 0 }, cap1: { x: 10, y: 0 }, cap2: { x: 0, y: 10 }, width: mm(4) })).toEqual({ ok: true });
    const s = sketch();
    expect(arcsOf(s)).toHaveLength(4);
    expect(s.lines).toEqual([]);
    expect(kinds(s).filter((k) => k === "tangent")).toHaveLength(4);
    expect(kinds(s)).not.toContain("equal");
    const [outer, inner, cap1, cap2] = arcsOf(s);
    expect(outer!.center).toBe(inner!.center);
    expect(dist(at(outer!.start), [0, 0])).toBeCloseTo(12, 10);
    expect(dist(at(inner!.start), [0, 0])).toBeCloseTo(8, 10);
    expect(s.constraints.filter((c) => c.kind === "tangent").map((c) => (c as { refs: string[] }).refs)).toEqual([
      [outer!.id, cap1!.id],
      [outer!.id, cap2!.id],
      [inner!.id, cap1!.id],
      [inner!.id, cap2!.id],
    ]);
    expect(s.constraints.find((c) => c.kind === "diameter")).toMatchObject({ refs: [cap1!.id], value: { value: 4 } });
    // The end arcs share their end points with the long arcs, are centred on the cap centres and half circles of radius 2.
    expect(cap1!.start).toBe(inner!.start);
    expect(cap1!.end).toBe(outer!.start);
    expect(cap2!.start).toBe(outer!.end);
    expect(cap2!.end).toBe(inner!.end);
    for (const cap of [cap1!, cap2!]) {
      expect(dist(at(cap.start), at(cap.center))).toBeCloseTo(2, 10);
      expect(dist(at(cap.end), at(cap.center))).toBeCloseTo(2, 10);
    }
    // Tangent at the shared points: the cap centre, the shared point and the slot's centre lie on one line.
    const collinear = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    expect(collinear(at(cap1!.center), at(cap1!.end), [0, 0])).toBeCloseTo(0, 10);
    expect(collinear(at(cap2!.center), at(cap2!.start), [0, 0])).toBeCloseTo(0, 10);
  });

  it("refuses what is no slot, with the reason", async () => {
    const { editor, sketch } = await open();
    const before = sketch();
    const message = async (input: Parameters<typeof editor.addShape<"slot">>[1]) => ((await editor.addShape("slot", input)) as { message: string }).message;
    expect(await message({ kind: "straight", c1: { x: 0, y: 0 }, c2: { x: 5, y: 0 }, width: mm(0) })).toBe("The width of a slot must be a positive length in mm.");
    expect(await message({ kind: "straight", c1: { x: 0, y: 0 }, c2: { x: 0, y: 0 }, width: mm(2) })).toBe("The two centres of a slot must be at different places.");
    expect(await message({ kind: "arc", center: { x: 0, y: 0 }, cap1: { x: 10, y: 0 }, cap2: { x: 0, y: 5 }, width: mm(2) })).toBe(
      "The two cap centres of an arc slot must be at the same distance from its centre.",
    );
    expect(await message({ kind: "arc", center: { x: 0, y: 0 }, cap1: { x: 10, y: 0 }, cap2: { x: 0, y: 10 }, width: mm(20) })).toBe(
      "The slot is too wide for its arc: the width must be less than twice the radius of the arc through the cap centres.",
    );
    expect(sketch()).toBe(before);
  });

  it("is one undo step", async () => {
    const { editor, store, sketch } = await open();
    await editor.addShape("slot", { kind: "arc", center: { x: 0, y: 0 }, cap1: { x: 10, y: 0 }, cap2: { x: 0, y: 10 }, width: mm(4) });
    expect(store.undo()).toBe(true);
    expect(sketch().arcs ?? []).toEqual([]);
    expect(store.undo()).toBe(false);
  });
});
