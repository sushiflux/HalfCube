// The offset against the real native engine: the copies the module lays out are solved by the offset dimension (sketch_relations.cpp, planOffset):
// the sketch stays solved with no free degree of freedom, the copies lie on the side they were made on, and changing the value moves the copies.
// Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

/** A 20 x 10 rectangle; its bottom and top line are fixed, which holds all four corners. */
const rectangle = (): SketchData => ({
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 20, y: 0 }, { id: "p3", x: 20, y: 10 }, { id: "p4", x: 0, y: 10 }],
  lines: [
    { id: "l1", p1: "p1", p2: "p2", construction: false },
    { id: "l2", p1: "p2", p2: "p3", construction: false },
    { id: "l3", p1: "p3", p2: "p4", construction: false },
    { id: "l4", p1: "p4", p2: "p1", construction: false },
  ],
  circles: [],
  constraints: [
    { id: "k1", kind: "fix", refs: ["l1"] },
    { id: "k2", kind: "fix", refs: ["l3"] },
  ],
});

/** A slot: lines y = -5 and y = 5 from x 0 to 20 and the half circles about (20, 0) and (0, 0); the four joint points are fixed and each arc is tangent to a line. */
const slot = (): SketchData => ({
  points: [{ id: "a", x: 0, y: -5 }, { id: "b", x: 20, y: -5 }, { id: "c", x: 20, y: 5 }, { id: "e", x: 0, y: 5 }, { id: "mr", x: 20, y: 0 }, { id: "ml", x: 0, y: 0 }],
  lines: [
    { id: "bottom", p1: "a", p2: "b", construction: false },
    { id: "top", p1: "c", p2: "e", construction: false },
  ],
  circles: [],
  arcs: [
    { id: "right", center: "mr", start: "b", end: "c", construction: false },
    { id: "left", center: "ml", start: "e", end: "a", construction: false },
  ],
  constraints: [
    { id: "k1", kind: "fix", refs: ["a"] },
    { id: "k2", kind: "fix", refs: ["b"] },
    { id: "k3", kind: "fix", refs: ["c"] },
    { id: "k4", kind: "fix", refs: ["e"] },
    { id: "k5", kind: "tangent", refs: ["bottom", "right"] },
    { id: "k6", kind: "tangent", refs: ["top", "left"] },
  ],
});

describeUnless(skipUnlessNativeRelease, "the offset against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const place = (s: Opened, id: string): [number, number] => {
    const p = s.editor.getView().points.find((q) => q.id === id)!;
    return [Math.round(p.x * 1e5) / 1e5 + 0, Math.round(p.y * 1e5) / 1e5 + 0];
  };
  const offsetId = (s: Opened): string => s.now().constraints.find((c) => c.kind === "offset")!.id;

  it("a rectangle outside: solved with nothing free, and a new value moves the copies from 3 to 5 mm", async () => {
    const s = await openWith(rectangle(), realLink(engine));
    expect(await s.editor.modify("offset", { curve: "l2", distance: mm(3), toward: { x: 30, y: 5 } })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(0);
    const copies = s.now().lines.slice(4);
    expect(copies.map((l) => place(s, l.p1))).toEqual([[23, -3], [23, 13], [-3, 13], [-3, -3]]);
    expect(await s.editor.setDimension(offsetId(s), mm(5))).toEqual({ ok: true });
    expect(s.editor.getView().dof).toBe(0);
    expect(copies.map((l) => place(s, l.p1))).toEqual([[25, -5], [25, 15], [-5, 15], [-5, -5]]);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a rectangle inside: the copies lie inside and follow a new value", async () => {
    const s = await openWith(rectangle(), realLink(engine));
    expect(await s.editor.modify("offset", { curve: "l1", distance: mm(2), toward: { x: 10, y: 5 } })).toEqual({ ok: true });
    expect(s.editor.getView().dof).toBe(0);
    const copies = s.now().lines.slice(4);
    expect(copies.map((l) => place(s, l.p1))).toEqual([[2, 2], [18, 2], [18, 8], [2, 8]]);
    expect(await s.editor.setDimension(offsetId(s), mm(4))).toEqual({ ok: true });
    expect(copies.map((l) => place(s, l.p1))).toEqual([[4, 4], [16, 4], [16, 6], [4, 6]]);
  });

  it("a slot outside: four tangent joints, solved with nothing free, the arcs larger about their own centres", async () => {
    const s = await openWith(slot(), realLink(engine));
    expect(s.editor.getView().dof).toBe(0);
    expect(await s.editor.modify("offset", { curve: "bottom", distance: mm(3), toward: { x: 10, y: -20 } })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(0);
    const arcs = s.now().arcs!.slice(2);
    expect(arcs.map((a) => a.center)).toEqual(["mr", "ml"]);
    expect(arcs.map((a) => place(s, a.start))).toEqual([[20, -8], [0, 8]]);
    expect(await s.editor.setDimension(offsetId(s), mm(5))).toEqual({ ok: true });
    expect(arcs.map((a) => place(s, a.start))).toEqual([[20, -10], [0, 10]]);
    expect(s.editor.getView().dof).toBe(0);
  });

  it("a slot inside by less than its radius: the copy lies inside", async () => {
    const s = await openWith(slot(), realLink(engine));
    expect(await s.editor.modify("offset", { curve: "bottom", distance: mm(2), toward: { x: 10, y: 0 } })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    expect(s.editor.getView().dof).toBe(0);
    const arcs = s.now().arcs!.slice(2);
    expect(arcs.map((a) => place(s, a.start))).toEqual([[20, -3], [0, 3]]);
  });

  it("an open chain of a line and its tangent arc, and a circle", async () => {
    const sketch: SketchData = {
      points: [{ id: "p0", x: 0, y: 0 }, { id: "pj", x: 10, y: 0 }, { id: "pe", x: 10, y: 10 }, { id: "m", x: 10, y: 5 }, { id: "o", x: 40, y: 0 }],
      lines: [{ id: "line", p1: "p0", p2: "pj", construction: false }],
      circles: [{ id: "c1", center: "o", radius: 5, construction: false }],
      arcs: [{ id: "arc", center: "m", start: "pj", end: "pe", construction: false }],
      constraints: [
        { id: "k1", kind: "fix", refs: ["p0"] },
        { id: "k2", kind: "fix", refs: ["pj"] },
        { id: "k3", kind: "fix", refs: ["pe"] },
        { id: "k4", kind: "tangent", refs: ["line", "arc"] },
        { id: "k5", kind: "fix", refs: ["c1"] },
      ],
    };
    const s = await openWith(sketch, realLink(engine));
    expect(await s.editor.modify("offset", { curve: "line", distance: mm(2), toward: { x: 5, y: 3 } })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    expect(s.editor.getView().dof).toBe(0);
    const copy = s.now().arcs!.at(-1)!;
    expect(place(s, copy.start)).toEqual([10, 2]);
    expect(place(s, copy.end)).toEqual([10, 8]);
    expect(await s.editor.modify("offset", { curve: "c1", distance: mm(3), toward: { x: 60, y: 0 } })).toEqual({ ok: true });
    expect(s.now().circles.at(-1)).toMatchObject({ center: "o" });
    expect(s.editor.getView().status).toBe("solved");
    expect(engine.schemaErrors).toEqual([]);
  });

  // A value larger than the room a copy has would turn the copy over; the engine refuses it as a conflict naming the offset dimension, so the
  // edit is not taken over and the copies stay where they were.
  const refusedValue = async (s: Opened, value: number): Promise<void> => {
    const before = s.now();
    const outcome = await s.editor.setDimension(offsetId(s), mm(value));
    expect(outcome).toMatchObject({ ok: false, reason: "rejected", conflicting: [offsetId(s)], problem: { code: "sketch_conflicting", refs: [offsetId(s)] } });
    expect(s.now()).toEqual(before);
    expect(s.editor.getView().status).toBe("solved");
  };

  it("a rectangle inside: a value wider than the shape is refused naming the offset, the copies stay", async () => {
    const s = await openWith(rectangle(), realLink(engine));
    expect(await s.editor.modify("offset", { curve: "l1", distance: mm(2), toward: { x: 10, y: 5 } })).toEqual({ ok: true });
    const copies = s.now().lines.slice(4);
    await refusedValue(s, 6);
    expect(copies.map((l) => place(s, l.p1))).toEqual([[2, 2], [18, 2], [18, 8], [2, 8]]);
    expect(await s.editor.setDimension(offsetId(s), mm(4))).toEqual({ ok: true });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a circle and a slot inside: a value of their radius or more is refused naming the offset, never a negative radius", async () => {
    const circle: SketchData = {
      points: [{ id: "o", x: 0, y: 0 }],
      lines: [],
      circles: [{ id: "c1", center: "o", radius: 5, construction: false }],
      constraints: [{ id: "k1", kind: "fix", refs: ["c1"] }],
    };
    const s = await openWith(circle, realLink(engine));
    expect(await s.editor.modify("offset", { curve: "c1", distance: mm(3), toward: { x: 1, y: 0 } })).toEqual({ ok: true });
    await refusedValue(s, 6);
    await refusedValue(s, 5);
    expect(s.now().circles.at(-1)!.radius).toBeCloseTo(2, 9);
    const slotted = await openWith(slot(), realLink(engine));
    expect(await slotted.editor.modify("offset", { curve: "bottom", distance: mm(2), toward: { x: 10, y: 0 } })).toEqual({ ok: true });
    await refusedValue(slotted, 6);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a straight spline: the engine's approximation has degree 2, and the fixed copy is taken over", async () => {
    const sketch: SketchData = {
      points: [{ id: "s0", x: 0, y: 0 }, { id: "s1", x: 5, y: 0 }, { id: "s2", x: 10, y: 0 }, { id: "s3", x: 15, y: 0 }, { id: "s4", x: 20, y: 0 }],
      lines: [],
      circles: [],
      splines: [{ id: "n1", degree: 2, poles: ["s0", "s1", "s2", "s3", "s4"], knots: [0, 1, 2], mults: [3, 2, 3], construction: false }],
      constraints: [],
    };
    const s = await openWith(sketch, realLink(engine));
    const fit = await s.editor.curveOps({ op: "offsetApprox", curve: "n1", distance: 1, tolerance: 0.001 });
    if (!fit.ok) throw new Error(`no approximation: ${JSON.stringify(fit)}`);
    expect(fit.value.degree).toBe(2);
    expect(fit.value.poles.every((p) => Math.abs(p.y - 1) < 1e-12)).toBe(true);
    expect(await s.editor.modify("offset", { curve: "n1", distance: mm(1), toward: { x: 10, y: 5 }, approx: { n1: fit.value } })).toEqual({ ok: true });
    expect(s.now().splines!.at(-1)).toMatchObject({ degree: 2 });
    expect(s.editor.getView().status).toBe("solved");
    expect(engine.schemaErrors).toEqual([]);
  });
});
