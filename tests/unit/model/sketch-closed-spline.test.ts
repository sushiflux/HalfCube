// Closed splines of a sketch: drawn closed, closed and opened afterwards, points deleted, copied and patterned, and what hangs on them. Every
// scenario runs against the stand-in of the solver; the same ones run against the native engine in sketch-closed-spline-engine.test.ts.
import { describe, expect, it } from "vitest";
import { closedSplineScenarios } from "./closed-spline-scenarios.ts";
import { openWith } from "./copy-fixture.ts";
import { curveOfSketch, sampleComb } from "../../../app/src/model/curvature-comb.ts";
import { splineCloseChoice } from "../../../app/src/model/sketch-modify/spline-close.ts";
import { EMPTY, LOOP, addClosed } from "./closed-spline-scenarios.ts";

closedSplineScenarios("closed splines (stand-in solver)", () => openWith);

describe("what the sketch offers for the selected spline", () => {
  it("offers closing from three points on, opening for a closed one, and nothing for two or several", async () => {
    const s = await openWith(EMPTY);
    const two = await s.editor.addShape("spline", { kind: "fit", points: LOOP.slice(0, 2) });
    expect(two.ok).toBe(true);
    const short = s.now().splines![0]!.id;
    const closed = await addClosed(s, "fit");
    expect(splineCloseChoice(s.now(), [short])).toBeNull();
    expect(splineCloseChoice(s.now(), [closed])).toEqual({ id: closed, closed: false });
    expect(splineCloseChoice(s.now(), [closed, short])).toBeNull();
    expect(splineCloseChoice(s.now(), [])).toBeNull();
  });

  it("offers nothing for a control point spline with knots of its own (a cut piece, an offset)", async () => {
    const s = await openWith({
      ...EMPTY,
      points: LOOP.map((p, i) => ({ id: `p${i}`, ...p })),
      splines: [{ id: "n1", degree: 3, poles: LOOP.map((_, i) => `p${i}`), knots: [0, 0.3, 1], mults: [4, 1, 4], construction: false }],
    });
    expect(splineCloseChoice(s.now(), ["n1"])).toBeNull();
    expect(await s.editor.modify("spline-close", { id: "n1", closed: true })).toMatchObject({ ok: false, code: "splineCloseShape" });
  });
});

describe("the curvature comb of a closed spline", () => {
  it("is a closed comb whose first and last tooth are the same", async () => {
    const s = await openWith(EMPTY);
    const id = await addClosed(s, "fit");
    const curve = curveOfSketch(s.now(), { id, type: "spline" })!;
    expect(curve.closed).toBe(true);
    const { curves } = sampleComb([curve], 40);
    const samples = curves[0]!.samples;
    expect(samples.length).toBeGreaterThan(30);
    expect(samples[samples.length - 1]!.curvature).toBeCloseTo(samples[0]!.curvature, 9);
    // Just before and just after the seam: the curvature does not jump.
    const [before, after] = [curve.sampleAt(curve.length - 1e-6), curve.sampleAt(1e-6)];
    expect(before.curvature).toBeCloseTo(after.curvature, 5);
    expect(before.toCentre.x).toBeCloseTo(after.toCentre.x, 5);
  });
});
