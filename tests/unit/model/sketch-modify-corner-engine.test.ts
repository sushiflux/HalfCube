// Fillet, chamfer and blend against the real native engine: the arcs, lines and splines the modules lay out are held by ordinary constraints (the arc
// tangent to both neighbours and a radius, the chamfer by distances and an angle on the corner point, the blend curve by two tangents), so the
// sketch stays solved, with the degrees of freedom the shapes leave and nothing redundant, and the geometry the solver finds is the one planned.
// Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { curveGeometry, derivativesAt, parameterRange, pointAt } from "../../../app/src/model/curve-pieces.ts";
import { deg, mm, openWith, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

/** A free 20 x 10 rectangle (four lines with their four joints, nothing else). */
const free = (): SketchData => ({
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 20, y: 0 }, { id: "p3", x: 20, y: 10 }, { id: "p4", x: 0, y: 10 }],
  lines: [
    { id: "l1", p1: "p1", p2: "p2", construction: false },
    { id: "l2", p1: "p2", p2: "p3", construction: false },
    { id: "l3", p1: "p3", p2: "p4", construction: false },
    { id: "l4", p1: "p4", p2: "p1", construction: false },
  ],
  circles: [],
  constraints: [
    { id: "k1", kind: "horizontal", refs: ["l1"] },
    { id: "k2", kind: "vertical", refs: ["l2"] },
    { id: "k3", kind: "horizontal", refs: ["l3"] },
    { id: "k4", kind: "vertical", refs: ["l4"] },
  ],
});

/** The same rectangle held in place: the lower left corner on the origin, and the width and the height as dimensions. */
const held = (): SketchData => {
  const s = free();
  s.constraints.push(
    { id: "k5", kind: "coincident", refs: ["p1", "@origin"] },
    { id: "d1", kind: "distance", refs: ["l1"], number: 0, value: mm(20), driving: true, label: { x: 0, y: 5 } },
    { id: "d2", kind: "distance", refs: ["l2"], number: 1, value: mm(10), driving: true, label: { x: 5, y: 0 } },
  );
  return s;
};

describeUnless(skipUnlessNativeRelease, "fillet, chamfer and blend against the real engine", () => {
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
  const corner = { a: "l1", b: "l2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 10 } };
  const dimensionsOf = (s: Opened): Dimension[] => s.now().constraints.filter((c): c is Dimension => "driving" in c);

  it("a fillet of a free rectangle: solved, and the arc is where it was planned; a new radius moves it", async () => {
    const s = await openWith(free(), realLink(engine));
    const dofBefore = s.editor.getView().dof;
    expect(await s.editor.modify("fillet", { corners: [corner], radius: mm(3) })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    const arc = s.now().arcs!.at(-1)!;
    expect(place(s, arc.center)).toEqual([17, 3]);
    expect(place(s, arc.start)).toEqual([17, 0]);
    expect(place(s, arc.end)).toEqual([20, 3]);
    // The corner point is gone and the arc's centre is held by the tangents and the radius: what is free after is what the rectangle left free before.
    expect(view.dof).toBe(dofBefore);
    const radius = dimensionsOf(s).find((d) => d.kind === "radius")!;
    expect(await s.editor.setDimension(radius.id, mm(5))).toEqual({ ok: true });
    // The lines are free to give way, so only the radius is known: the arc is a quarter of a circle of 5 mm, tangent to the horizontal and vertical lines.
    expect(s.editor.getView().status).toBe("solved");
    const c = place(s, arc.center);
    const t1 = place(s, arc.start);
    const t2 = place(s, arc.end);
    expect(Math.hypot(c[0] - t1[0], c[1] - t1[1])).toBeCloseTo(5, 4);
    expect(Math.hypot(c[0] - t2[0], c[1] - t2[1])).toBeCloseTo(5, 4);
    expect(t1[0]).toBeCloseTo(c[0], 4);
    expect(t2[1]).toBeCloseTo(c[1], 4);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a fillet of a held rectangle: still solved; the two lengths fell with the parts of the lines that went, so the size is what is free", async () => {
    const s = await openWith(held(), realLink(engine));
    expect(s.editor.getView().dof).toBe(0);
    expect(await s.editor.modify("fillet", { corners: [corner], radius: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(dimensionsOf(s).map((d) => d.kind)).toEqual(["radius"]);
    // Width and height are free again; the arc itself is held (tangents and radius).
    expect(view.dof).toBe(2);
    const arc = s.now().arcs!.at(-1)!;
    expect(place(s, arc.center)).toEqual([17, 3]);
  });

  it("a fillet of a corner that dimensions between points hold: the corner point stays on both lines, nothing is redundant, the rectangle stays fully held", async () => {
    const sketch = held();
    // The size as distances between the corner points (they hold the corner point), not as the lengths of the lines.
    sketch.constraints = sketch.constraints.filter((c) => c.id !== "d1" && c.id !== "d2");
    sketch.constraints.push(
      { id: "d1", kind: "distance", refs: ["p1", "p2"], number: 0, value: mm(20), driving: true, label: { x: 0, y: 5 } },
      { id: "d2", kind: "distance", refs: ["p2", "p3"], number: 1, value: mm(10), driving: true, label: { x: 5, y: 0 } },
    );
    const s = await openWith(sketch, realLink(engine));
    expect(s.editor.getView().dof).toBe(0);
    expect(await s.editor.modify("fillet", { corners: [corner], radius: mm(3) })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(0);
    expect(place(s, "p2")).toEqual([20, 0]);
    expect(s.now().constraints.filter((c) => c.kind === "pointOnCurve").map((c) => c.refs)).toEqual([["p2", "l1"], ["p2", "l2"]]);
    const arc = s.now().arcs!.at(-1)!;
    expect(place(s, arc.center)).toEqual([17, 3]);
  });

  it("four corners in one go: solved, one radius and three equal arcs", async () => {
    const s = await openWith(free(), realLink(engine));
    const four = [
      { a: "l1", b: "l2", pickA: { x: 0, y: 0 }, pickB: { x: 20, y: 10 } },
      { a: "l2", b: "l3", pickA: { x: 20, y: 0 }, pickB: { x: 0, y: 10 } },
      { a: "l3", b: "l4", pickA: { x: 20, y: 10 }, pickB: { x: 0, y: 0 } },
      { a: "l4", b: "l1", pickA: { x: 0, y: 10 }, pickB: { x: 20, y: 0 } },
    ];
    expect(await s.editor.modify("fillet", { corners: four, radius: mm(3) })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(s.now().arcs).toHaveLength(4);
    const radius = dimensionsOf(s).find((d) => d.kind === "radius")!;
    expect(await s.editor.setDimension(radius.id, mm(2))).toEqual({ ok: true });
    for (const arc of s.now().arcs!) {
      const c = place(s, arc.center);
      const t = place(s, arc.start);
      expect(Math.hypot(c[0] - t[0], c[1] - t[1])).toBeCloseTo(2, 5);
    }
  });

  it("a fillet between a line and an arc: solved, tangent at both touch points", async () => {
    const sketch: SketchData = {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 20, y: 0 }, { id: "c", x: 30, y: 0 }, { id: "t", x: 30, y: 10 }],
      lines: [{ id: "ln", p1: "a", p2: "b", construction: false }],
      circles: [],
      arcs: [{ id: "ar", center: "c", start: "t", end: "b", construction: false }],
      constraints: [{ id: "k1", kind: "horizontal", refs: ["ln"] }],
    };
    const s = await openWith(sketch, realLink(engine));
    expect(await s.editor.modify("fillet", { corners: [{ a: "ln", b: "ar", pickA: { x: 0, y: 0 }, pickB: { x: 30, y: 10 } }], radius: mm(3) })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    const round = s.now().arcs!.at(-1)!;
    expect(place(s, round.center)[0]).toBeCloseTo(17.351, 3);
    expect(place(s, round.center)[1]).toBeCloseTo(3, 4);
  });

  it("a fillet between a line and a spline (found by Newton's method): solved, the circle touches both", async () => {
    const sketch: SketchData = {
      points: [
        { id: "a", x: 0, y: -15 },
        { id: "b", x: 0, y: 0 },
        { id: "s1", x: 10, y: 5 },
        { id: "s2", x: 20, y: 0 },
        { id: "s3", x: 30, y: 5 },
      ],
      lines: [{ id: "ln", p1: "a", p2: "b", construction: false }],
      circles: [],
      splines: [{ id: "sp", degree: 3, poles: ["b", "s1", "s2", "s3"], knots: [0, 1], mults: [4, 4], construction: false }],
      constraints: [{ id: "k1", kind: "vertical", refs: ["ln"] }],
    };
    const s = await openWith(sketch, realLink(engine));
    expect(await s.editor.modify("fillet", { corners: [{ a: "ln", b: "sp", pickA: { x: 0, y: -15 }, pickB: { x: 30, y: 5 } }], radius: mm(2) })).toEqual({ ok: true });
    expect(s.editor.getView().status).toBe("solved");
    const round = s.now().arcs!.at(-1)!;
    const c = place(s, round.center);
    const t = place(s, round.start);
    expect(Math.hypot(c[0] - t[0], c[1] - t[1])).toBeCloseTo(2, 4);
  });

  it("a fillet at a fit point spline keeps the form of the part that stays: the cut end is marked, so the solver does not bend it to a natural end", async () => {
    const sketch: SketchData = {
      points: [{ id: "a", x: 0, y: -15 }, { id: "b", x: 0, y: 0 }],
      lines: [{ id: "ln", p1: "a", p2: "b", construction: false }],
      circles: [],
      constraints: [{ id: "k1", kind: "vertical", refs: ["ln"] }],
    };
    const s = await openWith(sketch, realLink(engine));
    const made = await s.editor.addShape("spline", { kind: "fit", points: [{ snap: "b" }, { x: 12, y: 8 }, { x: 25, y: -2 }, { x: 40, y: 6 }] });
    expect(made).toEqual({ ok: true });
    const id = s.now().splines!.at(-1)!.id;
    const view0 = s.editor.getView();
    const before = curveGeometry(view0, id)!;
    expect(await s.editor.modify("fillet", { corners: [{ a: "ln", b: id, pickA: { x: 0, y: -15 }, pickB: { x: 40, y: 6 } }], radius: mm(2) })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    const sp = s.now().splines!.find((n) => n.id === id)!;
    expect(sp.startTangent).toBe("cut");
    const after = curveGeometry(view, id)!;
    // Same parameters, same points: the piece is the exact part of the old curve, to the solver's accuracy.
    const [lo, hi] = [parameterRange(after).lo, parameterRange(after).hi];
    expect(lo).toBeGreaterThan(parameterRange(before).lo);
    for (let i = 0; i <= 20; i += 1) {
      const t = lo + ((hi - lo) * i) / 20;
      const p = pointAt(before, t);
      const q = pointAt(after, t);
      expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(1e-6);
    }
    expect(derivativesAt(after, lo)[1]).toBeDefined();
  });

  it("a chamfer with equal legs of a held rectangle: solved, the legs follow one value", async () => {
    const s = await openWith(held(), realLink(engine));
    expect(await s.editor.modify("chamfer", { corners: [corner], mode: "equal", distance: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    // The lengths of the two lines fell with their ends; width and height are free again.
    expect(view.dof).toBe(2);
    const cut = s.now().lines.at(-1)!;
    expect(place(s, cut.p1)).toEqual([17, 0]);
    expect(place(s, cut.p2)).toEqual([20, 3]);
    const first = dimensionsOf(s).find((d) => d.kind === "distance" && d.refs[0] === "p2")!;
    expect(await s.editor.setDimension(first.id, mm(4))).toEqual({ ok: true });
    // Both legs are 4 mm from the corner point now (the second one follows the first; the corner point itself is free to move with the size).
    const corner_ = place(s, "p2");
    for (const end of [cut.p1, cut.p2]) {
      const e = place(s, end);
      expect(Math.hypot(e[0] - corner_[0], e[1] - corner_[1])).toBeCloseTo(4, 4);
    }
    expect(s.editor.getView().dof).toBe(2);
  });

  it("a chamfer with two legs: each leg has its own value", async () => {
    const s = await openWith(held(), realLink(engine));
    expect(await s.editor.modify("chamfer", { corners: [corner], mode: "twoDist", distance: mm(2), distance2: mm(3) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(2);
    const cut = s.now().lines.at(-1)!;
    expect(place(s, cut.p1)).toEqual([18, 0]);
    expect(place(s, cut.p2)).toEqual([20, 3]);
  });

  it("a chamfer with a leg and an angle: the angle dimension holds the chamfer, and a new angle moves it", async () => {
    const s = await openWith(held(), realLink(engine));
    expect(await s.editor.modify("chamfer", { corners: [corner], mode: "distAngle", distance: mm(4), angle: deg(45) })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(2);
    const cut = s.now().lines.at(-1)!;
    expect(place(s, cut.p2)).toEqual([20, 4]);
    const angle = dimensionsOf(s).find((d) => d.kind === "angle")!;
    expect(await s.editor.setDimension(angle.id, deg(30))).toEqual({ ok: true });
    // The first leg stays 4 mm; the second is 4 sin 30 / sin 120 mm long.
    const corner_ = place(s, "p2");
    const first = place(s, cut.p1);
    const second = place(s, cut.p2);
    expect(Math.hypot(first[0] - corner_[0], first[1] - corner_[1])).toBeCloseTo(4, 4);
    expect(Math.hypot(second[0] - corner_[0], second[1] - corner_[1])).toBeCloseTo((4 * Math.sin(Math.PI / 6)) / Math.sin((2 * Math.PI) / 3), 4);
    expect(s.editor.getView().dof).toBe(2);
  });

  it("a blend curve between two lines: solved, tangent to both, two degrees of freedom left (the two inner poles slide on the tangents)", async () => {
    const sketch: SketchData = {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 10, y: 0 }, { id: "c", x: 20, y: 10 }, { id: "d", x: 30, y: 10 }],
      lines: [
        { id: "l1", p1: "a", p2: "b", construction: false },
        { id: "l2", p1: "c", p2: "d", construction: false },
      ],
      circles: [],
      constraints: [
        { id: "k1", kind: "fix", refs: ["l1"] },
        { id: "k2", kind: "fix", refs: ["l2"] },
      ],
    };
    const s = await openWith(sketch, realLink(engine));
    expect(s.editor.getView().dof).toBe(0);
    expect(await s.editor.modify("blend", { a: "l1", endA: "end", b: "l2", endB: "start" })).toEqual({ ok: true });
    const view = s.editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(2);
    const spline = s.now().splines!.at(-1)!;
    // The inner poles stay on the tangents of the lines.
    expect(place(s, spline.poles[1]!)[1]).toBeCloseTo(0, 5);
    expect(place(s, spline.poles[2]!)[1]).toBeCloseTo(10, 5);
  });
});
