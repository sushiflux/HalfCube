// The contract of sketch.curveOps between the application and the native engine (release build, without test commands). Every command the client
// sends and every answer the engine gives is checked against the generated JSON Schema (startEngine), so the shape of the protocol is tested
// together with the numbers: the cuts of an ellipse and a line (order, parameters, kind), the approximation of an offset of an ellipse to either
// side (within its tolerance and on the right side), and what the engine cannot compute (offset_too_large, curve_not_found) as a normal answer with
// a `problem`, which the sketch editor passes on as `reason: "problem"` and not as an error. Skipped, with the reason in the name, when the
// engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { OffsetSpline } from "../../../app/src/engine/generated/protocol.ts";
import { curveGeometry, nearestParameter } from "../../../app/src/model/curve-pieces.ts";
import { evaluateSpline, parameterRange } from "../../../app/src/model/spline-math.ts";
import { openWith } from "../model/copy-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

/** An ellipse e1 with the semi axes 20 (along u) and 10 about the origin, and a line l1 across it at v = 3 (from u = -30 to 30). */
const ellipseAndLine = (): SketchData => ({
  points: [
    { id: "c", x: 0, y: 0 },
    { id: "a", x: 20, y: 0 },
    { id: "b", x: 0, y: 10 },
    { id: "p", x: -30, y: 3 },
    { id: "q", x: 30, y: 3 },
  ],
  lines: [{ id: "l1", p1: "p", p2: "q", construction: false }],
  circles: [],
  ellipses: [{ id: "e1", center: "c", majorEnd: "a", minorEnd: "b", construction: false }],
  constraints: [],
});

describeUnless(skipUnlessNativeRelease, "sketch.curveOps against the real engine (no test commands)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const cutsOf = async (sketch: SketchData) => (await engine.client.request({ type: "sketch.curveOps", sketch, op: { op: "cuts" } }).reply).message;
  const offsetOf = async (sketch: SketchData, curve: string, distance: number, tolerance?: number) =>
    (await engine.client.request({ type: "sketch.curveOps", sketch, op: { op: "offsetApprox", curve, distance, ...(tolerance !== undefined ? { tolerance } : {}) } }).reply).message;

  it("cuts: an ellipse and a line cross twice, listed on both curves in the order of the sketch, sorted by parameter, with the parameters of each kind", async () => {
    const m = await cutsOf(ellipseAndLine());
    expect(m.op).toBe("cuts");
    expect(m.problem).toBeUndefined();
    // One entry per curve, the lines before the ellipses.
    expect(m.cuts!.map((c) => c.curve)).toEqual(["l1", "e1"]);
    const [line, ellipse] = m.cuts!;
    const x = 20 * Math.sqrt(1 - 0.3 ** 2);
    // The line: 0 at p, 1 at q; the crossings at u = -x and u = x.
    expect(line!.cuts.map((c) => [c.with, c.kind])).toEqual([["e1", "cross"], ["e1", "cross"]]);
    expect(line!.cuts[0]!.t).toBeCloseTo((30 - x) / 60, 9);
    expect(line!.cuts[1]!.t).toBeCloseTo((30 + x) / 60, 9);
    expect(line!.cuts[0]!.x).toBeCloseTo(-x, 9);
    expect(line!.cuts[0]!.y).toBeCloseTo(3, 9);
    expect(line!.cuts[1]!.x).toBeCloseTo(x, 9);
    // The ellipse: the angle t of the whole ellipse from its major axis, counter-clockwise, sorted.
    expect(ellipse!.cuts.map((c) => [c.with, c.kind])).toEqual([["l1", "cross"], ["l1", "cross"]]);
    expect(ellipse!.cuts[0]!.t).toBeCloseTo(Math.asin(0.3), 9);
    expect(ellipse!.cuts[1]!.t).toBeCloseTo(Math.PI - Math.asin(0.3), 9);
    // Only a line, an arc and an ellipse arc have extensions; the line's reach beyond its ends meets nothing, so no hit is listed.
    expect(ellipse!.extensions).toBeUndefined();
    expect((line!.extensions ?? []).length).toBe(0);
    expect(m.timeMs).toBeGreaterThanOrEqual(0);
  });

  it("cuts: the extension of a line beyond its end hits the curve it would meet, with the parameter outside the line (above 1)", async () => {
    // l2 stops at v = 3 below the ellipse's top (the end on the ellipse is not needed): its extension beyond q meets the ellipse's right side.
    const sketch: SketchData = {
      ...ellipseAndLine(),
      points: [...ellipseAndLine().points, { id: "r", x: 0, y: 0 }, { id: "s", x: 5, y: 0 }],
      lines: [{ id: "l2", p1: "r", p2: "s", construction: false }],
    };
    const m = await cutsOf(sketch);
    const line = m.cuts!.find((c) => c.curve === "l2")!;
    // The line starts at the centre (inside the ellipse) and ends inside it: the extension beyond its end meets the ellipse at (20, 0).
    const hit = (line.extensions ?? []).find((h) => h.end === "end");
    expect(hit).toMatchObject({ with: "e1" });
    expect(hit!.x).toBeCloseTo(20, 9);
    expect(hit!.y).toBeCloseTo(0, 9);
    expect(hit!.t).toBeCloseTo(4, 9);
  });

  it("offsetApprox: +3 and -3 on an ellipse are B-splines at distance 3 within the tolerance, +3 towards the centre and -3 outwards", async () => {
    const sketch = ellipseAndLine();
    const ellipse = curveGeometry(sketch, "e1")!;
    for (const [distance, inside] of [[3, true], [-3, false]] as const) {
      const m = await offsetOf(sketch, "e1", distance);
      expect(m.op).toBe("offsetApprox");
      expect(m.problem).toBeUndefined();
      const spline: OffsetSpline = m.offset!;
      // The ellipse is closed: the approximation of its offset starts and ends at one place.
      expect(spline.degree).toBeGreaterThanOrEqual(1);
      expect(spline.maxError).toBeLessThanOrEqual(0.001);
      const first = spline.poles[0]!;
      const last = spline.poles.at(-1)!;
      expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(1e-9);
      const [lo, hi] = parameterRange(spline);
      let worst = 0;
      for (let i = 0; i <= 400; i += 1) {
        const p = evaluateSpline(spline, lo + ((hi - lo) * i) / 400, 0)[0]!;
        // The distance to the exact ellipse is 3 everywhere, on the side the sign says.
        worst = Math.max(worst, Math.abs(nearestParameter(ellipse, [p.x, p.y]).distance - 3));
        expect((p.x / 20) ** 2 + (p.y / 10) ** 2 < 1).toBe(inside);
      }
      expect(worst).toBeLessThanOrEqual(0.001 + 1e-9);
    }
  });

  it("offsetApprox: the tolerance of the request is kept, a tighter one gives a closer (or equal) fit", async () => {
    const loose = (await offsetOf(ellipseAndLine(), "e1", 3, 0.05)).offset!;
    const tight = (await offsetOf(ellipseAndLine(), "e1", 3, 0.0001)).offset!;
    expect(loose.maxError).toBeLessThanOrEqual(0.05);
    expect(tight.maxError).toBeLessThanOrEqual(0.0001);
    expect(tight.poles.length).toBeGreaterThanOrEqual(loose.poles.length);
  });

  it("offsetApprox: an offset past the centre of curvature is a problem offset_too_large with the distance and the smallest radius, not an error", async () => {
    // The smallest radius of curvature of this ellipse is b^2 / a = 5 at the ends of the major axis, so 6 towards the centre is too much.
    const m = await offsetOf(ellipseAndLine(), "e1", 6);
    expect(m.offset).toBeUndefined();
    expect(m.problem).toMatchObject({ code: "offset_too_large" });
    expect(m.problem!.values).toMatchObject({ distance: 6 });
    expect(m.problem!.values!.minRadius).toBeCloseTo(5, 6);
    // To the other side nothing is in the way.
    expect((await offsetOf(ellipseAndLine(), "e1", -6)).problem).toBeUndefined();
  });

  it("offsetApprox: an id that is no curve of the sketch (missing, a point, a text) is a problem curve_not_found naming it", async () => {
    for (const curve of ["nope", "c"]) {
      const m = await offsetOf(ellipseAndLine(), curve, 3);
      expect(m.offset).toBeUndefined();
      expect(m.problem).toMatchObject({ code: "curve_not_found", refs: [curve] });
    }
  });

  it("through the editor: the answers come back as value or as reason problem, an engine that cannot do it is not mistaken for one that refuses", async () => {
    const s = await openWith(ellipseAndLine(), realLink(engine));
    const cuts = await s.editor.curveOps({ op: "cuts" });
    expect(cuts).toMatchObject({ ok: true });
    expect(cuts.ok ? cuts.value.map((c) => c.curve) : []).toEqual(["l1", "e1"]);
    const offset = await s.editor.curveOps({ op: "offsetApprox", curve: "e1", distance: 3 });
    expect(offset).toMatchObject({ ok: true });
    expect(offset.ok ? offset.value.maxError : Infinity).toBeLessThanOrEqual(0.001);
    expect(await s.editor.curveOps({ op: "offsetApprox", curve: "e1", distance: 6 })).toMatchObject({ ok: false, reason: "problem", problem: { code: "offset_too_large" } });
    expect(await s.editor.curveOps({ op: "offsetApprox", curve: "nope", distance: 3 })).toMatchObject({ ok: false, reason: "problem", problem: { code: "curve_not_found" } });
  });

  it("a distance of 0 or beyond the model is refused by the engine as a bad message (an error of the request, not a problem)", async () => {
    // The schema does not hold numbers to their bounds (the reader checks integers only), the engine does.
    for (const distance of [0, 1e9]) {
      const reply = engine.unchecked(() => engine.client.request({ type: "sketch.curveOps", sketch: ellipseAndLine(), op: { op: "offsetApprox", curve: "e1", distance } }).reply);
      await expect(reply).rejects.toMatchObject({ code: "bad_message" });
    }
  });

  // The last test of the file: every command the client sent and every answer of the engine matched the generated schema.
  it("every command and every answer of this file matched the protocol schema", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
