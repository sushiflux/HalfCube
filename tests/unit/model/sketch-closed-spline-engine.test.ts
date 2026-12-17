// The scenarios of closed-spline-scenarios.ts against the real native engine: the solver takes every closed spline the application writes, keeps it
// smooth, and finds its area. Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closedOffset } from "../../../app/src/model/closed-offset.ts";
import { breakPieces, cutsOf, trimPieces } from "../../../app/src/model/curve-cuts.ts";
import { curveGeometry, nearestParameter, parameterRange, pointAt, type CurveGeom } from "../../../app/src/model/curve-pieces.ts";
import { splineCloseChoice } from "../../../app/src/model/sketch-modify/spline-close.ts";
import { evaluateSpline } from "../../../app/src/model/spline-math.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { addClosed, closedSplineScenarios, dataOf, EMPTY, expectClosed, LOOP, seamJump } from "./closed-spline-scenarios.ts";
import { mm, openWith, splineOf, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

describeUnless(skipUnlessNativeRelease, "closed splines against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(() => engine.client.stop());

  closedSplineScenarios("the scenarios", () => (sketch) => openWith(sketch, realLink(engine)));

  describe("what only the solver can say", () => {
    it.each(["fit", "control"] as const)("one area inside a closed %s spline, without its points being an end", async (kind) => {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, kind);
      const view = s.editor.getView();
      expect(view.profiles).toHaveLength(1);
      expect(view.profiles[0]!.area).toBeGreaterThan(100);
      expect(splineOf(s.now(), id).periodic).toBe(true);
    });

    it.each([0, 2])("dragging fit point %i keeps the curve closed and smooth, through all its points", async (which) => {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, "fit");
      const point = splineOf(s.now(), id).fit![which]!.point;
      const from = s.now().points.find((p) => p.id === point)!;
      const drag = s.editor.beginDrag([point]);
      drag.moveTo(from.x + 6, from.y + 9);
      expect(await drag.end()).toMatchObject({ ok: true });
      const n = splineOf(s.now(), id);
      const at = s.now().points.find((p) => p.id === point)!;
      expect(Math.hypot(at.x - from.x - 6, at.y - from.y - 9)).toBeLessThan(1e-3);
      const data = dataOf(s.now(), n);
      for (const f of n.fit!) {
        const p = s.now().points.find((q) => q.id === f.point)!;
        const c = evaluateSpline(data, n.knots[f.knot]!, 0)[0]!;
        expect(Math.hypot(c.x - p.x, c.y - p.y)).toBeLessThan(1e-5);
      }
      expect(seamJump(data)).toBeLessThan(1e-6);
    });

    it("a dimension between two fit points drives the curve, and undo takes it back", async () => {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, "fit");
      const [a, b] = splineOf(s.now(), id).fit!.map((f) => f.point);
      const before = s.now();
      expect(await s.editor.addDimension("distance", [a!, b!], mm(60), { x: 20, y: -12 })).toMatchObject({ ok: true });
      const at = (p: string) => s.now().points.find((q) => q.id === p)!;
      expect(Math.hypot(at(a!).x - at(b!).x, at(a!).y - at(b!).y)).toBeCloseTo(60, 6);
      expect(seamJump(dataOf(s.now(), splineOf(s.now(), id)))).toBeLessThan(1e-6);
      s.store.undo();
      expect(s.now()).toEqual(before);
    });

    it("a point on the closed curve stays on it when the curve changes", async () => {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, "fit");
      expect(await s.editor.addLine({ x: 22, y: 41, onCurve: id }, { x: 20, y: 80 })).toMatchObject({ ok: true });
      const [a, b] = splineOf(s.now(), id).fit!.map((f) => f.point);
      expect(await s.editor.addDimension("distance", [a!, b!], mm(50), { x: 20, y: -12 })).toMatchObject({ ok: true });
      const on = s.now().points.find((p) => p.id === s.now().lines[0]!.p1)!;
      expect(nearestParameter(curveGeometry(s.now(), id)!, [on.x, on.y]).distance).toBeLessThan(1e-5);
    });

    it.each([2, -3, 8])("the offset copy at %d mm is a closed spline, close to the exact offset, and bounds an area", async (distance) => {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, "fit");
      const geometry = curveGeometry(s.now(), id)!;
      const copy = closedOffset(geometry, distance, 1e-3)!;
      expect(copy.periodic).toBe(true);
      // The engine offsets the same curve to the same place.
      const engineCopy = await s.editor.curveOps({ op: "offsetApprox", curve: id, distance, tolerance: 1e-3 });
      if (!engineCopy.ok) throw new Error(JSON.stringify(engineCopy));
      const asData = (o: typeof copy) => ({ degree: o.degree, poles: o.poles, knots: o.knots, mults: o.mults, ...(o.periodic ? { periodic: true } : {}) });
      const points = copy.poles.map((p, i) => ({ id: `q${i}`, ...p }));
      const copyGeometry = curveGeometry({ points, lines: [], circles: [], splines: [{ id: "n1", ...copy, poles: points.map((p) => p.id), periodic: true }] }, "n1")!;
      const last = engineCopy.value.knots[engineCopy.value.knots.length - 1]!;
      for (let i = 0; i < 50; i += 1) {
        const p = evaluateSpline(asData(engineCopy.value), (last * i) / 50, 0)[0]!;
        expect(nearestParameter(copyGeometry, [p.x, p.y]).distance).toBeLessThan(2e-3);
      }
      const inside = copy.poles[0]!;
      expect(await s.editor.modify("offset", { curve: id, distance: mm(Math.abs(distance)), toward: inside, approx: { [id]: copy } })).toMatchObject({ ok: true });
      const made = s.now().splines!.find((n) => n.id !== id)!;
      expect(made.periodic).toBe(true);
      expect(seamJump(dataOf(s.now(), made))).toBeLessThan(1e-6);
      expect(s.editor.getView().profiles).toHaveLength(2);
    });

    /** The closed spline with a line right through it (x = 25), the cuts between them and the pieces a click at `at` means. */
    async function crossed(kind: "fit" | "control") {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, kind);
      expect(await s.editor.addLine({ x: 25, y: -40 }, { x: 25, y: 80 })).toMatchObject({ ok: true });
      const original = curveGeometry(s.now(), id)!;
      const cuts = await s.editor.curveOps({ op: "cuts" });
      if (!cuts.ok) throw new Error(JSON.stringify(cuts));
      const entry = cutsOf(cuts.value, id)!;
      return { s, id, original, entry, at: (p: [number, number]) => nearestParameter(original, p).t };
    }
    /** The largest distance of the pieces from the curve they were cut from. */
    const away = (s: Opened, from: CurveGeom, ids: readonly string[]): number =>
      Math.max(
        ...ids.flatMap((id) => {
          const g = curveGeometry(s.now(), id)!;
          const { lo, hi } = parameterRange(g);
          return Array.from({ length: 21 }, (_, i) => nearestParameter(from, pointAt(g, lo + ((hi - lo) * i) / 20)).distance);
        }),
      );

    it.each([["fit", [62, 30]], ["fit", [8, 10]], ["control", [50, 25]], ["control", [14, 15]]] as const)("trimming one side of a closed %s spline (the click at %j) leaves the other as it was, open, its ends on the line", async (kind, click) => {
      const { s, id, original, entry, at } = await crossed(kind);
      const pieces = trimPieces(s.editor.getView(), entry, at([...click]))!;
      expect(await s.editor.modify("trim", { curve: id, pieces })).toMatchObject({ ok: true });
      const [left] = s.now().splines!;
      expect(s.now().splines).toHaveLength(1);
      expect(left!.periodic).toBeUndefined();
      expect(away(s, original, [left!.id])).toBeLessThan(1e-5);
      for (const end of [left!.poles[0]!, left!.poles.at(-1)!]) expect(s.now().points.find((p) => p.id === end)!.x).toBeCloseTo(25, 5);
      expect(s.editor.getView().status).toBe("solved");
      // The piece of a fit point spline still runs through points and can be closed again; a piece of a control point spline has knots of its own.
      expect(splineCloseChoice(s.now(), [left!.id])).toEqual(kind === "fit" ? { id: left!.id, closed: true } : null);
      const closing = await s.editor.modify("spline-close", { id: left!.id, closed: true });
      expect(closing).toMatchObject(kind === "fit" ? { ok: true } : { ok: false, code: "splineCloseShape" });
      const n = s.now().splines![0]!;
      expect([n.periodic, n.startTangent, n.endTangent]).toEqual([kind === "fit" ? true : undefined, undefined, undefined]);
    });

    it.each(["fit", "control"] as const)("breaking a closed %s spline at the line makes two open pieces of the same form", async (kind) => {
      const { s, id, original, entry, at } = await crossed(kind);
      const split = breakPieces(s.editor.getView(), entry, at([50, 25]))!;
      expect(await s.editor.modify("break", { curve: id, pieces: split.pieces, keep: split.keep })).toMatchObject({ ok: true });
      expect(s.now().splines).toHaveLength(2);
      expect(s.now().splines!.map((n) => n.periodic)).toEqual([undefined, undefined]);
      expect(away(s, original, s.now().splines!.map((n) => n.id))).toBeLessThan(1e-5);
      expect(s.editor.getView().status).toBe("solved");
    });

    it.each(["fit", "control"] as const)("a closed %s spline is moved, scaled, copied (what pasting does too) and fixed as a whole", async (kind) => {
      const s = await openWith(EMPTY, realLink(engine));
      const id = await addClosed(s, kind);
      const area = () => s.editor.getView().profiles[0]!.area;
      const before = area();
      expect(await s.editor.modify("move", { ids: [id], dx: 12, dy: 5, angle: 30 })).toMatchObject({ ok: true });
      expect(area()).toBeCloseTo(before, 4);
      expect(await s.editor.modify("scale", { ids: [id], factor: 2 })).toMatchObject({ ok: true });
      expect(area()).toBeCloseTo(4 * before, 3);
      expect(await s.editor.modify("copy", { ids: [id], dx: 300, dy: 0 })).toMatchObject({ ok: true });
      expect(s.now().splines).toHaveLength(2);
      for (const n of s.now().splines!) expectClosed(s.now(), n.id, 5);
      expect(await s.editor.addConstraint("fix", [id])).toMatchObject({ ok: true });
      expect(s.editor.getView().profiles).toHaveLength(2);
    });

    it("is there again when the sketch is opened from its saved form", async () => {
      const s = await openWith(EMPTY, realLink(engine));
      await addClosed(s, "fit");
      await addClosed(s, "control", LOOP.map((p) => ({ x: p.x + 120, y: p.y })));
      const again = await openWith(JSON.parse(JSON.stringify(s.now())), realLink(engine));
      expect(again.now().splines).toEqual(s.now().splines);
      expect(again.editor.getView().profiles).toHaveLength(2);
      // Everything sent and answered in this file followed the protocol.
      expect(engine.schemaErrors).toEqual([]);
    });
  });
});
