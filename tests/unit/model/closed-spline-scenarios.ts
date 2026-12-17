// What a closed spline has to survive, as one list of tests that runs against the stand-in of the solver and against the native engine.
import { describe, expect, it } from "vitest";
import type { SketchData, SketchSpline } from "../../../app/src/document/types.ts";
import { isRegularFit } from "../../../app/src/model/sketch-shapes/spline.ts";
import { evaluateSpline, fitResidual, type SplineData, type Vec } from "../../../app/src/model/spline-math.ts";
import { congruenceProblems, mirrorAtL9, mirrorLineSketch, mirrorX, mm, poleDistance, splineOf, type Opened } from "./copy-fixture.ts";

export const EMPTY: SketchData = { points: [], lines: [], circles: [], constraints: [] };
export const LOOP: Vec[] = [{ x: 10, y: 0 }, { x: 50, y: -6 }, { x: 65, y: 30 }, { x: 30, y: 42 }, { x: 4, y: 25 }];

type Kind = "fit" | "control";

async function add(s: Opened, input: Parameters<typeof s.editor.addShape<"spline">>[1]): Promise<string> {
  const before = new Set((s.now().splines ?? []).map((n) => n.id));
  const out = await s.editor.addShape("spline", input);
  if (!out.ok) throw new Error(`The spline was refused: ${JSON.stringify(out)}`);
  return s.now().splines!.find((n) => !before.has(n.id))!.id;
}
export const addClosed = (s: Opened, kind: Kind, points: Vec[] = LOOP): Promise<string> => add(s, { kind, points, closed: true });
export const addOpen = (s: Opened, kind: Kind, points: Vec[] = LOOP): Promise<string> => add(s, { kind, points });

export function dataOf(sk: SketchData, n: SketchSpline): SplineData {
  const poles = n.poles.map((id) => sk.points.find((p) => p.id === id)!);
  return { degree: n.degree, poles, knots: n.knots, mults: n.mults, ...(n.periodic ? { periodic: true } : {}) };
}

/** How much place, direction and curvature differ between the two sides of the seam (the largest of the three). */
export function seamJump(data: SplineData): number {
  const side = (u: number) => {
    const [p, d1, d2] = evaluateSpline(data, u);
    const speed = Math.hypot(d1!.x, d1!.y);
    return [p!.x, p!.y, d1!.x / speed, d1!.y / speed, (d1!.x * d2!.y - d1!.y * d2!.x) / speed ** 3];
  };
  const [a, b] = [side(data.knots[0]!), side(data.knots[data.knots.length - 1]!)];
  return Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
}

/** A closed spline as the document has to hold it: no point twice among its own, smooth at the seam, through its fit points. */
export function expectClosed(sk: SketchData, id: string, points: number): void {
  const n = splineOf(sk, id);
  expect(n.periodic).toBe(true);
  expect(n.poles).toHaveLength(points);
  expect(new Set(n.poles).size).toBe(points);
  expect(n.startTangent ?? n.endTangent).toBeUndefined();
  const data = dataOf(sk, n);
  expect(seamJump(data)).toBeLessThan(1e-6);
  // A control point spline has no fit points; its poles are its points.
  const fit = n.fit ?? [];
  expect([isRegularFit(n), new Set(fit.map((f) => f.point)).size]).toEqual(n.fit ? [true, points] : [false, 0]);
  expect(fitResidual(data, fit.map((f) => ({ point: sk.points.find((p) => p.id === f.point)!, knot: f.knot })))).toBeLessThan(1e-5);
}

/** Every point of the sketch is used by something: nothing is left over from a change. */
function expectNoLoosePoints(sk: SketchData): void {
  const used = new Set([...(sk.splines ?? []).flatMap((n) => [...n.poles, ...(n.fit ?? []).map((f) => f.point)]), ...sk.lines.flatMap((l) => [l.p1, l.p2])]);
  expect(sk.points.filter((p) => !used.has(p.id))).toEqual([]);
}

export function closedSplineScenarios(title: string, opener: () => (sketch: SketchData) => Promise<Opened>): void {
  const open = (sketch: SketchData = EMPTY): Promise<Opened> => opener()(sketch);

  describe(`${title}`, () => {
    it.each([["fit", 3], ["fit", 5], ["control", 3], ["control", 5]] as const)("a closed %s spline over %i points", async (kind, n) => {
      const s = await open();
      const id = await addClosed(s, kind, LOOP.slice(0, n));
      expectClosed(s.now(), id, n);
      expect(s.now().constraints).toEqual([]);
      expectNoLoosePoints(s.now());
    });

    it("needs three points", async () => {
      const s = await open();
      for (const kind of ["fit", "control"] as const) expect(await s.editor.addShape("spline", { kind, points: LOOP.slice(0, 2), closed: true })).toMatchObject({ ok: false, code: "splineFewClosed", params: { min: 3, got: 2 } });
    });

    it.each([["fit", 0], ["fit", 2], ["fit", 4], ["control", 0], ["control", 4]] as const)("%s: without point %i it goes on closed over the others", async (kind, which) => {
      const s = await open();
      const id = await addClosed(s, kind);
      const n = splineOf(s.now(), id);
      const ids = n.fit ? n.fit.slice(0, -1).map((f) => f.point) : [...n.poles];
      const places = new Map(s.now().points.map((p) => [p.id, p]));
      expect(await s.editor.remove([ids[which]!])).toMatchObject({ ok: true });
      expectClosed(s.now(), id, 4);
      expectNoLoosePoints(s.now());
      for (const p of ids.filter((_, i) => i !== which)) expect(Math.hypot(s.now().points.find((q) => q.id === p)!.x - places.get(p)!.x, s.now().points.find((q) => q.id === p)!.y - places.get(p)!.y)).toBeLessThan(1e-6);
    });

    it("goes whole when fewer than three points are left", async () => {
      const s = await open();
      const id = await addClosed(s, "fit", LOOP.slice(0, 3));
      expect(await s.editor.remove([splineOf(s.now(), id).fit![1]!.point])).toMatchObject({ ok: true });
      expect(s.now().splines ?? []).toEqual([]);
    });

    it.each(["fit", "control"] as const)("closing and opening a %s spline keeps its id and its points; each is one undo step", async (kind) => {
      const s = await open();
      const id = await addOpen(s, kind);
      const start = s.now();
      const placed = (sk: SketchData) => (splineOf(sk, id).fit ? [...new Set(splineOf(sk, id).fit!.map((f) => f.point))] : splineOf(sk, id).poles);
      expect(await s.editor.modify("spline-close", { id, closed: true })).toEqual({ ok: true });
      expectClosed(s.now(), id, 5);
      expectNoLoosePoints(s.now());
      expect(placed(s.now())).toEqual(placed(start));
      const closed = s.now();
      expect(await s.editor.modify("spline-close", { id, closed: false })).toEqual({ ok: true });
      const n = splineOf(s.now(), id);
      expect(n.periodic).toBeUndefined();
      expect(placed(s.now())).toEqual(placed(start));
      expect([n.poles.length, n.mults]).toEqual([splineOf(start, id).poles.length, splineOf(start, id).mults]);
      expectNoLoosePoints(s.now());
      s.store.undo();
      expect(s.now()).toEqual(closed);
      s.store.undo();
      expect(s.now()).toEqual(start);
    });

    it.each(["fit", "control"] as const)("ends of a %s spline that are joined become one point, and what hung on the last one hangs on the first", async (kind) => {
      const s = await open();
      const id = await addOpen(s, kind, [...LOOP, { x: LOOP[0]!.x + 1, y: LOOP[0]!.y + 1 }]);
      const n = splineOf(s.now(), id);
      const [first, last] = [n.poles[0]!, n.poles[n.poles.length - 1]!];
      expect(await s.editor.addLine({ snap: last }, { x: 10, y: -40 })).toMatchObject({ ok: true });
      expect(await s.editor.addConstraint("coincident", [first, last])).toMatchObject({ ok: true });
      expect(await s.editor.modify("spline-close", { id, closed: true })).toEqual({ ok: true });
      expectClosed(s.now(), id, 5);
      expect(s.now().points.some((p) => p.id === last)).toBe(false);
      expect(s.now().lines[0]!.p1).toBe(first);
      expect(s.now().constraints.filter((c) => c.kind === "coincident")).toEqual([]);
      expectNoLoosePoints(s.now());
    });

    it("closing lets a tangent of an end go and says so", async () => {
      const s = await open();
      const id = await addOpen(s, "fit");
      const n = splineOf(s.now(), id);
      expect(await s.editor.addLine({ snap: n.poles[0]! }, { x: -20, y: -18 })).toMatchObject({ ok: true });
      const line = s.now().lines[0]!.id;
      expect(await s.editor.addConstraint("tangent", [line, id])).toMatchObject({ ok: true });
      const out = await s.editor.modify("spline-close", { id, closed: true });
      expect(out).toMatchObject({ ok: true, notes: [{ kind: "dropped", items: [{ what: "constraint", kind: "tangent" }] }] });
      expect(s.now().constraints.filter((c) => c.kind === "tangent")).toEqual([]);
      expectClosed(s.now(), id, 5);
    });

    it("a mirror image of a closed spline is closed, and both are opened and closed together", async () => {
      const s = await open(mirrorLineSketch());
      const id = await addClosed(s, "fit");
      await mirrorAtL9(s, [id]);
      const copy = s.now().splines!.find((n) => n.id !== id)!.id;
      expectClosed(s.now(), copy, 5);
      expect(congruenceProblems(s.now(), id, copy)).toEqual([]);
      expect(poleDistance(s.now(), id, copy, mirrorX)).toBeLessThan(1e-6);
      expect(await s.editor.remove([splineOf(s.now(), copy).fit![0]!.point])).toMatchObject({ ok: true });
      expectClosed(s.now(), id, 4);
      expectClosed(s.now(), copy, 4);
      expect(await s.editor.modify("spline-close", { id: copy, closed: false })).toMatchObject({ ok: true });
      expect(s.now().splines!.map((n) => n.periodic)).toEqual([undefined, undefined]);
      expect(congruenceProblems(s.now(), id, copy)).toEqual([]);
      expect(await s.editor.modify("spline-close", { id, closed: true })).toMatchObject({ ok: true });
      expect(poleDistance(s.now(), id, copy, mirrorX)).toBeLessThan(1e-6);
    });

    it("a closed spline that is its own mirror image gets no second one on top of it", async () => {
      const s = await open(mirrorLineSketch());
      await addClosed(s, "fit", [{ x: 0, y: -20 }, { x: 30, y: 0 }, { x: 0, y: 25 }, { x: -30, y: 0 }]);
      expect(await s.editor.addShape("mirror", { sources: [s.now().splines![0]!.id], axis: "l9" })).toMatchObject({ ok: false, code: "mirrorNothing" });
      // Moved to the side it has an image of its own.
      await addClosed(s, "fit");
      await mirrorAtL9(s, [s.now().splines![1]!.id]);
      expect(s.now().splines).toHaveLength(3);
    });

    it("pattern copies of a closed spline are closed too", async () => {
      const s = await open();
      const id = await addClosed(s, "control");
      expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [id], count1: 3, spacing1: mm(100) })).toMatchObject({ ok: true });
      for (const n of s.now().splines!) expectClosed(s.now(), n.id, 5);
      expect(await s.editor.modify("spline-close", { id, closed: false })).toMatchObject({ ok: true });
      expect(s.now().splines!.map((n) => n.periodic)).toEqual([undefined, undefined, undefined]);
    });
  });
}
