// "Verknüpfung lösen" of a projection against the real native engine: the stand-in engine of project-commands.test.ts cannot say which curves and
// shared corners the engine really brings in. A whole body is projected as its outline, whose curves share their end points; unlinking must
// hold every point of the copy once (a second hold is a redundant constraint and the engine refuses the sketch), leave no line twice on top of
// another and be ONE undo step that brings the projection back. Skipped, with the reason in the name, when the engine build is missing
// (tests/unit/engine/helpers/builds.ts).
import { afterEach, beforeEach, expect, it } from "vitest";
import type { HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import type { SketchEditor, SketchView } from "../../../app/src/model/editors.ts";
import { projectionOf } from "../../../app/src/model/sketch-projections.ts";
import { unlinkSelection } from "../../../app/src/screens/sketch/project/unlink.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { until } from "../engine/helpers/model-contract.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";

describeUnless(skipUnlessNativeRelease, "unlinking a projection (real engine)", () => {
  let engine: TestEngine;
  // One engine per test: it accepts only rising revisions of a document, and every test starts its own.
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  async function newModel(): Promise<HalfCubeModelImpl> {
    return new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-unlink" }), {
      names: { sketch: (n) => `Skizze${n}`, extrude: (n) => `Extrusion${n}`, body: (n) => `Körper${n}` },
    });
  }

  const settled = (model: HalfCubeModelImpl, bodies: number) =>
    until(model.subscribeModel, model.getModelView, (v) => v.purpose === "commit" && !v.pending && v.bodies.length === bodies, `${bodies} bodies`);

  async function run(model: HalfCubeModelImpl, id: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const answer = await model.commands.run(id, params);
    if (!answer.ok) throw new Error(`${id} failed: ${JSON.stringify(answer.error)}`);
    return answer.result as Record<string, unknown>;
  }

  /** A sketch on the highest upward-looking planar face of the body b1, with the body projected whole (the outline). */
  async function sketchOnTop(model: HalfCubeModelImpl): Promise<SketchEditor> {
    const view = model.getModelView();
    const faces = view.bodies[0]!.faces.filter((f) => f.plane && f.plane.normal.z > 0.99);
    const top = faces.reduce((a, b) => (b.plane!.point.z > a.plane!.point.z ? b : a));
    return model.startSketch({ kind: "bodyFace", face: { body: view.bodies[0]!.id, face: top.name } });
  }

  /** Every point an own "fix" holds, once per hold: a point held twice is what the engine calls redundant. */
  function heldPoints(s: SketchData): string[] {
    const held: string[] = [];
    for (const c of s.constraints) {
      if (c.kind !== "fix") continue;
      const id = c.refs[0]!;
      const line = s.lines.find((l) => l.id === id);
      const circle = s.circles.find((x) => x.id === id);
      const arc = (s.arcs ?? []).find((x) => x.id === id);
      if (line) held.push(line.p1, line.p2);
      else if (circle) held.push(circle.center);
      else if (arc) held.push(arc.center, arc.start, arc.end);
      else held.push(id);
    }
    return held;
  }

  /** Two own lines between the same places (in either direction) are one line drawn twice. */
  function duplicateLines(s: SketchData): string[] {
    const at = (id: string) => {
      const p = s.points.find((q) => q.id === id)!;
      return `${p.x.toFixed(6)},${p.y.toFixed(6)}`;
    };
    const seen = new Set<string>();
    const dup: string[] = [];
    for (const l of s.lines) {
      const ends = [at(l.p1), at(l.p2)].sort().join("|");
      if (seen.has(ends)) dup.push(l.id);
      seen.add(ends);
    }
    return dup;
  }

  const sketchOf = (model: HalfCubeModelImpl, id: string): SketchData => {
    const f = model.document.getSnapshot().timeline.find((x) => x.id === id);
    if (!f || f.type !== "sketch") throw new Error(`no sketch ${id}`);
    return f.sketch;
  };
  const projectedIds = (v: SketchView) =>
    [...(v.projected?.lines ?? []), ...(v.projected?.circles ?? []), ...(v.projected?.arcs ?? [])].filter((e) => projectionOf(v.projected, e.id) !== null).map((e) => e.id);

  /** Projects the whole body into the open sketch, unlinks it through the select tool's path and checks what every case must give. */
  async function projectAndUnlink(model: HalfCubeModelImpl, sketch: SketchEditor, feature: string) {
    expect(await sketch.project!("project", [{ kind: "body", body: model.getModelView().bodies[0]!.id }])).toEqual({ ok: true });
    const view = sketch.getView();
    const tagged = [...view.projected!.lines, ...view.projected!.circles, ...view.projected!.arcs].filter((e) => projectionOf(view.projected, e.id) !== null);
    expect(tagged.length).toBeGreaterThan(0);
    const depth = model.document.changeCount;
    const before = sketchOf(model, feature);

    // The select tool hands over every selected element of the source; one of them is enough.
    expect(await unlinkSelection(sketch, [tagged[0]!.id])).toEqual({ ok: true });
    expect(model.document.changeCount).toBe(depth + 1);
    const after = sketchOf(model, feature);
    // The source is gone and nothing of it is projected any more.
    expect(model.document.getSnapshot().timeline.find((f) => f.id === feature)).not.toHaveProperty("projections");
    expect(projectedIds(sketch.getView())).toEqual([]);
    expect(sketch.getView().status).toBe("solved");
    // No parameter is held twice, nothing is on top of itself.
    const held = heldPoints(after);
    expect(new Set(held).size, `held points ${held.join(",")}`).toBe(held.length);
    expect(duplicateLines(after)).toEqual([]);
    expect(after.lines.length + after.circles.length + (after.arcs ?? []).length).toBe(tagged.length);
    expect(engine.schemaErrors).toEqual([]);
    return { before, after, depth };
  }

  /** Undo: ONE step, the projection is back and the open sketch is solved with it again. */
  async function undoOnce(model: HalfCubeModelImpl, sketch: SketchEditor, feature: string, depth: number) {
    expect(model.document.undo()).toBe(true);
    expect(model.document.changeCount).toBe(depth + 2);
    const f = model.document.getSnapshot().timeline.find((x) => x.id === feature);
    expect(f).toHaveProperty("projections");
    expect(sketchOf(model, feature).lines).toEqual([]);
    await until(
      (l) => {
        const t = setInterval(l, 20);
        return () => clearInterval(t);
      },
      () => projectedIds(sketch.getView()).length,
      (n) => n > 0,
      "the projection back in the open sketch",
    );
    expect(sketch.getView().status).toBe("solved");
  }

  it("a box on its own top face: the outline shares its four corners, and the unlink holds each once", async () => {
    const model = await newModel();
    await run(model, "box.create", { plane: "xy", width: "60", depth: "40", height: "10" });
    await settled(model, 1);
    const sketch = await sketchOnTop(model);
    const feature = sketch.sketchId;
    const { after, depth } = await projectAndUnlink(model, sketch, feature);
    expect(after.lines).toHaveLength(4);
    expect(after.points).toHaveLength(4);
    // Two lines hold the four corners; the other two need nothing.
    expect(after.constraints.filter((c) => c.kind === "fix")).toHaveLength(2);
    expect(sketch.getView().dof).toBe(0);
    await undoOnce(model, sketch, feature, depth);
    await sketch.finish();
  });

  it("a box on an origin plane (seen from the front): an outline of four lines", async () => {
    const model = await newModel();
    await run(model, "box.create", { plane: "xy", width: "60", depth: "40", height: "10" });
    await settled(model, 1);
    const sketch = await model.startSketch("xz");
    const { after, depth } = await projectAndUnlink(model, sketch, sketch.sketchId);
    expect(after.lines).toHaveLength(4);
    expect(sketch.getView().dof).toBe(0);
    await undoOnce(model, sketch, sketch.sketchId, depth);
    await sketch.finish();
  });

  it("a cylinder: the outline from above is one circle, from the side four lines", async () => {
    const model = await newModel();
    await run(model, "cylinder.create", { plane: "xy", diameter: "20", height: "30" });
    await settled(model, 1);
    const top = await sketchOnTop(model);
    const a = await projectAndUnlink(model, top, top.sketchId);
    expect(a.after.circles).toHaveLength(1);
    expect(top.getView().dof).toBe(0);
    await top.finish();
    const side = await model.startSketch("xz");
    const b = await projectAndUnlink(model, side, side.sketchId);
    expect(b.after.lines).toHaveLength(4);
    expect(side.getView().dof).toBe(0);
    await side.finish();
  });

  it("a stepped part: the outline from the side has eight corners, from above two nested rectangles", async () => {
    const model = await newModel();
    const made = await run(model, "box.create", { plane: "xy", width: "60", depth: "40", height: "10" });
    await settled(model, 1);
    const top = model.getModelView().bodies[0]!.faces.filter((f) => f.plane && f.plane.normal.z > 0.99).at(-1)!;
    await run(model, "box.create", { face: { body: made.body, face: top.name }, width: "30", depth: "20", height: "10", operation: "join", targets: [made.body] });
    await settled(model, 1);
    const side = await model.startSketch("xz");
    const a = await projectAndUnlink(model, side, side.sketchId);
    expect(a.after.lines).toHaveLength(8);
    expect(side.getView().dof).toBe(0);
    await side.finish();
    const above = await sketchOnTop(model);
    const b = await projectAndUnlink(model, above, above.sketchId);
    expect(b.after.lines).toHaveLength(4);
    expect(above.getView().dof).toBe(0);
    await above.finish();
  });

  it("a slot (a box with a round end on both sides): lines and arcs share their ends, the arcs are held as a whole and the lines hold only what is left", async () => {
    const model = await newModel();
    const box = await run(model, "box.create", { plane: "xy", width: "40", depth: "20", height: "10" });
    await settled(model, 1);
    for (const x of [-20, 20]) {
      await run(model, "cylinder.create", { plane: "xy", diameter: "20", height: "10", centerX: x, operation: "join", targets: [box.body] });
      await settled(model, 1);
    }
    const sketch = await sketchOnTop(model);
    const { after, depth } = await projectAndUnlink(model, sketch, sketch.sketchId);
    expect(after.lines).toHaveLength(2);
    expect(after.arcs).toHaveLength(2);
    // Each arc is one "fix" and holds its ends; a line between two held ends needs none.
    expect(after.constraints.filter((c) => c.kind === "fix")).toHaveLength(2);
    expect(sketch.getView().dof).toBe(0);
    await undoOnce(model, sketch, sketch.sketchId, depth);
    await sketch.finish();
  });

  it("two overlapping discs: the arcs of the outline meet in two points, and each arc keeps its own end points", async () => {
    const model = await newModel();
    const first = await run(model, "cylinder.create", { plane: "xy", diameter: "20", height: "10" });
    await settled(model, 1);
    await run(model, "cylinder.create", { plane: "xy", diameter: "20", height: "10", centerX: 12, operation: "join", targets: [first.body] });
    await settled(model, 1);
    const sketch = await sketchOnTop(model);
    const { after, depth } = await projectAndUnlink(model, sketch, sketch.sketchId);
    expect(after.arcs).toHaveLength(2);
    expect(sketch.getView().dof).toBe(0);
    await undoOnce(model, sketch, sketch.sketchId, depth);
    await sketch.finish();
  });

  it("a pipe: the outline from above is two circles around one centre, and each keeps a centre of its own", async () => {
    const model = await newModel();
    const pipe = await run(model, "cylinder.create", { plane: "xy", diameter: "30", height: "10" });
    await settled(model, 1);
    await run(model, "cylinder.create", { plane: "xy", diameter: "10", height: "10", operation: "cut", targets: [pipe.body] });
    await settled(model, 1);
    const sketch = await sketchOnTop(model);
    const { after, depth } = await projectAndUnlink(model, sketch, sketch.sketchId);
    expect(after.circles).toHaveLength(2);
    expect(sketch.getView().dof).toBe(0);
    await undoOnce(model, sketch, sketch.sketchId, depth);
    await sketch.finish();
  });

  // ---- an ellipse and a spline: bodies made of a sketch, whose outline seen from above is that curve

  /** A body b1: the sketch f1 on the xy plane extruded 10 mm (f2), the profile `region` of the curves `shape` adds to the sketch. */
  function prismDocument(shape: (s: SketchData) => void, region: string): HalfCubeDocument {
    const sketch: SketchData = { points: [], lines: [], circles: [], constraints: [] };
    shape(sketch);
    return {
      ...createEmptyDocument({ rootName: "Teil", documentId: "doc-unlink-free" }),
      nextId: 100,
      components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }] }],
      timeline: [
        { id: "f1", type: "sketch", name: "Skizze1", component: "root", visible: false, plane: { kind: "originPlane", plane: "xy" }, sketch },
        { id: "f2", type: "extrude", name: "Extrusion1", component: "root", profile: { sketch: "f1", region }, extent: "oneSide", distance: { value: 10, unit: "mm" }, operation: "newBody", body: "b1" },
      ],
    };
  }

  const fixPoint = (s: SketchData, id: string, x: number, y: number, k: number) => {
    s.points.push({ id, x, y });
    s.constraints.push({ id: `k${k}`, kind: "fix", refs: [id] });
  };

  /** Everything the sketch's projections brought in, ellipses and splines included. */
  const projectedCurves = (v: SketchView) => {
    const p = v.projected;
    return p ? [...p.lines, ...p.circles, ...p.arcs, ...(p.ellipses ?? []), ...(p.ellipseArcs ?? []), ...(p.splines ?? [])].filter((e) => projectionOf(p, e.id) !== null) : [];
  };

  /** Projects the body whole into a sketch on the xy plane (its outline seen from above) and unlinks it through the select tool's path. */
  async function projectAndUnlinkFree(model: HalfCubeModelImpl) {
    const sketch = await model.startSketch("xy");
    const feature = sketch.sketchId;
    expect(await sketch.project!("project", [{ kind: "body", body: "b1" }])).toEqual({ ok: true });
    const projected = sketch.getView().projected!;
    const curves = projectedCurves(sketch.getView());
    expect(curves.length).toBeGreaterThan(0);
    const depth = model.document.changeCount;
    expect(await unlinkSelection(sketch, [curves[0]!.id])).toEqual({ ok: true });
    expect(model.document.changeCount).toBe(depth + 1);
    expect(model.document.getSnapshot().timeline.find((f) => f.id === feature)).not.toHaveProperty("projections");
    expect(projectedCurves(sketch.getView())).toEqual([]);
    expect(sketch.getView().status).toBe("solved");
    expect(sketch.getView().dof).toBe(0);
    expect(engine.schemaErrors).toEqual([]);
    return { sketch, feature, projected, after: sketchOf(model, feature), depth };
  }

  /** Undo: ONE step, and the sketch has the projection again (its curves are worked out by the engine). */
  async function undoFree(model: HalfCubeModelImpl, sketch: SketchEditor, feature: string, depth: number) {
    expect(model.document.undo()).toBe(true);
    expect(model.document.changeCount).toBe(depth + 2);
    expect(model.document.getSnapshot().timeline.find((x) => x.id === feature)).toHaveProperty("projections");
    await until(
      (l) => {
        const t = setInterval(l, 20);
        return () => clearInterval(t);
      },
      () => projectedCurves(sketch.getView()).length,
      (n) => n > 0,
      "the projection back in the open sketch",
    );
    expect(sketch.getView().status).toBe("solved");
  }

  it("an ellipse: the outline of an elliptic prism becomes one own ellipse at the same place, held as a whole, and the link comes back with one undo", async () => {
    const model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-unlink-free" }), {
      names: { sketch: (n) => `Skizze${n}`, extrude: (n) => `Extrusion${n}`, body: (n) => `Körper${n}` },
    });
    model.document.commit(
      prismDocument((s) => {
        fixPoint(s, "c", 5, 3, 1);
        fixPoint(s, "ma", 25, 3, 2);
        fixPoint(s, "mi", 5, 13, 3);
        s.ellipses = [{ id: "e1", center: "c", majorEnd: "ma", minorEnd: "mi", construction: false }];
      }, "e1"),
    );
    await settled(model, 1);
    const { sketch, feature, projected, after, depth } = await projectAndUnlinkFree(model);
    // What the engine brought in is one ellipse (radii 20 and 10 around (5, 3)); it is one own ellipse now, nothing else, held by one "fix".
    expect(projected.ellipses).toHaveLength(1);
    const was = projected.ellipses![0]!;
    expect(was.majorRadius).toBeCloseTo(20, 9);
    expect(was.minorRadius).toBeCloseTo(10, 9);
    expect(after.ellipses).toHaveLength(1);
    expect(after.lines).toHaveLength(0);
    expect(after.constraints.filter((c) => c.kind === "fix")).toEqual([expect.objectContaining({ refs: [after.ellipses![0]!.id] })]);
    // At the same place: the solved copy has the centre and the radii of the projected one, and its major axis points the same way.
    const own = sketch.getView().ellipses[0]!;
    const at = (id: string) => sketch.getView().points.find((p) => p.id === id)!;
    const c = at(own.center), ma = at(own.majorEnd), mi = at(own.minorEnd);
    const centre = projected.points.find((p) => p.id === was.center)!;
    expect([c.x, c.y]).toEqual([expect.closeTo(centre.x, 9), expect.closeTo(centre.y, 9)]);
    expect(Math.hypot(ma.x - c.x, ma.y - c.y)).toBeCloseTo(was.majorRadius, 9);
    expect(Math.hypot(mi.x - c.x, mi.y - c.y)).toBeCloseTo(was.minorRadius, 9);
    expect((ma.x - c.x) * was.majorAxis.x + (ma.y - c.y) * was.majorAxis.y).toBeCloseTo(was.majorRadius, 9);
    await undoFree(model, sketch, feature, depth);
    expect(sketchOf(model, feature).ellipses ?? []).toEqual([]);
    await sketch.finish();
  });

  it("a spline: the outline of a free-form prism becomes an own spline with the same poles, knots and degree, held as a whole", async () => {
    const model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-unlink-free" }), {
      names: { sketch: (n) => `Skizze${n}`, extrude: (n) => `Extrusion${n}`, body: (n) => `Körper${n}` },
    });
    const poles = [[0, 0], [10, 3], [20, 12], [30, 12], [40, 3], [50, 6], [60, 0]] as const;
    model.document.commit(
      prismDocument((s) => {
        poles.forEach(([x, y], i) => fixPoint(s, `n1p${i + 1}`, x, y, i + 1));
        s.lines.push({ id: "l1", p1: "n1p7", p2: "n1p1", construction: false });
        s.splines = [{ id: "n1", degree: 3, poles: poles.map((_, i) => `n1p${i + 1}`), knots: [0, 1, 2, 3, 4], mults: [4, 1, 1, 1, 4], construction: false }];
      }, "l1,n1"),
    );
    await settled(model, 1);
    const { sketch, feature, projected, after, depth } = await projectAndUnlinkFree(model);
    expect(projected.splines).toHaveLength(1);
    const was = projected.splines![0]!;
    expect(was.weights ?? []).toEqual([]);
    // Every pole of the projected spline is a pole of the own one, in the same order (the poles were solved, the copy is held where they are).
    expect(after.splines).toHaveLength(1);
    const own = sketch.getView().splines[0]!;
    expect(own.degree).toBe(was.degree);
    expect([...own.knots]).toEqual([...was.knots]);
    expect([...own.mults]).toEqual([...was.mults]);
    expect(own.poles).toHaveLength(was.poles.length);
    own.poles.forEach((id, k) => {
      const p = sketch.getView().points.find((q) => q.id === id)!;
      expect([p.x, p.y]).toEqual([expect.closeTo(was.poles[k]!.x, 9), expect.closeTo(was.poles[k]!.y, 9)]);
    });
    // The whole spline is held by one "fix", the line closing the outline holds nothing a second time.
    const held = after.constraints.filter((c) => c.kind === "fix");
    expect(held.some((c) => c.refs[0] === own.id)).toBe(true);
    await undoFree(model, sketch, feature, depth);
    expect(sketchOf(model, feature).splines ?? []).toEqual([]);
    await sketch.finish();
  });

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
