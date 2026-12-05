// The dimensions the dimension tool places on arcs, ellipses and elliptical arcs, against the real native engine and the real editor: the value
// drives the geometry, a reference dimension is measured after solving and never moves anything, a contradicting value is refused, and the
// pairs (rim of an arc and a point, a line, a circle) measure the gap to the rim. Skipped, with the reason in the name, when the engine build is
// missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { EditOutcome } from "../../../app/src/model/index.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith, type Opened } from "../model/copy-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";

const label = { x: 5, y: 5 };

describeUnless(skipUnlessNativeRelease, "dimensions of arcs and ellipses against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /**
   * A quarter arc r1 round the fixed centre p1 (0, 0), from p2 (20, 0) to p3 (0, 20); its start is held on the u axis by the horizontal line l1,
   * so the radius and the sweep are free. A fixed point p4 (70, 0), a fixed vertical line l2 at u = 80, a fixed circle c1 round p7 (40, -40) with
   * the radius 5, and the ellipse e1 (centre p10 fixed at 100, 100; major end on the horizontal line l3, 30 long; minor end 10) and the elliptical
   * arc u1 (centre p14 fixed at 200, 0; major end on the horizontal line l4, 30 long; minor end 10; from the parameter 0.5 to 2.5).
   */
  const sketch = (): SketchData => ({
    points: [
      { id: "p1", x: 0, y: 0 }, { id: "p2", x: 20, y: 0 }, { id: "p3", x: 0, y: 20 },
      { id: "p4", x: 70, y: 0 },
      { id: "p5", x: 80, y: -10 }, { id: "p6", x: 80, y: 10 },
      { id: "p7", x: 40, y: -40 },
      { id: "p10", x: 100, y: 100 }, { id: "p11", x: 130, y: 100 }, { id: "p12", x: 100, y: 110 },
      { id: "p14", x: 200, y: 0 }, { id: "p15", x: 230, y: 0 }, { id: "p16", x: 200, y: 10 },
      { id: "p17", x: 200 + 30 * Math.cos(0.5), y: 10 * Math.sin(0.5) }, { id: "p18", x: 200 + 30 * Math.cos(2.5), y: 10 * Math.sin(2.5) },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p5", p2: "p6", construction: false },
      { id: "l3", p1: "p10", p2: "p11", construction: true },
      { id: "l4", p1: "p14", p2: "p15", construction: true },
    ],
    circles: [{ id: "c1", center: "p7", radius: 5, construction: false }],
    arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
    ellipses: [{ id: "e1", center: "p10", majorEnd: "p11", minorEnd: "p12", construction: false }],
    ellipseArcs: [{ id: "u1", center: "p14", majorEnd: "p15", minorEnd: "p16", start: "p17", end: "p18", construction: false }],
    constraints: [
      { id: "k1", kind: "fix", refs: ["p1"] },
      { id: "k2", kind: "horizontal", refs: ["l1"] },
      { id: "k3", kind: "fix", refs: ["p4"] },
      { id: "k4", kind: "fix", refs: ["l2"] },
      { id: "k5", kind: "fix", refs: ["c1"] },
      { id: "k6", kind: "fix", refs: ["p10"] },
      { id: "k7", kind: "horizontal", refs: ["l3"] },
      { id: "k8", kind: "fix", refs: ["p14"] },
      { id: "k9", kind: "horizontal", refs: ["l4"] },
    ],
  });

  const at = (s: Opened, id: string): [number, number] => {
    const p = s.editor.getView().points.find((q) => q.id === id)!;
    return [p.x, p.y];
  };
  const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const radiusOf = (s: Opened) => dist(at(s, "p2"), at(s, "p1"));
  /** The sweep of the arc in rad: from the direction of p2 to that of p3, counter-clockwise. */
  const sweepOf = (s: Opened) => {
    const [cx, cy] = at(s, "p1");
    const [sx, sy] = at(s, "p2");
    const [ex, ey] = at(s, "p3");
    return ((Math.atan2(ey - cy, ex - cx) - Math.atan2(sy - cy, sx - cx) + 4 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI;
  };
  const ok = (outcome: EditOutcome): void => expect(outcome).toMatchObject({ ok: true });
  /** The tool's way: the dimension with the measured value first, then the typed value into the same dimension. */
  async function placeAndType(s: Opened, kind: Parameters<Opened["editor"]["addDimension"]>[0], refs: string[], value: number): Promise<string> {
    ok(await s.editor.addDimension(kind, refs, null, label, { explain: false }));
    const id = s.editor.getView().dimensions.at(-1)!.id;
    ok(await s.editor.setDimension(id, mm(value)));
    return id;
  }
  const dimension = (s: Opened, id: string) => s.editor.getView().dimensions.find((d) => d.id === id)!;

  it("the radius of an arc drives the geometry; one undo step brings it back", async () => {
    const s = await openWith(sketch(), realLink(engine));
    const before = s.now();
    await placeAndType(s, "radius", ["r1"], 30);
    expect(radiusOf(s)).toBeCloseTo(30, 6);
    expect(dist(at(s, "p3"), at(s, "p1"))).toBeCloseTo(30, 6);
    expect(s.editor.getView().status).toBe("solved");
    expect(engine.schemaErrors).toEqual([]);
    s.store.undo();
    s.store.undo();
    expect(s.now()).toEqual(before);
  });

  it("the diameter of an arc is that of the circle it lies on", async () => {
    const s = await openWith(sketch(), realLink(engine));
    const id = await placeAndType(s, "diameter", ["r1"], 50);
    expect(radiusOf(s)).toBeCloseTo(25, 6);
    expect(dimension(s, id).value.value).toBe(50);
  });

  it("the measured value of a new dimension is the one of the arc: radius 20, diameter 40, length 10 pi", async () => {
    const s = await openWith(sketch(), realLink(engine));
    ok(await s.editor.addDimension("radius", ["r1"], null, label, { driving: false }));
    ok(await s.editor.addDimension("diameter", ["r1"], null, label, { driving: false }));
    ok(await s.editor.addDimension("arcLength", ["r1"], null, label, { driving: false }));
    const [r, d, l] = s.editor.getView().dimensions;
    expect([r!.measured, d!.measured]).toEqual([20, 40]);
    expect(l!.measured).toBeCloseTo(10 * Math.PI, 9);
  });

  it("the length of an arc drives its end round the circle", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await placeAndType(s, "radius", ["r1"], 20);
    await placeAndType(s, "arcLength", ["r1"], 40);
    // 40 mm on a circle of 20 mm: 2 rad, the end at 2 rad from the start (held on the u axis)
    expect(sweepOf(s)).toBeCloseTo(2, 6);
    const [ex, ey] = at(s, "p3");
    expect(ex).toBeCloseTo(20 * Math.cos(2), 6);
    expect(ey).toBeCloseTo(20 * Math.sin(2), 6);
  });

  it("a reference dimension of the arc is measured after solving and moves nothing; it follows when the radius changes", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await placeAndType(s, "radius", ["r1"], 24);
    const held = [at(s, "p2"), at(s, "p3")];
    ok(await s.editor.addDimension("arcLength", ["r1"], null, label, { driving: false }));
    const reference = s.editor.getView().dimensions.at(-1)!;
    expect(reference.driving).toBe(false);
    expect([at(s, "p2"), at(s, "p3")]).toEqual(held);
    expect(reference.measured).toBeCloseTo(24 * sweepOf(s), 6);
    // The radius dimension changes: the reference dimension is measured again.
    const radiusId = s.editor.getView().dimensions.find((d) => d.kind === "radius")!.id;
    ok(await s.editor.setDimension(radiusId, mm(10)));
    expect(dimension(s, reference.id).measured).toBeCloseTo(10 * sweepOf(s), 6);
    expect(dimension(s, reference.id).driving).toBe(false);
  });

  it("a value that contradicts the sketch is refused, as is a second dimension of what is fixed; the reference dimension is then possible", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await placeAndType(s, "radius", ["r1"], 20);
    const before = s.now();
    // 20 mm is the radius already: a driving radius dimension again is redundant ...
    expect(await s.editor.addDimension("radius", ["r1"], null, label, { explain: false })).toMatchObject({ ok: false, reason: "rejected" });
    // ... a different value for the same radius contradicts it.
    expect(await s.editor.addDimension("diameter", ["r1"], mm(50), label)).toMatchObject({ ok: false, reason: "rejected" });
    expect(s.now()).toEqual(before);
    ok(await s.editor.addDimension("diameter", ["r1"], null, label, { driving: false }));
    expect(s.editor.getView().dimensions.at(-1)).toMatchObject({ kind: "diameter", driving: false, measured: 40 });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("the semi-axes of an ellipse drive its size", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await placeAndType(s, "majorRadius", ["e1"], 40);
    await placeAndType(s, "minorRadius", ["e1"], 12);
    expect(dist(at(s, "p11"), at(s, "p10"))).toBeCloseTo(40, 6);
    expect(dist(at(s, "p12"), at(s, "p10"))).toBeCloseTo(12, 6);
    expect(at(s, "p12")[0]).toBeCloseTo(100, 6); // the minor end stays at right angles to the major axis
    expect(s.editor.getView().status).toBe("solved");
  });

  it("the semi-axes of an elliptical arc are those of its whole ellipse", async () => {
    const s = await openWith(sketch(), realLink(engine));
    ok(await s.editor.addDimension("majorRadius", ["u1"], null, label, { driving: false }));
    ok(await s.editor.addDimension("minorRadius", ["u1"], null, label, { driving: false }));
    const [a, b] = s.editor.getView().dimensions;
    expect(a!.measured).toBeCloseTo(30, 6);
    expect(b!.measured).toBeCloseTo(10, 6);
    s.store.undo();
    s.store.undo();
    await placeAndType(s, "majorRadius", ["u1"], 36);
    await placeAndType(s, "minorRadius", ["u1"], 8);
    expect(dist(at(s, "p15"), at(s, "p14"))).toBeCloseTo(36, 6);
    expect(dist(at(s, "p16"), at(s, "p14"))).toBeCloseTo(8, 6);
    // The ends of the arc stay on the ellipse.
    for (const id of ["p17", "p18"]) {
      const [x, y] = at(s, id);
      expect(Math.hypot((x - 200) / 36, y / 8)).toBeCloseTo(1, 5);
    }
  });

  it("the reference semi-axis of an ellipse is measured after solving", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await placeAndType(s, "majorRadius", ["e1"], 45);
    ok(await s.editor.addDimension("minorRadius", ["e1"], null, label, { driving: false }));
    // The minor axis is free: the solver may change it when the major one does, so the reference value is whatever the solved ellipse has.
    const measured = s.editor.getView().dimensions.at(-1)!.measured!;
    expect(measured).toBeCloseTo(dist(at(s, "p12"), at(s, "p10")), 6);
    expect(dist(at(s, "p11"), at(s, "p10"))).toBeCloseTo(45, 6);
  });

  it("an arc with a point or a line: the gap from the rim; the radius follows", async () => {
    const s = await openWith(sketch(), realLink(engine));
    // The point p4 is 70 from the fixed centre: 50 from the rim leaves a radius of 20.
    ok(await s.editor.addDimension("distance", ["r1", "p4"], null, label, { driving: false }));
    expect(s.editor.getView().dimensions.at(-1)!.measured).toBeCloseTo(50, 6);
    s.store.undo();
    await placeAndType(s, "distance", ["r1", "p4"], 45);
    expect(radiusOf(s)).toBeCloseTo(25, 6);
    s.store.undo();
    s.store.undo();
    // The line l2 at u = 80: the rim is 60 from it.
    await placeAndType(s, "distance", ["r1", "l2"], 50);
    expect(radiusOf(s)).toBeCloseTo(30, 6);
  });

  it("an arc and a circle: the gap between the rims", async () => {
    const s = await openWith(sketch(), realLink(engine));
    // The centres are hypot(40, 40) = 56.57 apart: with the radii 20 and 5 the rims are 31.57 apart.
    ok(await s.editor.addDimension("distance", ["r1", "c1"], null, label, { driving: false }));
    expect(s.editor.getView().dimensions.at(-1)!.measured).toBeCloseTo(Math.hypot(40, 40) - 25, 6);
    s.store.undo();
    await placeAndType(s, "distance", ["r1", "c1"], 31.568542494923804 - 10);
    expect(radiusOf(s)).toBeCloseTo(30, 5);
  });

  it("the centre of an arc is a point of the sketch: it measures to a line as a point does", async () => {
    const s = await openWith(sketch(), realLink(engine));
    ok(await s.editor.addDimension("distance", ["p1", "l2"], null, label, { driving: false }));
    expect(s.editor.getView().dimensions.at(-1)!.measured).toBeCloseTo(80, 6);
  });
});
